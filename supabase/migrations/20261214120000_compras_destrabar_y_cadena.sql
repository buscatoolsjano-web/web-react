-- Compras · etapas 1 y 2 del rediseño (2026-12-14)
--
-- 1. Una factura ANULADA ya no traba la nota de entrega: `anular_recepcion`
--    sólo mira facturas en borrador o registradas, y nombra cuáles.
-- 2. Lo anulado se puede borrar (con motivo, queda en deletion_log):
--    facturas y notas de entrega anuladas.
-- 3. Una factura registrada deja cambiar lo que no es contable: número del
--    proveedor, vencimiento, condición de pago y notas.
-- 4. `deshacer_compra`: deshace la cadena entera de un pedido (facturas →
--    notas de entrega → pedido) en una transacción, con simulación previa.
-- 5. `cadena_de_compra`: pedido, notas de entrega y facturas de una compra,
--    para la barra de la cadena y el botón del paso siguiente.

-- ── 1 · anular_recepcion ───────────────────────────────────────────────────
create or replace function public.anular_recepcion(p_receipt uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_r        goods_receipts;
  v_rol      text;
  v_motivo   text := nullif(btrim(coalesce(p_motivo, '')), '');
  r          record;
  v_movs     int := 0;
  v_estado   text;
  v_sku      text;
  v_facturas text;
begin
  select * into v_r from goods_receipts where id = p_receipt for update;
  if not found then
    raise exception 'La recepción no existe' using errcode = 'no_data_found';
  end if;

  v_rol := app."current_role"(v_r.company_id);
  if v_rol is null or v_rol not in ('admin', 'employee') then
    raise exception 'Sin permiso para anular recepciones en esta empresa' using errcode = 'insufficient_privilege';
  end if;

  if v_r.status = 'cancelled' then
    return jsonb_build_object('ya_anulada', true, 'movimientos', 0);
  end if;
  if v_r.status <> 'confirmed' then
    raise exception 'La recepción % está en borrador: no movió stock, se borra directamente', v_r.number
      using errcode = 'restrict_violation';
  end if;
  if v_motivo is null then
    raise exception 'Falta el motivo de la anulación' using errcode = 'check_violation';
  end if;

  -- Sólo traba una factura viva. Una anulada ya no factura nada: antes la
  -- contaba igual y, como una anulada no se borraba, la recepción quedaba
  -- imposible de anular.
  select string_agg(distinct f.number, ', ') into v_facturas
    from supplier_invoice_lines sil
    join goods_receipt_lines rl on rl.id = sil.goods_receipt_line_id
    join supplier_invoices f on f.id = sil.supplier_invoice_id
   where rl.goods_receipt_id = p_receipt
     and f.status <> 'cancelled';
  if v_facturas is not null then
    raise exception 'La recepción % está en la factura %: anulá o descartá primero esa factura', v_r.number, v_facturas
      using errcode = 'restrict_violation';
  end if;

  for r in
    select m.product_id, m.warehouse_id, sum(m.quantity) neto
      from stock_movements m
     where m.source_type = 'goods_receipt' and m.source_id = p_receipt
     group by m.product_id, m.warehouse_id
    having sum(m.quantity) <> 0
  loop
    if coalesce((select b.on_hand from stock_balances b
                  where b.product_id = r.product_id and b.warehouse_id = r.warehouse_id
                  for update), 0) < r.neto then
      select sku into v_sku from products where id = r.product_id;
      raise exception 'De % ya salió mercadería: en el depósito quedan menos unidades de las que entraron con %',
        coalesce(v_sku, 'un producto'), v_r.number
        using errcode = 'check_violation';
    end if;

    insert into stock_movements (company_id, product_id, warehouse_id, movement_type,
                                 quantity, source_type, source_id, notes, created_by)
    values (v_r.company_id, r.product_id, r.warehouse_id, 'return_out',
            -r.neto, 'goods_receipt_cancel', p_receipt,
            'Anulación de la recepción ' || v_r.number || ': ' || v_motivo, auth.uid());
    v_movs := v_movs + 1;
  end loop;

  perform set_config('app.anulando_recepcion', p_receipt::text, true);
  update goods_receipts
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_motivo
   where id = p_receipt;
  perform set_config('app.anulando_recepcion', '', true);

  if v_r.purchase_order_id is not null then
    v_estado := app.derivar_receipt_status(v_r.purchase_order_id);
  end if;

  perform registrar_evento_compra('goods_receipt', p_receipt, 'cancel', 'confirmed', 'cancelled',
    jsonb_build_object('motivo', v_motivo, 'movimientos', v_movs));

  return jsonb_build_object('ya_anulada', false, 'movimientos', v_movs, 'receipt_status_pedido', v_estado);
end
$$;

-- ── 2 · Notas de entrega: lo anulado se borra ──────────────────────────────
create or replace function app.proteger_recepcion_confirmada()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_mantenimiento boolean; v_facturas text;
begin
  v_mantenimiento := auth.uid() is null and coalesce(auth.role(), '') = 'service_role';

  if tg_op = 'DELETE' then
    -- Una confirmada movió stock: primero se anula (devuelve el stock).
    -- Una anulada ya devolvió todo: se puede borrar.
    if old.status = 'confirmed' and not v_mantenimiento then
      raise exception 'La recepción % movió stock: anulala primero, después se puede borrar', old.number
        using errcode = 'restrict_violation';
    end if;
    select string_agg(distinct f.number, ', ') into v_facturas
      from supplier_invoice_lines sil
      join goods_receipt_lines rl on rl.id = sil.goods_receipt_line_id
      join supplier_invoices f on f.id = sil.supplier_invoice_id
     where rl.goods_receipt_id = old.id;
    if v_facturas is not null and not v_mantenimiento then
      raise exception 'La recepción % está en la factura %: borrá primero esa factura', old.number, v_facturas
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  if old.status = 'confirmed'
     and new.status = 'cancelled'
     and coalesce(current_setting('app.anulando_recepcion', true), '') = old.id::text then
    return new;
  end if;

  if old.status in ('confirmed', 'cancelled') then
    raise exception 'La recepción % está %: no se modifica', old.number,
      case old.status when 'confirmed' then 'confirmada' else 'anulada' end
      using errcode = 'restrict_violation';
  end if;
  if new.number is distinct from old.number or new.series_code is distinct from old.series_code then
    raise exception 'El número de la recepción no se cambia' using errcode = 'restrict_violation';
  end if;

  if new.status = 'confirmed'
     and coalesce(current_setting('app.confirmando_recepcion', true), '') <> new.id::text then
    raise exception 'Una recepción se confirma con confirmar_recepcion(), no cambiándole el estado'
      using errcode = 'restrict_violation';
  end if;
  if new.status = 'cancelled' then
    raise exception 'Una recepción se anula con anular_recepcion()' using errcode = 'restrict_violation';
  end if;

  return new;
end
$$;

-- ── 2 y 3 · Facturas: lo anulado se borra; lo registrado deja cambiar datos ─
create or replace function app.proteger_factura_registrada()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mantenimiento boolean;
  -- Lo que no cambia importes, líneas ni a quién se le debe.
  c_editables constant text[] := array['supplier_number', 'due_date', 'payment_terms', 'notes', 'updated_at', 'updated_by'];
begin
  v_mantenimiento := auth.uid() is null and coalesce(auth.role(), '') = 'service_role';

  if tg_op = 'DELETE' then
    -- Un borrador se descarta y una anulada se borra. Una registrada es una
    -- deuda viva: primero se anula.
    if old.status = 'registered' and not v_mantenimiento then
      raise exception 'La factura % está registrada: anulala primero, después se puede borrar', old.number
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  if new.number is distinct from old.number
     or new.series_code is distinct from old.series_code then
    raise exception 'La referencia interna de la factura no se cambia'
      using errcode = 'restrict_violation';
  end if;

  if old.status = 'cancelled' then
    raise exception 'La factura % está anulada: no se modifica', old.number
      using errcode = 'restrict_violation';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft'      and new.status in ('registered', 'cancelled')) or
      (old.status = 'registered' and new.status = 'cancelled')
    ) then
      raise exception 'Transición no permitida: % → %', old.status, new.status
        using errcode = 'restrict_violation';
    end if;

    if new.status = 'registered'
       and coalesce(current_setting('app.registrando_factura', true), '') <> new.id::text then
      raise exception 'Una factura se registra con registrar_factura_proveedor(), no cambiándole el estado'
        using errcode = 'restrict_violation';
    end if;

    return new;
  end if;

  -- Registrada: sólo los datos que no son contables.
  if old.status = 'registered'
     and (to_jsonb(new) - c_editables) is distinct from (to_jsonb(old) - c_editables) then
    raise exception 'La factura % está registrada: sólo se cambian el número del proveedor, el vencimiento, la condición de pago y las notas', old.number
      using errcode = 'restrict_violation';
  end if;

  return new;
