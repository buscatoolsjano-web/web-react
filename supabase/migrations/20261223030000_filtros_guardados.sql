-- Filtros guardados de los listados.
--
-- Los filtros ya viven en la URL; acá se guarda esa consulta con un nombre,
-- por persona y por empresa. Son privados: nadie ve los de otra persona, ni un
-- admin. Se crean y se borran; no se editan.
create table public.saved_filters (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  listado text not null check (listado ~ '^[a-z-]{1,40}$'),
  nombre text not null check (nombre = btrim(nombre) and char_length(nombre) between 1 and 40),
  consulta text not null check (char_length(consulta) between 1 and 1000),
  created_at timestamptz not null default now()
);

create unique index uq_saved_filters_nombre
  on public.saved_filters (user_id, company_id, listado, lower(nombre));
create index ix_saved_filters_company on public.saved_filters (company_id);

alter table public.saved_filters enable row level security;

revoke all on public.saved_filters from public, anon, authenticated;
grant select, insert, delete on public.saved_filters to authenticated;

create policy saved_filters_select on public.saved_filters for select to authenticated
  using (user_id = (select auth.uid()) and company_id = any ((select app.current_internal_company_ids())::uuid[]));
create policy saved_filters_insert on public.saved_filters for insert to authenticated
  with check (user_id = (select auth.uid()) and company_id = any ((select app.current_internal_company_ids())::uuid[]));
create policy saved_filters_delete on public.saved_filters for delete to authenticated
  using (user_id = (select auth.uid()) and company_id = any ((select app.current_internal_company_ids())::uuid[]));
