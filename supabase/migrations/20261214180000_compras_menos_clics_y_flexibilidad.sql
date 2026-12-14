-- Compras · etapas 3 y 4 del rediseño (2026-12-14)
--
-- Etapa 3 — menos clics:
--   1. `recibir_todo`: arma la nota de entrega con todo lo pendiente del
--      pedido y la confirma (el stock entra). Si el pedido está en borrador,
--      lo confirma primero. Con `p_facturar`, además deja la factura armada
--      en borrador: es la compra directa ("ya llegó todo").
--   2. `facturar_pedido`: arma la factura en borrador con todo lo recibido y
--      todavía sin facturar del pedido, con los precios del pedido.
--
-- Etapa 4 — flexibilidad:
--   3. Un pedido con mercadería recibida ya no congela todas sus líneas: se
--      pueden agregar líneas, y cambiar o sacar las que todavía no llegaron.
--      Lo que ya llegó no se borra, no cambia de producto y no baja de lo
--      recibido. El estado de recepción se recalcula solo.
--   4. Volver a borrador: un pedido confirmado sin notas de entrega ni
--      facturas vivas, y una factura registrada.

-- ── 3 · Líneas del pedido: sólo se congela lo que ya llegó ─────────────────
create or replace function app.proteger_lineas_pedido_compra()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order    uuid;
  v_estado   text;
  v_numero   text;
  v_recibido numeric;
  v_doc      text;
begin
  v_order := coalesce(new.purchase_order_id, old.purchase_order_id);

  select status, number into v_estado, v_numero
    from purchase_orders where id = v_order;

  -- Si el pedido ya no existe, esto es el CASCADE de su borrado.
  if v_estado is null then
    return coalesce(new, old);
  end if;

  if v_estado = 'cancelled' then
    raise exception 'El pedido % está cancelado: sus líneas no se editan', v_numero
      using errcode = 'restrict_violation';
  end if;

  -- Una línea nueva siempre se puede agregar.
  if tg_op = 'INSERT' then
    return new;
  end if;

  select coalesce(sum(rl.quantity), 0) into v_recibido
    from goods_receipt_lines rl
    join goods_receipts r on r.id = rl.goods_receipt_id
   where rl.purchase_order_line_id = old.id and r.status = 'confirmed';

  if tg_op = 'DELETE' then
    if v_recibido > 0 then
      raise exception 'La línea % del pedido % ya tiene mercadería recibida: no se saca', old.line_no, v_numero
        using errcode = 'restrict_violation';
    end if;
    -- Nombrar el documento que la usa, en vez del error de la FK.
    select r.number into v_doc
      from goods_receipt_lines rl join goods_receipts r on r.id = rl.goods_receipt_id
     where rl.purchase_order_line_id = old.id limit 1;
    if v_doc is null then
      select i.number into v_doc
        from supplier_invoice_lines il join supplier_invoices i on i.id = il.supplier_invoice_id
       where il.purchase_order_line_id = old.id limit 1;
    end if;
    if v_doc is not null then
      raise exception 'La línea % del pedido % está en %: borrá primero ese documento', old.line_no, v_numero, v_doc
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  -- UPDATE de una línea que ya llegó (aunque sea en parte).
  if v_recibido > 0 then
    if new.product_id is distinct from old.product_id or new.line_type is distinct from old.line_type then
      raise exception 'La línea % ya tiene mercadería recibida: no se cambia el producto', old.line_no
        using errcode = 'restrict_violation';
    end if;
    if new.quantity < v_recibido then
      raise exception 'La línea %: ya se recibieron %, la cantidad no puede quedar por debajo', old.line_no, v_recibido
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end
$$;

-- Con mercadería recibida, cambiar las líneas cambia lo que falta recibir.
create or replace function app.rederivar_recepcion_pedido()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_order uuid;
begin
  v_order := coalesce(new.purchase_order_id, old.purchase_order_id);
  if exists (select 1 from goods_receipts
              where purchase_order_id = v_order and status = 'confirmed')
     and exists (select 1 from purchase_orders where id = v_order and status = 'confirmed') then
    perform app.derivar_receipt_status(v_order);
  end if;
  return null;
end
$$;