end
$$;

-- ── 4 · deshacer_compra ────────────────────────────────────────────────────
-- Deshace todo lo que salió de un pedido, en orden: facturas, notas de
-- entrega y el pedido. Con p_simular devuelve el plan sin tocar nada, para
-- mostrarlo antes de confirmar. Con p_borrar, además de anular, borra (todo
-- queda en deletion_log con el motivo). Si algo no se puede (una factura que
-- también factura otro pedido, mercadería que ya salió) devuelve `bloqueo`
-- y no hace nada.
create or replace function public.deshacer_compra(
  p_pedido  uuid,
  p_motivo  text,
  p_borrar  boolean default false,
  p_simular boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_o       purchase_orders;
  v_rol     text;
  v_motivo  text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_pasos   jsonb := '[]'::jsonb;
  v_bloqueo text;
  v_fact    jsonb;
  r         record;
  v_accion  text;
begin
  select * into v_o from purchase_orders where id = p_pedido;
  if not found then
    raise exception 'El pedido no existe' using errcode = 'no_data_found';
  end if;
  v_rol := app."current_role"(v_o.company_id);
  if v_rol is null or v_rol not in ('admin', 'employee') then
    raise exception 'Sin permiso para deshacer compras en esta empresa' using errcode = 'insufficient_privilege';
  end if;

  -- Facturas que tocan este pedido (por la línea del pedido o por la nota de entrega).
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.number, 'estado', x.status) order by x.number), '[]'::jsonb)
    into v_fact
    from (select distinct f.id, f.number, f.status
    from supplier_invoices f
    join supplier_invoice_lines il on il.supplier_invoice_id = f.id
    left join goods_receipt_lines rl on rl.id = il.goods_receipt_line_id
    left join goods_receipts gr on gr.id = rl.goods_receipt_id
    left join purchase_order_lines pl on pl.id = il.purchase_order_line_id
   where pl.purchase_order_id = p_pedido or gr.purchase_order_id = p_pedido) x;

  -- Una factura que también factura otro pedido no se toca desde acá.
  select string_agg(format('%s (también tiene %s)', x.numero, x.otros), '; ') into v_bloqueo
    from (
      select fx->>'numero' numero, string_agg(distinct o2.number, ', ') otros
        from jsonb_array_elements(v_fact) fx
        join supplier_invoice_lines il on il.supplier_invoice_id = (fx->>'id')::uuid
        left join goods_receipt_lines rl on rl.id = il.goods_receipt_line_id
        left join goods_receipts gr on gr.id = rl.goods_receipt_id
        left join purchase_order_lines pl on pl.id = il.purchase_order_line_id
        join purchase_orders o2 on o2.id = coalesce(pl.purchase_order_id, gr.purchase_order_id)
       where o2.id <> p_pedido
       group by fx->>'numero'
    ) x;
  if v_bloqueo is not null then
    v_bloqueo := 'Hay facturas que también facturan otros pedidos: ' || v_bloqueo || '. Resolvelas desde la factura.';
  end if;

  -- Mercadería que ya salió: anular la nota de entrega no podría devolverla.
  if v_bloqueo is null then
    select string_agg(distinct format('%s (%s)', coalesce(p.sku, 'producto'), gr.number), ', ') into v_bloqueo
      from goods_receipts gr
      join lateral (
        select m.product_id, m.warehouse_id, sum(m.quantity) neto
          from stock_movements m
         where m.source_type = 'goods_receipt' and m.source_id = gr.id
         group by m.product_id, m.warehouse_id
        having sum(m.quantity) > 0
      ) mv on true
      left join stock_balances b on b.product_id = mv.product_id and b.warehouse_id = mv.warehouse_id
      left join products p on p.id = mv.product_id
     where gr.purchase_order_id = p_pedido and gr.status = 'confirmed'
       and coalesce(b.on_hand, 0) < mv.neto;
    if v_bloqueo is not null then
      v_bloqueo := 'Ya salió mercadería de lo recibido: ' || v_bloqueo || '. No se puede devolver al proveedor desde acá.';
    end if;
  end if;

  -- El plan.
  for r in select (e->>'id')::uuid id, e->>'numero' numero, e->>'estado' estado from jsonb_array_elements(v_fact) e loop
    v_accion := case r.estado
      when 'draft' then 'descartar'
      when 'registered' then case when p_borrar then 'anular_y_borrar' else 'anular' end
      else case when p_borrar then 'borrar' else 'nada' end
    end;
    v_pasos := v_pasos || jsonb_build_object('tipo', 'factura', 'id', r.id, 'numero', r.numero, 'estado', r.estado, 'accion', v_accion);
  end loop;
  for r in select id, number numero, status estado from goods_receipts where purchase_order_id = p_pedido order by number loop
    v_accion := case r.estado
      when 'draft' then 'descartar'
      when 'confirmed' then case when p_borrar then 'anular_y_borrar' else 'anular' end
      else case when p_borrar then 'borrar' else 'nada' end
    end;
    v_pasos := v_pasos || jsonb_build_object('tipo', 'recepcion', 'id', r.id, 'numero', r.numero, 'estado', r.estado, 'accion', v_accion);
  end loop;
  v_accion := case
    when p_borrar then 'borrar'
    when v_o.status = 'cancelled' then 'nada'
    else 'cancelar'
  end;
  v_pasos := v_pasos || jsonb_build_object('tipo', 'pedido', 'id', v_o.id, 'numero', v_o.number, 'estado', v_o.status, 'accion', v_accion);

  if p_simular or v_bloqueo is not null then
    return jsonb_build_object('simulado', true, 'bloqueo', v_bloqueo, 'pasos', v_pasos);
  end if;

  if v_motivo is null or length(v_motivo) < 4 then
    raise exception 'Hay que decir por qué se deshace: queda registrado' using errcode = 'check_violation';
  end if;

  -- 1 · Facturas.
  for r in select (e->>'id')::uuid id, e->>'estado' estado from jsonb_array_elements(v_fact) e loop
    if r.estado = 'registered' then
      update supplier_invoices set status = 'cancelled' where id = r.id;
      perform registrar_evento_compra('supplier_invoice', r.id, 'cancel', r.estado, 'cancelled',
        jsonb_build_object('motivo', v_motivo, 'desde', 'deshacer_compra'));
    end if;
    if r.estado = 'draft' or p_borrar then
      perform borrar_con_motivo('supplier_invoice', r.id, v_motivo);
    end if;
  end loop;

  -- 2 · Notas de entrega.
  for r in select id, status estado from goods_receipts where purchase_order_id = p_pedido loop
    if r.estado = 'confirmed' then
      perform anular_recepcion(r.id, v_motivo);
    end if;
    if r.estado = 'draft' or p_borrar then
      perform borrar_con_motivo('goods_receipt', r.id, v_motivo);
    end if;
  end loop;

  -- 3 · El pedido: primero se cancela; si además se borra, después.
  if v_o.status <> 'cancelled' then
    update purchase_orders set status = 'cancelled' where id = p_pedido;
    perform registrar_evento_compra('purchase_order', p_pedido, 'cancel', v_o.status, 'cancelled',
      jsonb_build_object('motivo', v_motivo, 'desde', 'deshacer_compra'));
  end if;
  if p_borrar then
    perform borrar_con_motivo('purchase_order', p_pedido, v_motivo);
  end if;

  return jsonb_build_object('simulado', false, 'bloqueo', null, 'pasos', v_pasos);
