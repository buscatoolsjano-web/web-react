-- El precio del Asistente, siempre en la moneda de la cotización (2026-12-29).
--
-- Tomaba el último precio cobrado al cliente sin mirar la moneda, y el de lista
-- igual: un producto vendido a $ 65.000 entraba a una cotización en dólares como
-- USD 65.000, y uno de USD 12,96 entraba a una en pesos como $ 12,96.
--
-- La regla es la misma que ya usa la pantalla (`porProductoEnMoneda`): sirve
-- sólo el precio en la moneda del documento. No se convierte: no hay un tipo de
-- cambio que alguien haya confirmado. Si sólo hay en otra, se pide.

-- El último a este cliente en esa moneda; si no, el de lista si está en esa
-- moneda. `precio` null = hay, pero en otra (`origen` dice cuál). Sin ningún
-- precio en ningún lado, 0, como hasta ahora.
create function app.precio_para_cotizar(p_company uuid, p_customer uuid, p_product uuid, p_moneda text)
returns table (precio numeric, origen text)
language plpgsql stable set search_path = public, pg_temp
as $$
declare
  v_moneda text := upper(btrim(p_moneda));
  v_otra   text;
  v_lista  record;
begin
  select u.ultimo_precio into precio
    from public.ultimo_precio_cliente(p_customer, p_product) u
   where upper(btrim(u.moneda)) = v_moneda and u.ultimo_precio is not null
   limit 1;
  if precio is not null then
    origen := 'último a este cliente';
    return next; return;
  end if;

  select l.importe, upper(btrim(l.moneda)) as moneda into v_lista
    from app.precio_de_lista(p_company, p_product) l;
  if v_lista.importe is not null and v_lista.moneda = v_moneda then
    precio := v_lista.importe; origen := 'lista';
    return next; return;
  end if;

  select string_agg(distinct m, ' y ') into v_otra
    from (select upper(btrim(u.moneda)) m from public.ultimo_precio_cliente(p_customer, p_product) u
           where u.ultimo_precio is not null
          union select v_lista.moneda where v_lista.importe is not null) x
   where m is not null;
  if v_otra is null then
    precio := 0; origen := 'lista';
  else
    origen := v_otra;
  end if;
  return next;
end;
$$;
revoke all on function app.precio_para_cotizar(uuid, uuid, uuid, text) from public;
grant execute on function app.precio_para_cotizar(uuid, uuid, uuid, text) to authenticated, service_role;

create or replace function public.asistente_preparar_cotizacion(p_company uuid, p_cliente text, p_productos jsonb, p_moneda text default null::text)
 returns jsonb
 language plpgsql
 stable
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_cli      uuid;
  v_cli_nom  text;
  -- Sin moneda: la de la lista por defecto de LA EMPRESA (EUR en Torquetools),
  -- no USD fijo.
  v_moneda   text := upper(coalesce(nullif(btrim(coalesce(p_moneda, '')), ''),
                      (select pl.currency_code from price_lists pl where pl.company_id = p_company and pl.is_default limit 1),
                      'USD'));
  v_l        jsonb;
  v_texto    text;
  v_cant     numeric;
  v_busq     jsonb;
  v_prod     jsonb;
  v_pid      uuid;
  v_sku      text;
  v_nombre   text;
  v_precio   numeric;
  v_pedido   numeric;
  v_desc     numeric;
  v_origen   text;
  v_lineas   jsonb := '[]'::jsonb;
  v_faltan   int := 0;
  v_n        int := 0;
