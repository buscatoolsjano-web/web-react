-- Cada uno conecta su propio Gmail (2026-12-18).
--
-- «Que cada uno tenga el mail de info + su mail». Hasta ahora sólo un admin
-- podía conectar una casilla, y quedaba de la empresa (compartida). Ahora:
--
-- - Cualquiera con acceso a Emails puede conectar SU Gmail. Queda a su nombre
--   (owner_user_id) y por lo tanto privada: la regla de
--   app.cuentas_email_visibles() ya hace que nadie más la vea, ni los admins.
-- - La compartida (info@) la sigue conectando un admin, como siempre.
-- - Nadie puede adueñarse de una casilla que ya existe: si es compartida o de
--   otra persona, conectarla «como propia» falla.
-- - El dueño puede desconectar la suya (antes, sólo un admin).
--
-- `email_vincular_oauth` suma `p_propia` con valor por omisión, así el
-- servicio de correo que hoy está desplegado (que no lo manda) sigue andando
-- igual hasta que se despliegue el nuevo. La firma del servicio cubre
-- `propia` sólo cuando es true (se agrega al final del mensaje firmado).

-- ¿Quién puede iniciar la conexión? Un admin, o cualquiera con Emails si es la propia.
create or replace function public.email_uid_puede_conectar(p_company uuid, p_propia boolean default false)
returns uuid
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select auth.uid()
  where exists (
          select 1 from company_memberships
           where user_id = auth.uid() and company_id = p_company and role = 'admin' and status = 'active')
     or (coalesce(p_propia, false) and p_company = any (app.current_email_company_ids()));
$$;
revoke execute on function public.email_uid_puede_conectar(uuid, boolean) from anon, public;
grant execute on function public.email_uid_puede_conectar(uuid, boolean) to authenticated, service_role;

drop function if exists public.email_vincular_oauth(uuid, text, text, text, text, uuid, bigint, text);

create or replace function public.email_vincular_oauth(
  p_company uuid, p_email text, p_display text, p_refresh_token text, p_scope text,
  p_connected_by uuid, p_ts bigint, p_firma text, p_propia boolean default false)
returns uuid
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_email   text := lower(trim(p_email));
  v_propia  boolean := coalesce(p_propia, false);
  v_account uuid;
  v_otra    uuid;
  v_dueno   uuid;
  v_secret  uuid;
  v_admin   boolean;
  v_mensaje text := concat_ws('|', 'email_vincular_oauth', p_ts::text, p_company::text, v_email, p_connected_by::text, p_scope)
                    || case when coalesce(p_propia, false) then '|propia' else '' end;
begin
  -- Firma del backend (sólo él tiene la clave) + fresca (2 min), contra replay.
  if not app.firma_email_api_valida(v_mensaje, p_firma) then
    raise exception 'firma invalida' using errcode = '42501';
  end if;
  if abs((extract(epoch from now()) * 1000)::bigint - p_ts) > 120000 then
    raise exception 'pedido vencido' using errcode = '42501';
  end if;

  if v_email = '' or coalesce(p_refresh_token, '') = '' then
    raise exception 'Faltan datos para vincular la casilla';
  end if;

  v_admin := exists (
    select 1 from company_memberships
     where user_id = p_connected_by and company_id = p_company and role = 'admin' and status = 'active');

  -- Defensa en profundidad: la compartida la conecta un admin; la propia,
  -- alguien de la empresa con acceso a Emails.
  if not v_propia and not v_admin then
    raise exception 'El usuario no es admin de la empresa' using errcode = '42501';
  end if;
  if v_propia and not exists (
    select 1 from company_memberships m
     where m.user_id = p_connected_by and m.company_id = p_company and m.status = 'active'
       and app.rol_tiene(m.company_id, m.role, 'emails')) then
    raise exception 'El usuario no usa Emails en esta empresa' using errcode = '42501';
  end if;

  select id, company_id, owner_user_id into v_account, v_otra, v_dueno
    from email_accounts where provider = 'gmail' and lower(email_address) = v_email;
  if v_otra is not null and v_otra <> p_company then
    raise exception 'Esa casilla ya esta conectada a otra empresa' using errcode = 'P0001';
  end if;
  if v_propia and v_account is not null and v_dueno is distinct from p_connected_by then
    raise exception 'Esa casilla ya esta conectada como de la empresa o de otra persona' using errcode = 'P0001';
  end if;

  insert into email_accounts (company_id, provider, email_address, display_name, auth_mode, active, owner_user_id)
  values (p_company, 'gmail', v_email, nullif(p_display, ''), 'oauth_user', true,
          case when v_propia then p_connected_by end)
  on conflict (provider, email_address) do update
    set company_id = excluded.company_id,
        display_name = coalesce(excluded.display_name, email_accounts.display_name),
        auth_mode = 'oauth_user', active = true,
        sync_error = null, sync_error_at = null, updated_at = now()
  returning id into v_account;

  select secret_id into v_secret from email_oauth_credentials where account_id = v_account;
  if v_secret is null then
    v_secret := vault.create_secret(p_refresh_token, 'email_oauth_' || v_account::text, 'Gmail OAuth refresh token');
    insert into email_oauth_credentials (account_id, secret_id, scope, connected_by)
    values (v_account, v_secret, p_scope, p_connected_by);
  else
    perform vault.update_secret(v_secret, p_refresh_token);
    update email_oauth_credentials
      set scope = p_scope, connected_by = p_connected_by, connected_at = now(), revoked_at = null
      where account_id = v_account;
  end if;

  return v_account;
end $$;
revoke execute on function public.email_vincular_oauth(uuid, text, text, text, text, uuid, bigint, text, boolean) from anon, public, authenticated;
grant execute on function public.email_vincular_oauth(uuid, text, text, text, text, uuid, bigint, text, boolean) to service_role;

-- El dueño puede desconectar la suya; la compartida, sólo un admin.
create or replace function public.email_desvincular_oauth(p_account uuid)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not exists (
    select 1 from email_accounts a
    join company_memberships m on m.company_id = a.company_id
    where a.id = p_account and m.user_id = auth.uid() and m.status = 'active'
      and (a.owner_user_id = auth.uid() or (a.owner_user_id is null and m.role = 'admin'))
  ) then
    raise exception 'Esa casilla no es tuya ni sos admin de la empresa' using errcode = '42501';
  end if;
  update email_accounts set active = false, updated_at = now() where id = p_account;
  update email_oauth_credentials set revoked_at = now() where account_id = p_account and revoked_at is null;
end $$;
