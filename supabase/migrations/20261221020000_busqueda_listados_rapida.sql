-- `busqueda` sin evaluar RLS fila por fila.
--
-- La primera versión (20261221010000) andaba, pero medida como
-- `authenticated` tardaba 225 ms con una palabra y 530 con dos: por cada
-- documento, leer su cliente volvía a evaluar las políticas de `customers`
-- (cuatro funciones de `app.*` por fila). El mismo texto escrito en la
-- consulta tardaba 40 ms.
--
-- Ahora la función corre como su dueño (security definer) y hace ella el
-- control, con UNA lectura de la membresía: 55 ms con dos palabras, 42 con
-- una (1.513 cotizaciones de Buscatools).
--
-- EL CONTROL NO ES OPCIONAL. La función recibe una fila y PostgREST la
-- expone también como RPC: alguien podría mandarle una fila inventada con el
-- `customer_id` de otra empresa. Por eso el cliente sólo aparece si quien
-- pregunta lo podría ver por `customers_select`:
--   · admin o employee de esa empresa: cualquier cliente de la empresa;
--   · salesperson: sólo los suyos;
--   · customer o distributor: sólo el propio.
-- La OC de `customer_purchase_orders` y el pedido de origen de la nota de
-- entrega, sólo para el personal interno (admin, employee, salesperson).
-- Número y título son de la fila que se pasó: no se lee nada más.

create or replace function public.busqueda(q public.sales_quotes)
returns text
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    q.number, q.original_number, q.title,
    (select concat_ws(' ', c.legal_name, c.trade_name, c.legacy_ref, c.tax_id)
       from public.customers c
       join public.company_memberships m
         on m.company_id = c.company_id and m.user_id = auth.uid() and m.status = 'active'
      where c.id = q.customer_id and c.company_id = q.company_id
        and (m.role in ('admin', 'employee')
             or (m.role = 'salesperson' and c.salesperson_id = m.user_id)
             or (m.role in ('customer', 'distributor') and c.id = m.customer_id and c.deleted_at is null))
      limit 1),
    (select string_agg(p.po_number, ' ')
       from public.customer_purchase_orders p
      where p.quote_id = q.id and p.company_id = q.company_id
        and exists (select 1 from public.company_memberships m
                     where m.company_id = q.company_id and m.user_id = auth.uid()
                       and m.status = 'active' and m.role in ('admin', 'employee', 'salesperson')))
  )));
$$;

create or replace function public.busqueda(o public.sales_orders)
returns text
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    o.number, o.original_number, o.title,
    (select concat_ws(' ', c.legal_name, c.trade_name, c.legacy_ref, c.tax_id)
       from public.customers c
       join public.company_memberships m
         on m.company_id = c.company_id and m.user_id = auth.uid() and m.status = 'active'
      where c.id = o.customer_id and c.company_id = o.company_id
        and (m.role in ('admin', 'employee')
             or (m.role = 'salesperson' and c.salesperson_id = m.user_id)
             or (m.role in ('customer', 'distributor') and c.id = m.customer_id and c.deleted_at is null))
      limit 1),
    (select p.po_number
       from public.customer_purchase_orders p
      where p.id = o.po_id and p.company_id = o.company_id
        and exists (select 1 from public.company_memberships m
                     where m.company_id = o.company_id and m.user_id = auth.uid()
                       and m.status = 'active' and m.role in ('admin', 'employee', 'salesperson')))
  )));
$$;

create or replace function public.busqueda(d public.deliveries)
returns text
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    d.number, d.original_number, d.title,
    (select concat_ws(' ', c.legal_name, c.trade_name, c.legacy_ref, c.tax_id)
       from public.customers c
       join public.company_memberships m
         on m.company_id = c.company_id and m.user_id = auth.uid() and m.status = 'active'
      where c.id = d.customer_id and c.company_id = d.company_id
        and (m.role in ('admin', 'employee')
             or (m.role = 'salesperson' and c.salesperson_id = m.user_id)
             or (m.role in ('customer', 'distributor') and c.id = m.customer_id and c.deleted_at is null))
      limit 1),
    (select concat_ws(' ', o.number, o.original_number, o.title)
       from public.sales_orders o
      where o.id = d.order_id and o.company_id = d.company_id
        and exists (select 1 from public.company_memberships m
                     where m.company_id = d.company_id and m.user_id = auth.uid()
                       and m.status = 'active' and m.role in ('admin', 'employee', 'salesperson')))
  )));
$$;

-- `create or replace` conserva los permisos; se repiten por si alguien corre
-- esta migración sola.
revoke execute on function public.busqueda(public.sales_quotes) from public, anon;
revoke execute on function public.busqueda(public.sales_orders) from public, anon;
revoke execute on function public.busqueda(public.deliveries) from public, anon;
grant execute on function public.busqueda(public.sales_quotes) to authenticated;
grant execute on function public.busqueda(public.sales_orders) to authenticated;
grant execute on function public.busqueda(public.deliveries) to authenticated;
