-- Casillas personales (2026-12-16).
--
-- Hasta acá una casilla de correo era de la EMPRESA: todo el que tiene el
-- módulo Emails veía la bandeja entera. Para que cada persona conecte su
-- propio Gmail, una casilla puede tener DUEÑO:
--   · owner_user_id null  → compartida (como info@), la ve toda la empresa.
--   · owner_user_id = X   → personal, la ve y la usa SOLO X. Ni los admins.
--
-- Todo pasa por una función, `app.cuentas_email_visibles()`, que devuelve las
-- casillas que la persona puede ver. La usan las políticas de las tablas de
-- correo y las funciones SECURITY DEFINER que antes miraban sólo la empresa.
-- Esas funciones se ajustan reemplazando su chequeo; cada reemplazo se
-- verifica, y si una función cambió y el texto no aparece, la migración falla
-- entera en vez de dejar una puerta abierta.
--
-- El sync del backend corre con service_role y no pasa por RLS: sigue
-- sincronizando todas las casillas, que es lo que tiene que hacer.

alter table public.email_accounts
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

comment on column public.email_accounts.owner_user_id is
  'Dueño de una casilla personal. Null = compartida por la empresa. Si tiene dueño, sólo él la ve y la usa.';

create index if not exists email_accounts_owner_idx on public.email_accounts (owner_user_id) where owner_user_id is not null;

-- ── La regla, en un solo lugar ───────────────────────────────────────────────
create or replace function app.cuentas_email_visibles()
returns uuid[]
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(array_agg(a.id), '{}')
    from email_accounts a
   where a.company_id = any (app.current_email_company_ids())
     and (a.owner_user_id is null or a.owner_user_id = auth.uid());
$$;

revoke all on function app.cuentas_email_visibles() from public, anon;
grant execute on function app.cuentas_email_visibles() to authenticated;

