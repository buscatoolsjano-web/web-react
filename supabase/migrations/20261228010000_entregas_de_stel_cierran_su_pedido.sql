-- Las entregas que llegan de STEL actualizan el estado de su pedido.
--
-- La sincronización guarda el pedido como «Sin entregar» la primera vez que lo
-- ve. Cuando después trae la nota de entrega, la cuelga del pedido pero no enlaza
-- los renglones, así que el pedido queda pendiente para siempre: 36 entregados
-- completos figuraban sin entregar.
--
-- Esta función enlaza cada renglón entregado con el del pedido (mismo producto) y
-- vuelve a derivar el estado con la regla de siempre. No mueve stock. Todo queda
-- en el registro de la corrida, y se deshace con `stel_revertir_reconciliacion`.

create or replace function public.stel_enlazar_entregas(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_company uuid; v_ped record; v_ent record; v_linea uuid; v_estado text;
  v_enlaces int := 0; v_entregados int := 0; v_parciales int := 0;
begin
  perform app.stel_exigir_servicio();
  v_company := app.stel_run_activo(p_run);
  perform app.stel_ctx_on(p_run);

  for v_ped in
    select o.id, o.external_id, o.fulfillment_status
      from sales_orders o
     where o.company_id = v_company
       and o.external_source = 'stel'
       and o.commercial_status = 'confirmed'
       and o.fulfillment_status in ('pending', 'partially_delivered')
       and exists (select 1 from deliveries d
                    where d.order_id = o.id and d.external_source = 'stel'
                      and d.status in ('shipped', 'delivered')
                      and coalesce(d.review_reason, '') not like '%NOT_IN_STEL%')
     order by o.id
       for update of o
  loop
    for v_ent in
      select dl.id, dl.product_id, dl.sku_snapshot, dl.quantity, d.external_id
        from delivery_lines dl
        join deliveries d on d.id = dl.delivery_id
       where d.order_id = v_ped.id and d.external_source = 'stel'
         and d.status in ('shipped', 'delivered')
         and coalesce(d.review_reason, '') not like '%NOT_IN_STEL%'
         and dl.order_line_id is null
         and dl.quantity > 0
       order by d.delivery_date, d.id, dl.line_no, dl.id
    loop
      -- Si el producto está repetido en el pedido, primero el renglón donde entra
      -- entero, después el que todavía tenga algo pendiente. Si ya está todo
      -- cubierto, no se enlaza: es de más, no una entrega de este renglón.
      select x.id into v_linea
        from (
          select sol.id, sol.line_no,
                 sol.quantity_ordered - coalesce((
                   select sum(l.quantity) from delivery_lines l
                     join deliveries e on e.id = l.delivery_id
                    where l.order_line_id = sol.id and e.status in ('shipped', 'delivered')), 0) as falta
            from sales_order_lines sol
           where sol.order_id = v_ped.id
             and sol.line_type <> 'chapter'
             and case when v_ent.product_id is not null then sol.product_id = v_ent.product_id
                      else sol.product_id is null and nullif(btrim(sol.sku_snapshot), '') = btrim(v_ent.sku_snapshot) end
        ) x
       where x.falta > 0
       order by (x.falta >= v_ent.quantity) desc, x.line_no, x.id
       limit 1;

      if v_linea is not null then
        update delivery_lines set order_line_id = v_linea where id = v_ent.id;
        perform app.stel_log(p_run, v_company, 'delivery_line', v_ent.id, v_ent.external_id, 'update',
                             'order_line_id', 'null'::jsonb, to_jsonb(v_linea));
        v_enlaces := v_enlaces + 1;
      end if;
    end loop;

    v_estado := app.derivar_cumplimiento(v_ped.id);
    if v_estado is distinct from v_ped.fulfillment_status then
      perform app.stel_log(p_run, v_company, 'order', v_ped.id, v_ped.external_id, 'update',
                           'fulfillment_status', to_jsonb(v_ped.fulfillment_status), to_jsonb(v_estado));
      if v_estado = 'delivered' then v_entregados := v_entregados + 1;
      elsif v_estado = 'partially_delivered' then v_parciales := v_parciales + 1;
      end if;
    end if;
  end loop;

  perform app.stel_ctx_off();
  return jsonb_build_object('enlaces', v_enlaces, 'entregados', v_entregados, 'parciales', v_parciales);
end $function$;

revoke all on function public.stel_enlazar_entregas(uuid) from public, anon, authenticated;
grant execute on function public.stel_enlazar_entregas(uuid) to service_role;

-- Esta entrega ya no existe en STEL y allá el pedido (PDV01369) sigue pendiente:
-- se marca para revisar y no cuenta como entregada hasta que alguien decida.
update public.deliveries
   set needs_review = true, review_reason = 'NOT_IN_STEL'
 where company_id = 'bbcb2cee-aeaa-43c9-a7a0-da0fb2b2f59c'
   and external_source = 'stel' and external_id = '63075026' and review_reason is null;