end
$$;

revoke all on function public.deshacer_compra(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.deshacer_compra(uuid, text, boolean, boolean) to authenticated, service_role;

-- ── 5 · cadena_de_compra ───────────────────────────────────────────────────
-- La compra a la que pertenece un documento: el pedido, sus notas de entrega
-- y sus facturas, más lo que falta recibir y facturar. Desde una nota de
-- entrega o una factura sube al pedido; si no hay pedido, muestra lo suyo.
create or replace function public.cadena_de_compra(p_tipo text, p_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_company  uuid;
  v_pedido   uuid;
  v_recep    uuid[];
  v_facturas uuid[];
begin
  if p_tipo not in ('pedido', 'recepcion', 'factura') or p_id is null then
    raise exception 'Tipo de documento desconocido: %', p_tipo using errcode = 'invalid_parameter_value';
  end if;

  if p_tipo = 'pedido' then
    select company_id, id into v_company, v_pedido from purchase_orders where id = p_id;
  elsif p_tipo = 'recepcion' then
    select company_id, purchase_order_id into v_company, v_pedido from goods_receipts where id = p_id;
    if v_pedido is null then v_recep := array[p_id]; end if;
  else
    select f.company_id into v_company from supplier_invoices f where f.id = p_id;
    select coalesce(pl.purchase_order_id, gr.purchase_order_id) into v_pedido
      from supplier_invoice_lines il
      left join purchase_order_lines pl on pl.id = il.purchase_order_line_id
      left join goods_receipt_lines rl on rl.id = il.goods_receipt_line_id
      left join goods_receipts gr on gr.id = rl.goods_receipt_id
     where il.supplier_invoice_id = p_id
       and coalesce(pl.purchase_order_id, gr.purchase_order_id) is not null
     order by il.line_no
     limit 1;
    if v_pedido is null then v_facturas := array[p_id]; end if;
  end if;

  -- RLS ya filtra; esto da un error claro en vez de un vacío.
  if v_company is null then
    raise exception 'No existe ese documento' using errcode = 'no_data_found';
  end if;

  if v_pedido is not null then
    select array_agg(id order by number) into v_recep from goods_receipts where purchase_order_id = v_pedido;
    select array_agg(distinct f.id) into v_facturas
      from supplier_invoices f
      join supplier_invoice_lines il on il.supplier_invoice_id = f.id
      left join purchase_order_lines pl on pl.id = il.purchase_order_line_id
      left join goods_receipt_lines rl on rl.id = il.goods_receipt_line_id
      left join goods_receipts gr on gr.id = rl.goods_receipt_id
     where pl.purchase_order_id = v_pedido or gr.purchase_order_id = v_pedido;
  elsif p_tipo = 'recepcion' then
    select array_agg(distinct il.supplier_invoice_id) into v_facturas
      from supplier_invoice_lines il join goods_receipt_lines rl on rl.id = il.goods_receipt_line_id
     where rl.goods_receipt_id = p_id;
  end if;

  return jsonb_build_object(
    'pedido', (
      select jsonb_build_object('id', o.id, 'numero', o.number, 'estado', o.status,
                                'recepcion', o.receipt_status, 'proveedorId', o.supplier_id)
        from purchase_orders o where o.id = v_pedido),
    'recepciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'numero', r.number, 'estado', r.status) order by r.number)
        from goods_receipts r where r.id = any (coalesce(v_recep, '{}'))), '[]'::jsonb),
    'facturas', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'numero', f.number, 'estado', f.status) order by f.number)
        from supplier_invoices f where f.id = any (coalesce(v_facturas, '{}'))), '[]'::jsonb),
    -- Lo recibido (en notas confirmadas) que todavía no está en ninguna factura viva.
    'porFacturar', coalesce((
      select sum(greatest(rl.quantity - coalesce((
               select sum(il.quantity) from supplier_invoice_lines il
                 join supplier_invoices i on i.id = il.supplier_invoice_id
                where il.goods_receipt_line_id = rl.id and i.status in ('draft', 'registered')), 0), 0))
        from goods_receipt_lines rl
        join goods_receipts r on r.id = rl.goods_receipt_id
       where r.id = any (coalesce(v_recep, '{}')) and r.status = 'confirmed'), 0)
  );
end
$$;

revoke all on function public.cadena_de_compra(text, uuid) from public, anon;
grant execute on function public.cadena_de_compra(text, uuid) to authenticated, service_role;
