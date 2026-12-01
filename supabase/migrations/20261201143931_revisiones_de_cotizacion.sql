-- Revisiones de cotización (2026-12-01).
--
-- «Hago una cotización, el cliente me pide cambiar cosas y la actualizo; quiero
-- tener la versión anterior para ver qué había pedido antes.»
--
-- Con un botón («Nueva revisión»), no automático: la versión actual se congela
-- tal cual (cabecera y líneas) como Rev. A, B, C… y la cotización sigue —con el
-- mismo número— como la revisión siguiente, que se edita normalmente. Los
-- arreglos chicos no generan revisiones.
--
--   · sales_quotes.revision: 0 = A (la original), 1 = B…
--   · sales_quote_revisions: cada versión anterior, de sólo lectura.
--   · nueva_revision_cotizacion(quote, esperado): congela y avanza, con el mismo
--     control de concurrencia que guardar_cotizacion. No se puede si la
--     cotización ya tiene pedido: lo que se vendió no se reescribe.

alter table public.sales_quotes add column if not exists revision integer not null default 0 check (revision >= 0);

comment on column public.sales_quotes.revision is
  'Revisión vigente: 0 = A (original), 1 = B… Las anteriores están en sales_quote_revisions.';

create table if not exists public.sales_quote_revisions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  quote_id uuid not null references public.sales_quotes(id) on delete cascade,
  revision integer not null,
  -- La cotización y sus líneas tal como estaban (to_jsonb de las filas).
  cabecera jsonb not null,
  lineas jsonb not null,
  subtotal numeric,
  tax_amount numeric,
  total numeric,
  currency_code text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (quote_id, revision)
);

create index if not exists sales_quote_revisions_quote_idx on public.sales_quote_revisions (quote_id, revision);

alter table public.sales_quote_revisions enable row level security;

drop policy if exists sales_quote_revisions_select on public.sales_quote_revisions;
create policy sales_quote_revisions_select on public.sales_quote_revisions
  for select to authenticated
  using (company_id in (select unnest(app.current_internal_company_ids())));

grant select on public.sales_quote_revisions to authenticated;

create or replace function public.nueva_revision_cotizacion(p_quote uuid, p_esperado timestamptz)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_q sales_quotes;
begin
  if auth.uid() is null then raise exception 'SESION_INVALIDA'; end if;

  select * into v_q from sales_quotes where id = p_quote for update;
  if not found then raise exception 'COTIZACION_INEXISTENTE'; end if;
  if not (v_q.company_id = any (app.current_writer_company_ids())) then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;
  if p_esperado is not null and v_q.updated_at is distinct from p_esperado then
    raise exception 'CONFLICTO_DE_EDICION';
  end if;
  if exists (select 1 from sales_orders o where o.quote_id = p_quote) then
    raise exception 'YA_TIENE_PEDIDO';
  end if;

  insert into sales_quote_revisions (company_id, quote_id, revision, cabecera, lineas, subtotal, tax_amount, total, currency_code)
  values (
    v_q.company_id, v_q.id, v_q.revision,
    to_jsonb(v_q),
    coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no, l.id) from sales_quote_lines l where l.quote_id = p_quote), '[]'::jsonb),
    v_q.subtotal, v_q.tax_amount, v_q.total, v_q.currency_code
  );

  update sales_quotes set revision = revision + 1, updated_at = now(), updated_by = auth.uid()
   where id = p_quote
  returning * into v_q;

  return jsonb_build_object('revision', v_q.revision, 'updated_at', v_q.updated_at);
end
$$;

revoke all on function public.nueva_revision_cotizacion(uuid, timestamptz) from public, anon;
grant execute on function public.nueva_revision_cotizacion(uuid, timestamptz) to authenticated;
