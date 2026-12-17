-- Crear un producto desde el Asistente, con su costo y de dónde salió (2026-12-17).
--
-- PARA QUÉ: «buscame esto en Mercado Libre; si me cierra, crealo y ponelo en
-- una cotización». El Asistente encuentra la publicación, la persona la mira
-- y dice que sí: el producto nace con el precio de la publicación como COSTO
-- (en su moneda: casi siempre ARS), el precio de venta que la persona dijo y
-- el enlace a la publicación, para poder volver a mirarla.
--
-- Agrega tres parámetros opcionales a `asistente_crear_producto`:
--   p_costo, p_moneda_costo → erp_cargar_datos_comerciales (columnas cost_*)
--   p_enlace                → description_long («Alta desde …: <url>»)
--
-- CAMBIA LA FIRMA, así que primero se borra la vieja: un `create or replace`
-- con más parámetros crea una SOBRECARGA y las llamadas por nombre fallan por
-- ambigüedad. Lo demás queda igual que en 20261111221946.

drop function if exists public.asistente_crear_producto(uuid, text, text, text, numeric, text);

create function public.asistente_crear_producto(
  p_company uuid, p_sku text, p_nombre text, p_marca text default null,
  p_precio_lista numeric default null, p_moneda text default null,
  p_costo numeric default null, p_moneda_costo text default null, p_enlace text default null)
returns jsonb language plpgsql
set search_path to 'public', 'app', 'pg_temp'
as $function$
declare
  v_rol    text;
  v_sku    text := btrim(coalesce(p_sku, ''));
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_marca  text := nullif(btrim(coalesce(p_marca, '')), '');
  v_previo record;
  v_cat    uuid;
  v_brand  uuid;
  v_lista_moneda text;
  v_moneda text := nullif(upper(btrim(coalesce(p_moneda, ''))), '');
  v_moneda_costo text := nullif(upper(btrim(coalesce(p_moneda_costo, ''))), '');
  v_enlace text := nullif(btrim(coalesce(p_enlace, '')), '');
  v_id     uuid;
begin
  select cm.role into v_rol from public.company_memberships cm
   where cm.user_id = auth.uid() and cm.company_id = p_company and cm.status = 'active' limit 1;
  if v_rol is null then return jsonb_build_object('error', 'Esa empresa no es tuya.'); end if;
  if v_rol not in ('admin', 'employee') then
    return jsonb_build_object('error', 'Tu rol en el ERP no da de alta productos.');
  end if;
  if v_sku = '' then return jsonb_build_object('error', 'Falta el SKU.'); end if;
  if v_nombre = '' then return jsonb_build_object('error', 'Falta el nombre del producto.'); end if;
  if p_precio_lista is not null and p_precio_lista <= 0 then
    return jsonb_build_object('error', 'El precio de lista tiene que ser mayor que cero.');
  end if;
  if p_costo is not null and p_costo <= 0 then
    return jsonb_build_object('error', 'El costo tiene que ser mayor que cero.');
  end if;
  if p_costo is not null and v_moneda_costo is null then
    return jsonb_build_object('error', 'Falta la moneda del costo (ARS, USD o EUR).');
  end if;
  if v_moneda_costo is not null and v_moneda_costo not in ('ARS', 'USD', 'EUR') then
    return jsonb_build_object('error', 'La moneda del costo tiene que ser ARS, USD o EUR.');
  end if;
  -- Sólo direcciones web de verdad: el enlace se muestra en la ficha.
  if v_enlace is not null and (v_enlace !~* '^https?://[^\s]+$' or length(v_enlace) > 500) then
    return jsonb_build_object('error', 'El enlace tiene que ser una dirección web (https://…).');
  end if;

  -- Duplicados por SKU, sin distinguir mayúsculas e incluyendo los dados de baja.
  select p.id, p.sku, p.name, p.deleted_at, (select importe from app.precio_de_lista(p_company, p.id)) as precio
    into v_previo
    from products p
   where p.company_id = p_company and upper(p.sku) = upper(v_sku)
   order by p.deleted_at nulls first
   limit 1;
  if v_previo.id is not null then
    return jsonb_build_object(
      'ya_existia', true, 'sku', v_previo.sku, 'nombre', v_previo.name, 'precio_lista', v_previo.precio,
      'dado_de_baja', v_previo.deleted_at is not null,
      'nota', case when v_previo.deleted_at is not null
                then 'Ese SKU existe pero está dado de baja: NO se creó otro. Que lo reactiven desde el ERP.'
                else 'Ese SKU ya existe: NO se creó otro. Usalo tal cual en la cotización.' end);
  end if;

  select pl.currency_code into v_lista_moneda from price_lists pl
   where pl.company_id = p_company and pl.is_default limit 1;
  if p_precio_lista is not null and v_moneda is not null and v_lista_moneda is distinct from v_moneda then
    return jsonb_build_object('error',
      'La lista de precios de esta empresa está en ' || coalesce(v_lista_moneda, '(sin lista)') || ', no en '
      || v_moneda || '. Pasá el precio en ' || coalesce(v_lista_moneda, 'la moneda de la lista') || ' o sin precio.');
  end if;

  -- Nace en el rubro de revisión, como lo que crea la sync: alguien lo clasifica después.
  select pc.id into v_cat from product_categories pc
   where pc.company_id = p_company and pc.name ilike 'Pendiente de clasificaci%' limit 1;
  if v_cat is null then
    return jsonb_build_object('error', 'Esta empresa no tiene el rubro «Pendiente de clasificación»: dalo de alta desde el ERP.');
  end if;

  -- La marca: si es una de las de herramienta, por id; si no, como texto (marca_disp).
  if v_marca is not null then
    select b.id into v_brand from brands b
     where b.company_id = p_company and upper(btrim(b.name)) = upper(v_marca) limit 1;
  end if;

  insert into products (company_id, sku, name, category_id, brand_id, attributes, status, needs_review, description_long)
  values (p_company, v_sku, v_nombre, v_cat, v_brand,
          case when v_marca is not null and v_brand is null then jsonb_build_object('marca_disp', v_marca) else '{}'::jsonb end,
          'active', true,
          case when v_enlace is not null then 'Alta desde una publicación de internet: ' || v_enlace end)
  returning id into v_id;

  if p_precio_lista is not null or p_costo is not null then
    perform public.erp_cargar_datos_comerciales(p_company, v_id, p_costo, v_moneda_costo, p_precio_lista, null);
  end if;

  return jsonb_build_object(
    'creado', true, 'sku', v_sku, 'nombre', v_nombre, 'marca', v_marca,
    'precio_lista', p_precio_lista, 'moneda', v_lista_moneda,
    'costo', p_costo, 'moneda_costo', v_moneda_costo, 'enlace', v_enlace,
    'nota', 'Creado en el rubro «Pendiente de clasificación» y marcado para revisar. Ya se puede usar por su SKU en una cotización.');
end
$function$;

grant execute on function public.asistente_crear_producto(uuid, text, text, text, numeric, text, numeric, text, text) to authenticated, service_role;
revoke execute on function public.asistente_crear_producto(uuid, text, text, text, numeric, text, numeric, text, text) from anon, public;