drop trigger if exists trg_pol_rederivar on public.purchase_order_lines;
create trigger trg_pol_rederivar
  after insert or update or delete on public.purchase_order_lines
  for each row execute function app.rederivar_recepcion_pedido();

-- ── 4 · Pedido: confirmado → borrador ──────────────────────────────────────
create or replace function app.proteger_estado_pedido_compra()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_recibidas int; v_docs text;
begin
  -- El número y la serie no se tocan, en ningún estado.
  if new.number is distinct from old.number
     or new.series_code is distinct from old.series_code then
    raise exception 'El número del pedido no se cambia: lo asigna la numeración'
      using errcode = 'restrict_violation';
  end if;

  -- Un pedido cancelado está congelado.
  if old.status = 'cancelled' then
    raise exception 'El pedido % está cancelado: no se modifica', old.number
      using errcode = 'restrict_violation';
  end if;

  -- Transiciones válidas: draft → confirmed | cancelled, confirmed → cancelled,
  -- y confirmed → draft (2026-12-14) si todavía no salió nada de él.
  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft'     and new.status in ('confirmed', 'cancelled')) or
      (old.status = 'confirmed' and new.status in ('cancelled', 'draft'))
    ) then
      raise exception 'Transición no permitida: % → %', old.status, new.status
        using errcode = 'restrict_violation';
    end if;

    if old.status = 'confirmed' and new.status = 'draft' then
      select string_agg(x.numero, ', ') into v_docs from (
        select r.number numero from goods_receipts r
         where r.purchase_order_id = old.id and r.status <> 'cancelled'
        union
        select i.number from supplier_invoices i
          join supplier_invoice_lines il on il.supplier_invoice_id = i.id
          join purchase_order_lines l on l.id = il.purchase_order_line_id
         where l.purchase_order_id = old.id and i.status <> 'cancelled'
      ) x;
      if v_docs is not null then
        raise exception 'El pedido % ya tiene %: anulá o descartá eso primero para volverlo a borrador', old.number, v_docs
          using errcode = 'restrict_violation';
      end if;
      return new;
    end if;
  end if;

  if old.status = 'confirmed' and new.status = 'confirmed' then
    if new.supplier_id  is distinct from old.supplier_id
       or new.currency_code is distinct from old.currency_code
       or new.exchange_rate is distinct from old.exchange_rate
       or new.order_date    is distinct from old.order_date then
      raise exception
        'El pedido % está confirmado: no se cambian proveedor, moneda ni fecha (volvelo a borrador)', old.number
        using errcode = 'restrict_violation';
    end if;
  end if;

  -- Cancelar con mercadería recibida: nunca. Ya hubo impacto operativo.
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    select count(*) into v_recibidas
      from goods_receipt_lines rl
      join goods_receipts r on r.id = rl.goods_receipt_id
      join purchase_order_lines l on l.id = rl.purchase_order_line_id
     where l.purchase_order_id = new.id and r.status = 'confirmed';

    if v_recibidas > 0 then
      raise exception 'No se puede cancelar: el pedido ya tiene mercadería recibida'
        using errcode = 'restrict_violation';
    end if;
  end if;

  return new;
end
$$;

-- ── 4 · Factura: registrada → borrador ─────────────────────────────────────
-- Registrar no mueve nada (el stock entró con la recepción), así que volver
-- atrás tampoco: la factura deja de contar como facturada y se puede editar.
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
    if old.status = 'registered' and not v_mantenimiento then
      raise exception 'La factura % está registrada: anulala o volvela a borrador primero', old.number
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
      (old.status = 'registered' and new.status in ('cancelled', 'draft'))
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

  if old.status = 'registered'
     and (to_jsonb(new) - c_editables) is distinct from (to_jsonb(old) - c_editables) then
    raise exception 'La factura % está registrada: sólo se cambian el número del proveedor, el vencimiento, la condición de pago y las notas (o volvela a borrador)', old.number
      using errcode = 'restrict_violation';
  end if;

  return new;
end
$$;

-- ── 2 · facturar_pedido ────────────────────────────────────────────────────
create or replace function public.facturar_pedido(p_pedido uuid, p_numero_proveedor text default null)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_o      purchase_orders;
  v_rol    text;
  v_id     uuid;
  v_numero text;
  v_lineas int;