begin
  if coalesce(btrim(p_cliente), '') = '' then
    return jsonb_build_object('error', 'Falta el cliente. Preguntale a quién es la cotización.');
  end if;
  if p_productos is null or jsonb_typeof(p_productos) <> 'array'
     or jsonb_array_length(p_productos) = 0 then
    return jsonb_build_object('error', 'Falta qué cotizar. Preguntale qué productos y cuántos.');
  end if;

  v_cli := app.cliente_por_texto(p_company, p_cliente);
  if v_cli is null then
    return jsonb_build_object('error',
      'No encontré al cliente «' || p_cliente || '». Buscalo con buscar_cliente y confirmá cuál es.');
  end if;
  select legal_name into v_cli_nom from customers where id = v_cli;

  for v_l in select value from jsonb_array_elements(p_productos)
  loop
    v_n := v_n + 1;
    v_texto := btrim(coalesce(v_l ->> 'producto', ''));
    v_cant  := coalesce(nullif(v_l ->> 'cantidad', '')::numeric, 1);
    if v_cant <= 0 then v_cant := 1; end if;
    v_pedido := nullif(v_l ->> 'precio_unitario', '')::numeric;
    v_desc   := least(greatest(coalesce(nullif(v_l ->> 'descuento', '')::numeric, 0), 0), 100);

    v_pid := null; v_prod := null; v_precio := null; v_sku := null; v_nombre := null;

    if v_texto <> '' then
      -- Rápido: el SKU tal cual (Fase 243).
      v_pid := app.producto_por_sku_exacto(p_company, v_texto);
      if v_pid is not null then
        select p.sku, p.name into v_sku, v_nombre from products p where p.id = v_pid;
      else
        v_busq := public.asistente_buscar_productos(p_company, v_texto, 3);
        v_prod := v_busq -> 'productos' -> 0;
        -- Sólo se da por bueno lo que coincide del todo o entró por código: un
        -- «parecido» acá es mercadería equivocada enviada a un cliente.
        if v_prod is not null
           and ((v_prod ->> 'encontrado_por') in ('sku', 'codigo', 'modelo')
                or (v_busq ->> 'coinciden_del_todo')::int >= 1) then
          select p.id, p.sku, p.name into v_pid, v_sku, v_nombre from products p
           where p.company_id = p_company and p.deleted_at is null
             and p.sku = v_prod ->> 'sku' limit 1;
        end if;
      end if;
    end if;

    if v_pid is null then
      v_faltan := v_faltan + 1;
      v_lineas := v_lineas || jsonb_build_object(
        'n', v_n, 'pidio', v_texto, 'cantidad', v_cant, 'resuelto', false,
        'nota', case when v_texto = '' then 'La línea vino sin producto.'
                     else 'No encontré «' || v_texto || '» sin dudas. Si no existe, crealo con crear_producto o pedí el SKU.' end);
    else
      -- El precio: el que mandaron (del Excel, de la oferta) manda; si no, el
      -- que se le cobró a ESTE cliente; si nunca compró, el de lista.
      if v_pedido is not null and v_pedido >= 0 then
        v_precio := v_pedido; v_origen := 'indicado';
      else
        select c.precio, c.origen into v_precio, v_origen
          from app.precio_para_cotizar(p_company, v_cli, v_pid, v_moneda) c;
      end if;

      -- Hay precio, pero en otra moneda: no se copia ni se convierte.
      if v_precio is null then
        v_faltan := v_faltan + 1;
        v_lineas := v_lineas || jsonb_build_object(
          'n', v_n, 'pidio', coalesce(v_sku, v_texto), 'cantidad', v_cant, 'resuelto', false, 'falta', 'precio',
          'nota', 'Falta el precio en ' || v_moneda || ': sólo hay en ' || v_origen || '.');
        continue;
      end if;

      -- Los paréntesis son el arreglo: el `case` se une al RENGLÓN, no a la lista.
      v_lineas := v_lineas || (jsonb_build_object(
        'n', v_n, 'cantidad', v_cant, 'resuelto', true,
        'product_id', v_pid, 'sku', v_sku, 'nombre', v_nombre,
        'precio', v_precio, 'origen_precio', v_origen, 'descuento', v_desc,
        'disponible', coalesce((select disponible from app.stock_de(v_pid)), 0))
        || case when upper(v_texto) <> upper(coalesce(v_sku, '')) then jsonb_build_object('pidio', v_texto) else '{}'::jsonb end);
    end if;
  end loop;

  return jsonb_build_object(
    'listo_para_confirmar', v_faltan = 0,
    'cliente', jsonb_build_object('id', v_cli, 'nombre', v_cli_nom),
    'moneda', v_moneda,
    'lineas', v_lineas,
    'renglones', v_n,
    'sin_resolver', v_faltan,
    'total', (select coalesce(round(sum((x ->> 'cantidad')::numeric * (x ->> 'precio')::numeric
                                         * (1 - coalesce((x ->> 'descuento')::numeric, 0) / 100)), 2), 0)
                from jsonb_array_elements(v_lineas) x where (x ->> 'resuelto')::boolean),
    'nota', case
      when v_faltan > 0 then
        'NO está lista: ' || v_faltan || ' línea(s) sin resolver; cada una dice en «nota» qué le falta. Si es el producto, pedile '
        || 'el SKU, o crealo con crear_producto si no existe. Si es el precio, pedíselo en esa moneda y mandalo '
        || 'en precio_unitario. No inventes ni conviertas nada.'
      else
        'Está lista. «total» es neto, sin IVA. Resumí a quién es, cuántos renglones y el total, y '
        || 'pedí confirmación antes de crearla.' end);
