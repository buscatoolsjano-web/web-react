-- Una cotización numerada por STEL se puede convertir en pedido.
--
-- «Generar pedido» fallaba en todas las COTI pendientes de Buscatools. Al crear
-- el pedido, la base pasa la cotización a «aceptada», y la regla de autoridad
-- tomaba ese cambio como una emisión en una serie que numera STEL. Pero su
-- número ya está emitido: sólo cambia el estado, y lo deriva la base.
--
-- Todo lo demás sigue igual: no se crean cotizaciones en una serie de STEL, no
-- se aceptan a mano, y pedidos y notas de entrega respetan su propia serie.
create or replace function app.guardar_autoridad_numeracion()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_doc_type text;
  v_estado_nuevo text;
  v_estado_viejo text;
  v_emitidos text[];
begin
  case tg_table_name
    when 'sales_quotes' then
      v_doc_type := 'quote';
      v_emitidos := array['sent', 'accepted'];
      v_estado_nuevo := new.status;
      v_estado_viejo := case when tg_op = 'UPDATE' then old.status end;
    when 'sales_orders' then
      v_doc_type := 'sales_order';
      v_emitidos := array['confirmed'];
      v_estado_nuevo := new.commercial_status;
      v_estado_viejo := case when tg_op = 'UPDATE' then old.commercial_status end;
    when 'deliveries' then
      v_doc_type := 'delivery';
      v_emitidos := array['shipped', 'delivered'];
      v_estado_nuevo := new.status;
      v_estado_viejo := case when tg_op = 'UPDATE' then old.status end;
    else
      raise exception 'guardar_autoridad_numeracion: tabla no soportada %', tg_table_name;
  end case;

  if app.es_importacion_externa(new.imported_at) then
    return new;
  end if;

  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     and not (new.company_id = any (app.current_writer_company_ids())) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    perform app.exigir_emision_erp(new.company_id, v_doc_type, new.series_code);
  elsif new.company_id is distinct from old.company_id then
    perform app.exigir_emision_erp(new.company_id, v_doc_type, new.series_code);
  elsif v_estado_nuevo = any (v_emitidos) and v_estado_nuevo is distinct from v_estado_viejo
        -- Una cotización que ya estuvo aceptada, rechazada o vencida fue emitida.
        and not (tg_table_name = 'sales_quotes' and v_estado_viejo in ('accepted', 'rejected', 'expired'))
        -- Y aceptarla porque ya tiene pedido tampoco emite nada: lo deriva la
        -- base (`cotizacion_sigue_a_su_pedido`), no una persona.
        and not (tg_table_name = 'sales_quotes' and v_estado_viejo = 'sent'
                 and app.en_workflow('estado_derivado', new.id)) then
    perform app.exigir_emision_erp(new.company_id, v_doc_type, new.series_code);
  end if;

  return new;
end $function$;
