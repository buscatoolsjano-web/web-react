-- Buscar en los listados de Ventas por cliente, título y OC (auditoría STEL, punto 5).
--
-- Hasta acá el buscador de cotizaciones, pedidos y notas de entrega miraba
-- sólo el número. En STEL se busca por cualquier cosa: el cliente, el título
-- («BALANCEADOR DE CARGA») o la OC, que casi siempre viaja en el título
-- («OC 9501400440 …»: 143 cotizaciones y 191 pedidos).
--
-- `busqueda` es una COLUMNA CALCULADA, igual que `abierta`: PostgREST la deja
-- filtrar como cualquier otra (`busqueda=ilike.*mabe*`), y la búsqueda sigue
-- siendo una sola consulta. Devuelve el texto en minúsculas y sin tildes; la
-- pantalla manda lo tipeado normalizado igual.
--
-- Sin índice a propósito: medido como `authenticated`, recorrer las 1.513
-- cotizaciones de Buscatools buscando en todo esto tarda 30-45 ms tibio.
--
-- Sólo lectura: no cambia ningún dato ni ninguna política. RLS sigue
-- decidiendo qué filas se ven; esto sólo dice en qué texto se busca.

create or replace function public.busqueda(q public.sales_quotes)
returns text
language sql
stable
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    q.number, q.original_number, q.title,
    (select concat_ws(' ', c.legal_name, c.trade_name, c.legacy_ref, c.tax_id)
       from public.customers c where c.id = q.customer_id),
    (select string_agg(p.po_number, ' ')
       from public.customer_purchase_orders p
      where p.quote_id = q.id and p.company_id = q.company_id)
  )));
$$;

create or replace function public.busqueda(o public.sales_orders)
returns text
language sql
stable
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    o.number, o.original_number, o.title,
    (select concat_ws(' ', c.legal_name, c.trade_name, c.legacy_ref, c.tax_id)
       from public.customers c where c.id = o.customer_id),
    (select p.po_number
       from public.customer_purchase_orders p
      where p.id = o.po_id and p.company_id = o.company_id)
  )));
$$;

-- La nota de entrega casi nunca tiene título propio: la OC está en el pedido.
-- Por eso también busca en el número y el título del pedido de origen.
create or replace function public.busqueda(d public.deliveries)
returns text
language sql
stable
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select lower(unaccent(concat_ws(' ',
    d.number, d.original_number, d.title,
    (select concat_ws(' ', c.legal_name, c.trade_name, c.legacy_ref, c.tax_id)
       from public.customers c where c.id = d.customer_id),
    (select concat_ws(' ', o.number, o.original_number, o.title)
       from public.sales_orders o where o.id = d.order_id and o.company_id = d.company_id)
  )));
$$;

revoke execute on function public.busqueda(public.sales_quotes) from public, anon;
revoke execute on function public.busqueda(public.sales_orders) from public, anon;
revoke execute on function public.busqueda(public.deliveries) from public, anon;
grant execute on function public.busqueda(public.sales_quotes) to authenticated;
grant execute on function public.busqueda(public.sales_orders) to authenticated;
grant execute on function public.busqueda(public.deliveries) to authenticated;