end $function$;

create or replace function public.asistente_editar_cotizacion(
  p_company uuid, p_numero text, p_productos jsonb default null, p_modo text default 'actualizar',
  p_titulo text default null, p_notas text default null, p_condicion_pago text default null,
  p_validez date default null, p_descuento_general numeric default null)
returns jsonb language plpgsql
set search_path to 'public', 'app', 'extensions', 'pg_temp'
as $function$
declare
  v_doc record; v_q sales_quotes%rowtype; v_modo text := lower(btrim(coalesce(p_modo, 'actualizar')));
  v_lineas jsonb; v_item jsonb; v_prod record; v_precio numeric; v_faltan jsonb := '[]'::jsonb; v_sin_precio jsonb := '[]'::jsonb;
  v_i int; v_pos int; v_cab jsonb := '{}'::jsonb; v_final jsonb := '[]'::jsonb; v_res jsonb; v_x jsonb; v_n int := 0;
begin
  select * into v_doc from app.asistente_documento(p_company, p_numero);
  if v_doc.id is null or v_doc.tipo <> 'cotizacion' then
    return jsonb_build_object('error', 'No encontré la cotización «' || coalesce(p_numero, '') || '».');
  end if;
  select * into v_q from sales_quotes where id = v_doc.id;
  if v_q.status not in ('draft', 'sent') then
    return jsonb_build_object('error', 'La cotización ' || v_q.number || ' está cerrada (' || v_q.status || ') y no se modifica.');
  end if;
  if v_modo not in ('actualizar', 'agregar', 'reemplazar', 'quitar') then
    return jsonb_build_object('error', 'modo tiene que ser actualizar, agregar, reemplazar o quitar.');
  end if;

  -- Las líneas de hoy, con su id: guardar_cotizacion conserva las que vienen
  -- con id y borra las que no.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'line_type', l.line_type, 'product_id', l.product_id,
           'sku_snapshot', l.sku_snapshot, 'name_snapshot', l.name_snapshot,
           'description_snapshot', l.description_snapshot, 'quantity', l.quantity,
           'unit_price', l.unit_price, 'discount_pct', l.discount_pct,
           'tax_treatment', l.tax_treatment, 'tax_rate_snapshot', l.tax_rate_snapshot) order by l.line_no), '[]'::jsonb)
    into v_lineas from sales_quote_lines l where l.quote_id = v_q.id;
  if v_modo = 'reemplazar' then v_lineas := '[]'::jsonb; end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_productos, '[]'::jsonb)) loop
    -- La línea que ya está con ese SKU (para actualizar o quitar).
    v_pos := null;
    select (o - 1) into v_pos from jsonb_array_elements(v_lineas) with ordinality e(x, o)
     where upper(coalesce(x ->> 'sku_snapshot', '')) = upper(btrim(coalesce(v_item ->> 'producto', ''))) limit 1;

    if v_modo = 'quitar' then
      if v_pos is null then
        v_faltan := v_faltan || to_jsonb(v_item ->> 'producto');
      else
        v_lineas := v_lineas - v_pos;
      end if;
      continue;
    end if;

    if v_modo = 'actualizar' and v_pos is not null then
      v_x := v_lineas -> v_pos;
      if v_item ? 'cantidad' then v_x := jsonb_set(v_x, '{quantity}', to_jsonb((v_item ->> 'cantidad')::numeric)); end if;
      if v_item ? 'precio_unitario' then v_x := jsonb_set(v_x, '{unit_price}', to_jsonb((v_item ->> 'precio_unitario')::numeric)); end if;
      if v_item ? 'descuento' then v_x := jsonb_set(v_x, '{discount_pct}', to_jsonb((v_item ->> 'descuento')::numeric)); end if;
      v_lineas := jsonb_set(v_lineas, array[v_pos::text], v_x);
      continue;
    end if;

    -- Renglón nuevo.
    select * into v_prod from app.asistente_producto(p_company, v_item ->> 'producto');
    if v_prod.id is null then
      v_faltan := v_faltan || to_jsonb(v_item ->> 'producto');
      continue;
    end if;
    v_precio := nullif(v_item ->> 'precio_unitario', '')::numeric;
    if v_precio is null then
      select c.precio into v_precio
        from app.precio_para_cotizar(p_company, v_q.customer_id, v_prod.id, v_q.currency_code) c;
      if v_precio is null then
        v_sin_precio := v_sin_precio || to_jsonb(v_prod.sku);
        continue;
      end if;
    end if;
    v_lineas := v_lineas || jsonb_build_object(
      'line_type', 'item', 'product_id', v_prod.id, 'sku_snapshot', v_prod.sku, 'name_snapshot', v_prod.nombre,
      'quantity', coalesce(nullif(v_item ->> 'cantidad', '')::numeric, 1), 'unit_price', v_precio,
      'discount_pct', coalesce(nullif(v_item ->> 'descuento', '')::numeric, 0),
      'tax_treatment', 'vat_21', 'tax_rate_snapshot', 21);
  end loop;

  if jsonb_array_length(v_faltan) > 0 then
    return jsonb_build_object('error', 'No cambié nada: hay renglones que no encontré.', 'no_encontrados', v_faltan,
      'nota', case when v_modo = 'quitar' then 'Esos SKU no están en la cotización.'
                   else 'Pedí el SKU exacto, o crealo con crear_producto si no existe.' end);
  end if;
  if jsonb_array_length(v_sin_precio) > 0 then
    return jsonb_build_object('error', 'No cambié nada: falta el precio en ' || v_q.currency_code || '.', 'sin_precio', v_sin_precio,
      'nota', 'Esos productos sólo tienen precio en otra moneda. Pedí el precio en ' || v_q.currency_code
              || ' y mandalo en precio_unitario. No lo conviertas.');
  end if;
  if jsonb_array_length(v_lineas) = 0 then
    return jsonb_build_object('error', 'La cotización quedaría sin renglones. No cambié nada.');
  end if;

  -- line_no 1..n. Antes se corren las de hoy lejos, porque (quote_id, line_no)
  -- es único y guardar_cotizacion las actualiza de a una.
  update sales_quote_lines set line_no = line_no + 100000 where quote_id = v_q.id;
  for v_x in select value from jsonb_array_elements(v_lineas) loop
    v_n := v_n + 1;
    v_final := v_final || (v_x || jsonb_build_object('line_no', v_n));
  end loop;

  if p_titulo is not null then v_cab := v_cab || jsonb_build_object('title', p_titulo); end if;
  if p_notas is not null then v_cab := v_cab || jsonb_build_object('notes', p_notas); end if;
  if p_condicion_pago is not null then v_cab := v_cab || jsonb_build_object('payment_terms', p_condicion_pago); end if;
  if p_validez is not null then v_cab := v_cab || jsonb_build_object('valid_until', p_validez); end if;
  if p_descuento_general is not null then v_cab := v_cab || jsonb_build_object('discount_pct', p_descuento_general); end if;

  v_res := public.guardar_cotizacion(v_q.id, (select updated_at from sales_quotes where id = v_q.id), v_cab, v_final);
  select * into v_q from sales_quotes where id = v_q.id;
  return jsonb_build_object('editada', true, 'numero', v_q.number, 'renglones', v_n,
    'neto', v_q.subtotal, 'total', v_q.total, 'moneda', v_q.currency_code,
    'nota', 'Guardada. «neto» sin IVA, «total» con IVA. Revisala con ver_documento.');
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $function$;
