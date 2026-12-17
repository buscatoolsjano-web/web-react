-- El borrador de cotización ya no mete renglones vacíos (2026-12-17).
--
-- QUÉ PASABA: cada renglón resuelto se agregaba así:
--   v_lineas := v_lineas || jsonb_build_object(...) || case ... end
-- y `||` se evalúa de izquierda a derecha: primero el renglón entra a la
-- lista, y DESPUÉS el `case` se suma a la LISTA, no al renglón. Resultado:
-- después de cada producto aparecía un `{}` suelto (o un `{"pidio": …}` suelto
-- cuando se lo encontró por nombre), que la tarjeta del Asistente dibujaba
-- como un renglón «» × 0.
--
-- ARREGLO: los paréntesis, para que el `case` se una al renglón. Lo demás
-- queda igual (misma firma: `create or replace` no crea sobrecarga y conserva
-- los permisos).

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
  v_lista    numeric;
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

    v_pid := null; v_prod := null; v_precio := null; v_lista := null; v_sku := null; v_nombre := null;

    if v_texto <> '' then
      -- Rápido: el SKU tal cual (Fase 243).
      v_pid := app.producto_por_sku_exacto(p_company, v_texto);
      if v_pid is not null then
        select p.sku, p.name into v_sku, v_nombre from products p where p.id = v_pid;
        select importe into v_lista from app.precio_de_lista(p_company, v_pid);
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
          v_lista := (v_prod ->> 'precio')::numeric;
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
        select ultimo_precio into v_precio from public.ultimo_precio_cliente(v_cli, v_pid) limit 1;
        if v_precio is not null then v_origen := 'último a este cliente';
        else v_precio := coalesce(v_lista, 0); v_origen := 'lista'; end if;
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
        'NO está lista: ' || v_faltan || ' línea(s) sin resolver. Decile a la persona cuáles son y '
        || 'pedile el SKU, o creá el producto con crear_producto si no existe. No inventes el producto.'
      else
        'Está lista. «total» es neto, sin IVA. Resumí a quién es, cuántos renglones y el total, y '
        || 'pedí confirmación antes de crearla.' end);
end $function$;