begin
  select * into v_o from purchase_orders where id = p_pedido;
  if not found then
    raise exception 'El pedido no existe' using errcode = 'no_data_found';
  end if;
  v_rol := app."current_role"(v_o.company_id);
  if v_rol is null or v_rol not in ('admin', 'employee') then
    raise exception 'Sin permiso para facturar compras en esta empresa' using errcode = 'insufficient_privilege';
  end if;

  -- Si ya hay un borrador de este pedido, se usa ése: dos borradores de lo
  -- mismo terminan en sobre-facturación al registrar el segundo.
  select i.id, i.number into v_id, v_numero
    from supplier_invoices i
    join supplier_invoice_lines il on il.supplier_invoice_id = i.id
    join purchase_order_lines l on l.id = il.purchase_order_line_id
   where l.purchase_order_id = p_pedido and i.status = 'draft'
   order by i.number limit 1;
  if v_id is not null then
    return jsonb_build_object('factura_id', v_id, 'numero', v_numero, 'ya_habia', true);
  end if;

  v_numero := next_document_number(v_o.company_id, 'supplier_invoice');
  insert into supplier_invoices (company_id, number, series_code, status, supplier_id,
                                 supplier_number, currency_code, exchange_rate,
                                 invoice_date, payment_terms)
  values (v_o.company_id, v_numero, 'FP', 'draft', v_o.supplier_id,
          nullif(btrim(coalesce(p_numero_proveedor, '')), ''), v_o.currency_code, v_o.exchange_rate,
          current_date, v_o.payment_terms)
  returning id into v_id;

  -- Lo recibido (notas confirmadas) que no está en ninguna factura viva, con
  -- el precio, el descuento y el impuesto del pedido.
  insert into supplier_invoice_lines (company_id, supplier_invoice_id, line_no, line_type,
    goods_receipt_line_id, purchase_order_line_id, product_id, sku_snapshot,
    description_snapshot, detail_snapshot, quantity, unit_price, discount_pct,
    tax_treatment, tax_rate_snapshot)
  select v_o.company_id, v_id, (row_number() over (order by x.line_no, x.recepcion))::int, 'product',
         x.rl_id, x.pl_id, x.product_id, x.sku, x.nombre, x.detalle, x.cantidad,
         x.precio, x.descuento, x.tratamiento, x.tasa
    from (
      select rl.id rl_id, l.id pl_id, rl.product_id, l.line_no, r.number recepcion,
             coalesce(l.sku_snapshot, rl.sku_snapshot) sku,
             coalesce(l.name_snapshot, rl.name_snapshot) nombre,
             l.description_snapshot detalle,
             rl.quantity - coalesce((
               select sum(il.quantity) from supplier_invoice_lines il
                 join supplier_invoices i on i.id = il.supplier_invoice_id
                where il.goods_receipt_line_id = rl.id and i.status in ('draft', 'registered')), 0) cantidad,
             coalesce(l.unit_price, 0) precio, coalesce(l.discount_pct, 0) descuento,
             coalesce(l.tax_treatment, 'vat_21') tratamiento,
             case when l.tax_treatment = 'other' then l.tax_rate_snapshot end tasa
        from goods_receipt_lines rl
        join goods_receipts r on r.id = rl.goods_receipt_id
        join purchase_order_lines l on l.id = rl.purchase_order_line_id
       where r.purchase_order_id = p_pedido and r.status = 'confirmed'
    ) x
   where x.cantidad > 0;
  get diagnostics v_lineas = row_count;

  -- Sin líneas no hay factura: el error deshace también la cabecera.
  if v_lineas = 0 then
    raise exception 'Del pedido % no hay nada recibido sin facturar', v_o.number
      using errcode = 'restrict_violation';
  end if;

  return jsonb_build_object('factura_id', v_id, 'numero', v_numero, 'ya_habia', false, 'lineas', v_lineas);
end
$$;

revoke all on function public.facturar_pedido(uuid, text) from public, anon;
grant execute on function public.facturar_pedido(uuid, text) to authenticated, service_role;

