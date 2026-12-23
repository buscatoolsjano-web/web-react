-- De la cotización a la nota de entrega en un solo paso.
--
-- Hoy son tres pantallas: generar el pedido, confirmarlo y generar la nota de
-- entrega. Esta función encadena las MISMAS tres operaciones en una sola
-- transacción: si la nota de entrega no se puede emitir, tampoco queda un
-- pedido suelto ni un número gastado.
--
-- No repite ninguna regla: la serie, la autoridad de numeración, el pedido
-- duplicado y el pendiente los siguen decidiendo las funciones de siempre.
--
-- La nota de entrega nace en BORRADOR, igual que desde el pedido: no mueve
-- stock hasta que alguien la despacha.
--
-- `security invoker`: quien llama necesita los mismos permisos que haciendo
-- los tres pasos a mano.

create or replace function public.cotizacion_a_entrega(
  p_quote uuid,
  p_esperado timestamptz default null,
  p_serie_pedido text default null,
  p_serie_entrega text default null,
  p_fecha date default null
)
returns jsonb
language plpgsql
security invoker
set search_path to 'public', 'app', 'pg_temp'
as $function$
declare
  v_pedido  jsonb;
  v_order   uuid;
  v_lineas  jsonb;
  v_entrega jsonb;
begin
  if nullif(btrim(coalesce(p_serie_pedido, '')), '') is null then
    v_pedido := public.convertir_cotizacion_en_pedido(p_quote, p_esperado);
  else
    v_pedido := public.convertir_cotizacion_en_pedido_en_serie(p_quote, p_esperado, p_serie_pedido);
  end if;
  v_order := (v_pedido ->> 'id')::uuid;

  update sales_orders set commercial_status = 'confirmed'
   where id = v_order and commercial_status = 'draft';
  if not found then
    raise exception 'PEDIDO_NO_CONFIRMADO';
  end if;
  perform public.registrar_evento_venta('sales_order', v_order, 'approved', 'draft', 'confirmed', null);

  -- Todo lo pedido, en el orden del documento.
  select coalesce(jsonb_agg(jsonb_build_object('order_line_id', p.order_line_id, 'quantity', p.pendiente)
                            order by l.line_no, l.id), '[]'::jsonb)
    into v_lineas
    from app.pendiente_de_pedido(v_order, null) p
    join sales_order_lines l on l.id = p.order_line_id
   where p.pendiente > 0;

  v_entrega := public.crear_remito_desde_pedido(v_order, v_lineas, p_fecha, null, p_serie_entrega);

  return jsonb_build_object(
    'pedido_id', v_order, 'pedido', v_pedido ->> 'number',
    'entrega_id', v_entrega ->> 'id', 'entrega', v_entrega ->> 'number',
    'lineas', v_entrega -> 'lineas');
end;
$function$;

revoke all on function public.cotizacion_a_entrega(uuid, timestamptz, text, text, date) from public, anon;
grant execute on function public.cotizacion_a_entrega(uuid, timestamptz, text, text, date) to authenticated, service_role;
