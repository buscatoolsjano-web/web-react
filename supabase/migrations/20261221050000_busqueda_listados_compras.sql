-- Listados de Compras: buscar por número, proveedor, documento y notas (2026-12-21).
--
-- Lo mismo que Ventas (20261221010000/020000): el buscador de pedidos de
-- compra, notas de entrega de proveedor y facturas de proveedor miraba sólo
-- el número. Ahora busca en la columna calculada `busqueda`, que junta en
-- minúsculas y sin tildes:
--   · pedido de compra: número, notas y proveedor (razón social, nombre
--     comercial, código, CUIT);
--   · nota de entrega del proveedor: número, documento del proveedor, notas,
--     proveedor y el pedido de compra de origen;
--   · factura de proveedor: número interno, número del proveedor, notas y
--     proveedor.
--
-- Corre como dueño (security definer) para no evaluar la RLS del proveedor
-- fila por fila, y por eso hace su propio control: el proveedor y el pedido
-- sólo aparecen si quien pregunta puede escribir en Compras de esa empresa
-- —la misma regla que las políticas `*_all` de las cuatro tablas—. Sin
-- permiso, la función devuelve sólo lo de la fila que se le pasó.

create or replace function public.busqueda(p public.purchase_orders)
returns text
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    p.number, p.notes,
    (select concat_ws(' ', s.legal_name, s.trade_name, s.legacy_ref, s.tax_id)
       from public.suppliers s
      where s.id = p.supplier_id and s.company_id = p.company_id
        and p.company_id = any (app.current_writer_company_ids()))
  )));
$$;

create or replace function public.busqueda(r public.goods_receipts)
returns text
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    r.number, r.supplier_document, r.notes,
    (select concat_ws(' ', s.legal_name, s.trade_name, s.legacy_ref, s.tax_id,
                      (select o.number from public.purchase_orders o
                        where o.id = r.purchase_order_id and o.company_id = r.company_id))
       from public.suppliers s
      where s.id = r.supplier_id and s.company_id = r.company_id
        and r.company_id = any (app.current_writer_company_ids()))
  )));
$$;

create or replace function public.busqueda(f public.supplier_invoices)
returns text
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    f.number, f.supplier_number, f.notes,
    (select concat_ws(' ', s.legal_name, s.trade_name, s.legacy_ref, s.tax_id)
       from public.suppliers s
      where s.id = f.supplier_id and s.company_id = f.company_id
        and f.company_id = any (app.current_writer_company_ids()))
  )));
$$;

revoke execute on function public.busqueda(public.purchase_orders) from public, anon;
revoke execute on function public.busqueda(public.goods_receipts) from public, anon;
revoke execute on function public.busqueda(public.supplier_invoices) from public, anon;
grant execute on function public.busqueda(public.purchase_orders) to authenticated;
grant execute on function public.busqueda(public.goods_receipts) to authenticated;
grant execute on function public.busqueda(public.supplier_invoices) to authenticated;