create or replace function app.puede_ver_cuenta_email(p_cuenta uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select p_cuenta = any (app.cuentas_email_visibles());
$$;

-- ── Políticas: además de la empresa, la casilla tiene que ser visible ────────
-- `(select …)` para que se evalúe una vez por consulta y no por fila.
alter policy email_accounts_select on public.email_accounts
  using (id = any ((select app.cuentas_email_visibles())::uuid[]));

alter policy email_threads_select on public.email_threads
  using (company_id = any (app.current_email_company_ids())
         and account_id = any ((select app.cuentas_email_visibles())::uuid[]));

alter policy email_events_select on public.email_events
  using (company_id = any (app.current_email_company_ids())
         and account_id = any ((select app.cuentas_email_visibles())::uuid[]));

alter policy email_state_select on public.email_thread_state
  using (company_id = any (app.current_email_company_ids())
         and account_id = any ((select app.cuentas_email_visibles())::uuid[]));

alter policy email_thread_labels_select on public.email_thread_labels
  using (company_id = any (app.current_email_company_ids())
         and account_id = any ((select app.cuentas_email_visibles())::uuid[]));

-- email_thread_reads ya usa app.puede_ver_cuenta_email, que ahora mira el dueño.

-- ── Funciones SECURITY DEFINER que chequeaban sólo la empresa ────────────────
do $$
declare
  v_def text;
  v_nuevo text;
  r record;
begin
  for r in
    select * from (values
      -- Las que operan sobre UN hilo de una casilla: además de la empresa,
      -- la casilla tiene que ser visible.
      ('public.asignar_hilo_email(uuid,text,uuid)',
       'if not (v_empresa = any (app.current_email_company_ids())) then',
       'if not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      ('public.cambiar_estado_email(uuid,text,text)',
       'if not (v_empresa = any (app.current_email_company_ids())) then',
       'if not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      ('public.eliminar_hilo_email(uuid,text,boolean)',
       'if not (v_empresa = any (app.current_email_company_ids())) then',
       'if not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      ('public.etiquetar_hilo_email(uuid,text,uuid,boolean)',
       'if not (v_empresa = any (app.current_email_company_ids())) then',
       'if not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      ('public.vincular_cliente_email(uuid,text,uuid,uuid,text)',
       'if not (v_empresa = any (app.current_email_company_ids())) then',
       'if not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      ('public.registrar_descarte_borrador_email(uuid,text,text)',
       'if v_empresa is null or not (v_empresa = any (app.current_email_company_ids())) then',
       'if v_empresa is null or not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      -- Mandar desde una casilla ajena: la reserva del envío la frena.
      ('public.reservar_envio_email(uuid,uuid,text,text)',
       'if v_empresa is null or not (v_empresa = any (app.current_email_company_ids())) then',
       'if v_empresa is null or not (v_empresa = any (app.current_email_company_ids())) or not app.puede_ver_cuenta_email(p_account) then'),
      -- La bandeja: sólo hilos de casillas visibles.
      ('public.listar_bandeja_email(uuid,uuid,text,boolean,text,text,text,boolean,text,uuid,integer,integer,boolean,boolean)',
       'where t.company_id = p_company',
       'where t.company_id = p_company and t.account_id = any ((select app.cuentas_email_visibles())::uuid[])'),
      -- El pendiente del equipo: los correos personales no son trabajo del equipo.
      ('public.pendiente_por_persona(uuid)',
       'where t.company_id = p_company and st.deleted_at is null',
       'where t.company_id = p_company and st.deleted_at is null and exists (select 1 from email_accounts ea where ea.id = t.account_id and ea.owner_user_id is null)')
    ) as x(firma, viejo, nuevo)
  loop
    v_def := pg_get_functiondef(r.firma::regprocedure);
    if (length(v_def) - length(replace(v_def, r.viejo, ''))) / length(r.viejo) <> 1 then
      raise exception 'casillas personales: en % el texto a reemplazar no aparece exactamente una vez', r.firma;
    end if;
    v_nuevo := replace(v_def, r.viejo, r.nuevo);
    execute v_nuevo;
  end loop;
end $$;

-- ── El Asistente: manda desde la casilla propia si hay, si no desde la compartida ──
-- `p_desde` (opcional) elige una casilla por su dirección, entre las visibles.
drop function if exists public.asistente_preparar_email(uuid, text, text, text, text);

create function public.asistente_preparar_email(
  p_company uuid,
  p_para text,
  p_asunto text,
  p_texto text,
  p_cc text default null,
  p_desde text default null
) returns jsonb
language plpgsql
stable
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_re constant text := '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$';
  v_para text[]; v_cc text[]; v_malos text[];
  v_cuenta record; v_nombre text; v_empresa text;
  v_asunto text := btrim(coalesce(p_asunto, ''));
  v_texto text := btrim(coalesce(p_texto, ''));
  v_desde text := lower(btrim(coalesce(p_desde, '')));
begin
  if v_asunto = '' then
    return jsonb_build_object('error', 'Falta el asunto.');
  end if;
  if v_texto = '' then
    return jsonb_build_object('error', 'Falta el texto del correo.');
  end if;
  if length(v_asunto) > 200 then
    return jsonb_build_object('error', 'El asunto es demasiado largo (máximo 200 caracteres).');
  end if;
  if length(v_texto) > 20000 then
    return jsonb_build_object('error', 'El texto es demasiado largo (máximo 20.000 caracteres).');
  end if;

  select array_agg(distinct x) into v_para
    from unnest(regexp_split_to_array(lower(coalesce(p_para, '')), '[,;\s]+')) x where x <> '';
  select array_agg(distinct x) into v_cc
    from unnest(regexp_split_to_array(lower(coalesce(p_cc, '')), '[,;\s]+')) x where x <> '';
  v_cc := array(select x from unnest(coalesce(v_cc, '{}')) x where not x = any(coalesce(v_para, '{}')));

  if coalesce(array_length(v_para, 1), 0) = 0 then
    return jsonb_build_object('error', 'Falta a quién mandarlo («para»).');
  end if;
  select array_agg(x) into v_malos
    from unnest(v_para || v_cc) x where x !~ v_re;
  if v_malos is not null then
    return jsonb_build_object('error', 'Estas direcciones no son válidas: ' || array_to_string(v_malos, ', ') || '.');
  end if;
  if array_length(v_para, 1) + coalesce(array_length(v_cc, 1), 0) > 20 then
    return jsonb_build_object('error', 'Son demasiados destinatarios (máximo 20 entre «para» y CC).');
  end if;

  -- La casilla: la pedida, o la propia, o la compartida de la empresa.
  select a.id, a.email_address into v_cuenta
    from email_accounts a
   where a.company_id = p_company and a.active
     and (a.owner_user_id is null or a.owner_user_id = auth.uid())
     and (v_desde = '' or lower(a.email_address) = v_desde)
   order by (a.owner_user_id is not null) desc, a.created_at
   limit 1;
  if v_cuenta.id is null then
    if v_desde <> '' then
      return jsonb_build_object('error', 'No tenés una casilla conectada con la dirección ' || v_desde || '.');
    end if;
    return jsonb_build_object('error', 'Esta empresa no tiene una cuenta de correo conectada en el ERP (Emails).');
  end if;

  select nullif(btrim(full_name), '') into v_nombre from profiles where id = auth.uid();
  select coalesce(nullif(btrim(name), ''), legal_name) into v_empresa from companies where id = p_company;

  -- El saludo de cierre lo escribe el agente; acá van sólo el nombre y la empresa.
  v_texto := v_texto || E'\n' || coalesce(v_nombre || E'\n', '') || coalesce(v_empresa, '');

  return jsonb_build_object(
    'desde', v_cuenta.email_address,
    'envio', jsonb_build_object(
      'account_id', v_cuenta.id,
      'para', to_jsonb(v_para),
      'cc', to_jsonb(v_cc),
      'asunto', v_asunto,
      'texto', v_texto,
      -- El mismo correo repetido el mismo día no sale dos veces.
      'client_request_id', md5(v_cuenta.id::text || array_to_string(v_para, ',') || array_to_string(v_cc, ',')
                               || v_asunto || v_texto || current_date::text)));
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $$;

revoke all on function public.asistente_preparar_email(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.asistente_preparar_email(uuid, text, text, text, text, text) to authenticated;

-- Los documentos: la misma elección de casilla (propia primero).
do $$
declare
  v_def text;
  v_viejo constant text := 'from email_accounts a where a.company_id = p_company and a.active order by a.created_at limit 1;';
  v_nuevo constant text := 'from email_accounts a where a.company_id = p_company and a.active and (a.owner_user_id is null or a.owner_user_id = auth.uid()) order by (a.owner_user_id is not null) desc, a.created_at limit 1;';
begin
  v_def := pg_get_functiondef('public.asistente_preparar_envio(uuid,text,text,text,text)'::regprocedure);
  if (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo) <> 1 then
    raise exception 'casillas personales: asistente_preparar_envio cambió, revisar a mano';
  end if;
  execute replace(v_def, v_viejo, v_nuevo);
end $$;