-- ── 1 · recibir_todo ───────────────────────────────────────────────────────
create or replace function public.recibir_todo(
  p_pedido    uuid,
  p_deposito  uuid default null,
  p_fecha     date default null,
  p_documento text default null,
  p_facturar  boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_o        purchase_orders;
  v_rol      text;
  v_deposito uuid;
  v_borrador text;
  v_id       uuid;
  v_numero   text;
  v_conf     jsonb;
  v_fact     jsonb;
begin
  select * into v_o from purchase_orders where id = p_pedido for update;
  if not found then
    raise exception 'El pedido no existe' using errcode = 'no_data_found';
  end if;
  v_rol := app."current_role"(v_o.company_id);
  if v_rol is null or v_rol not in ('admin', 'employee') then
    raise exception 'Sin permiso para recibir compras en esta empresa' using errcode = 'insufficient_privilege';
  end if;
  if v_o.status = 'cancelled' then
    raise exception 'El pedido % está cancelado', v_o.number using errcode = 'restrict_violation';
  end if;

  select number into v_borrador from goods_receipts
   where purchase_order_id = p_pedido and status = 'draft' order by number limit 1;
  if v_borrador is not null then
    raise exception 'Ya hay una nota de entrega en borrador (%): confirmala o descartala primero', v_borrador
      using errcode = 'restrict_violation';
  end if;

  if not exists (
    select 1 from purchase_order_lines l
     where l.purchase_order_id = p_pedido and l.line_type <> 'chapter' and l.quantity > coalesce((
       select sum(rl.quantity) from goods_receipt_lines rl
         join goods_receipts r on r.id = rl.goods_receipt_id
        where rl.purchase_order_line_id = l.id and r.status = 'confirmed'), 0)
  ) then
    raise exception 'Del pedido % no queda nada por recibir', v_o.number using errcode = 'restrict_violation';
  end if;

  if p_deposito is not null then
    select id into v_deposito from warehouses
     where id = p_deposito and company_id = v_o.company_id and is_active;
  else
    select id into v_deposito from warehouses
     where company_id = v_o.company_id and is_active
     order by is_default desc, name limit 1;
  end if;
  if v_deposito is null then
    raise exception 'No hay un depósito activo para recibir la mercadería' using errcode = 'no_data_found';
  end if;

  -- Un pedido en borrador se confirma: si llegó, se pidió.
  if v_o.status = 'draft' then
    update purchase_orders set status = 'confirmed' where id = p_pedido;
  end if;

  v_numero := next_document_number(v_o.company_id, 'goods_receipt');
  insert into goods_receipts (company_id, supplier_id, purchase_order_id, warehouse_id,
                              number, status, receipt_date, supplier_document)
  values (v_o.company_id, v_o.supplier_id, p_pedido, v_deposito, v_numero, 'draft',
          coalesce(p_fecha, current_date), nullif(btrim(coalesce(p_documento, '')), ''))
  returning id into v_id;

  insert into goods_receipt_lines (company_id, goods_receipt_id, purchase_order_line_id,
                                   product_id, sku_snapshot, name_snapshot, quantity)
  select v_o.company_id, v_id, x.id, x.product_id, x.sku_snapshot, x.name_snapshot, x.pendiente
    from (
      select l.id, l.product_id, l.sku_snapshot, l.name_snapshot, l.line_no,
             l.quantity - coalesce((
               select sum(rl.quantity) from goods_receipt_lines rl
                 join goods_receipts r on r.id = rl.goods_receipt_id
                where rl.purchase_order_line_id = l.id and r.status = 'confirmed'), 0) pendiente
        from purchase_order_lines l
       where l.purchase_order_id = p_pedido and l.line_type <> 'chapter'
    ) x
   where x.pendiente > 0
   order by x.line_no;

  v_conf := confirmar_recepcion(v_id);

  if p_facturar then
    v_fact := facturar_pedido(p_pedido, null);
  end if;

  return jsonb_build_object('recepcion_id', v_id, 'numero', v_numero,
                            'movimientos', v_conf->'movimientos',
                            'factura', v_fact);
end
$$;

revoke all on function public.recibir_todo(uuid, uuid, date, text, boolean) from public, anon;
grant execute on function public.recibir_todo(uuid, uuid, date, text, boolean) to authenticated, service_role;
