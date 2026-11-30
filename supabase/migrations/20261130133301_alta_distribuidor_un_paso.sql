-- Alta de distribuidor en un paso (2026-11-30).
--
-- «Desde Usuarios ponés Agregar distribuidor, un mail y una contraseña, y listo.»
-- Por dentro sigue siendo una empresa propia (es lo que separa sus clientes y
-- cotizaciones de los nuestros), pero quien da el alta no lo ve: la Edge
-- Function `config-usuarios` crea la cuenta con su contraseña y estas dos
-- funciones hacen el resto en una transacción.
--
--   · config_validar_alta_distribuidor: antes de crear la cuenta (quien pide es
--     administrador general, la empresa dueña es completa, el mail está libre).
--   · config_alta_distribuidor: la empresa (módulos: sólo pedidos y entregas,
--     además de lo básico), sus series, lista, depósito, la membresía admin del
--     distribuidor y la de quien lo dio de alta (para poder darle soporte), y el
--     catálogo compartido con el descuento elegido.
-- Las dos sólo las llama la Edge Function (service_role): nunca el navegador.

create or replace function public.config_validar_alta_distribuidor(p_actor uuid, p_owner uuid, p_email text)
 returns void
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'auth', 'pg_temp'
as $$
begin
  if not exists (select 1 from app.general_admins where user_id = p_actor) then raise exception 'sin_permiso'; end if;
  if not exists (select 1 from companies where id = p_owner and modulos is null) then raise exception 'empresa_invalida'; end if;
  if exists (select 1 from auth.users where lower(email) = lower(btrim(p_email))) then raise exception 'email_en_uso'; end if;
end
$$;

create or replace function public.config_alta_distribuidor(
  p_actor uuid,
  p_owner uuid,
  p_user uuid,
  p_nombre text,
  p_descuento numeric
)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_moneda text;
  v_base text;
  v_slug text;
  v_n int := 1;
  v_company uuid;
begin
  if not exists (select 1 from app.general_admins where user_id = p_actor) then raise exception 'sin_permiso'; end if;
  if not exists (select 1 from companies where id = p_owner and modulos is null) then raise exception 'empresa_invalida'; end if;
  if v_nombre = '' or length(v_nombre) > 120 then raise exception 'nombre_invalido'; end if;
  if coalesce(p_descuento, 0) < 0 or coalesce(p_descuento, 0) >= 100 then raise exception 'descuento_invalido'; end if;

  -- La moneda del distribuidor: la del catálogo del dueño (así sus costos y el
  -- PVP sugerido se leen sin convertir).
  select coalesce((select currency_code from price_lists where company_id = p_owner and is_default limit 1),
                  (select default_currency from companies where id = p_owner))
    into v_moneda;

  v_base := app.slugificar(v_nombre);
  if v_base = '' then raise exception 'nombre_invalido'; end if;
  v_slug := v_base;
  while exists (select 1 from companies where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  insert into companies (slug, name, default_currency, is_active, catalogo_publico, modulos)
  values (v_slug, v_nombre, v_moneda, true, false, array['pedidos'])
  returning id into v_company;

  insert into document_sequences (company_id, doc_type, prefix, padding, next_number, series_code, is_default, is_selectable)
  values
    (v_company, 'customer',          'CLI',  5, 1, 'CLI',  true, true),
    (v_company, 'supplier',          'PROV', 5, 1, 'PROV', true, true),
    (v_company, 'quote',             'COTI', 5, 1, 'COTI', true, true),
    (v_company, 'sales_order',       'PDV',  5, 1, 'PDV',  true, true),
    (v_company, 'delivery',          'RT',   5, 1, 'RT',   true, true),
    (v_company, 'sales_invoice',     'FAC',  5, 1, 'FAC',  true, true),
    (v_company, 'purchase_order',    'PC',   5, 1, 'PC',   true, true),
    (v_company, 'goods_receipt',     'NTEP', 5, 1, 'NTEP', true, true),
    (v_company, 'supplier_invoice',  'FP',   5, 1, 'FP',   true, true),
    (v_company, 'maintenance_order', 'OS',   5, 1, 'OS',   true, true),
    (v_company, 'maintenance_asset', 'EQ',   5, 1, 'EQ',   true, true);

  insert into price_lists (company_id, name, currency_code, is_default)
  values (v_company, 'Lista base', v_moneda, true);

  insert into warehouses (company_id, code, name, is_default, is_active)
  values (v_company, 'PRIN', 'Depósito principal', true, true);

  insert into company_memberships (user_id, company_id, role, status) values (p_user, v_company, 'admin', 'active');
  insert into company_memberships (user_id, company_id, role, status) values (p_actor, v_company, 'admin', 'active')
    on conflict do nothing;

  insert into catalog_shares (owner_company_id, distributor_company_id, descuento_pct, is_active, created_by)
  values (p_owner, v_company, coalesce(p_descuento, 0), true, p_actor);

  return v_company;
end
$$;

revoke all on function public.config_validar_alta_distribuidor(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.config_alta_distribuidor(uuid, uuid, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.config_validar_alta_distribuidor(uuid, uuid, text) to service_role;
grant execute on function public.config_alta_distribuidor(uuid, uuid, uuid, text, numeric) to service_role;

-- Lo mínimo para un distribuidor: sólo pedidos y entregas además de lo básico
-- (catálogo, clientes, cotizaciones, configuración). El demo pasa a eso.
update companies set modulos = array['pedidos'] where name = 'Distribuidor Demo' and modulos is not null;
