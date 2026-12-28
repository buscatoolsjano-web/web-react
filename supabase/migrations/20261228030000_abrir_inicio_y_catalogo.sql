-- Abrir el catálogo y el Inicio sin recalcular todo (2026-12-28).
--
-- CATÁLOGO. Abrirlo sin filtros recorre los 22.000 productos dos veces —el
-- ranking y los conteos— para dar siempre la misma respuesta: 0,3 s con la
-- base descansada y hasta 7 s con la base cargada. Se guarda esa respuesta
-- (los primeros 100, el total y los conteos) y se vuelve a calcular sólo si
-- cambió algo. Precios, stock y datos de cada producto NO se guardan: se
-- siguen leyendo en el momento, con los permisos de quien mira.
--
-- CÓMO SE SABE SI CAMBIÓ ALGO. Postgres ya cuenta las altas, cambios y bajas
-- de cada tabla. La suma de las cinco que intervienen es la «huella»: si es
-- la misma, la respuesta también. Sin triggers, o sea sin frenar a quien
-- escribe. Los contadores se actualizan hasta 10 s después del cambio; por eso
-- la pantalla, cuando el cambio lo hizo uno mismo, no usa este atajo.
--
-- INICIO. La actividad del mes y los documentos que requieren atención
-- viajan juntos, por la misma conexión. Son las MISMAS consultas con los
-- mismos permisos: `inicio_operativo` corre como quien la llama.

create table if not exists app.catalogo_portada_cache (
  company_id uuid primary key references public.companies(id) on delete cascade,
  huella     numeric     not null,
  ids        uuid[]      not null,
  total      bigint      not null,
  facetas    jsonb       not null,
  calculado  timestamptz not null default now()
);
alter table app.catalogo_portada_cache enable row level security;
revoke all on app.catalogo_portada_cache from public, anon, authenticated;

create or replace function app.catalogo_huella()
returns numeric
language sql
volatile
set search_path to 'pg_catalog', 'pg_temp'
as $$
  select coalesce(sum(pg_stat_get_tuples_inserted(t.oid)
                    + pg_stat_get_tuples_updated(t.oid)
                    + pg_stat_get_tuples_deleted(t.oid)), 0)
    from unnest(array['public.products'::regclass, 'public.stock_balances'::regclass,
                      'public.product_images'::regclass, 'public.brands'::regclass,
                      'public.product_categories'::regclass]) as t(oid)
$$;

-- Devuelve la portada guardada, o la calcula si cambió algo o pasaron seis horas.
create or replace function app.catalogo_portada_vigente(p_company uuid)
returns app.catalogo_portada_cache
language plpgsql
security definer
set search_path to 'public', 'app', 'extensions', 'pg_temp'
as $$
declare
  -- Se lee ANTES de calcular: si algo cambia en el medio, la próxima vez la
  -- huella ya no coincide y se recalcula.
  v_huella numeric := app.catalogo_huella();
  r app.catalogo_portada_cache;
begin
  select * into r from app.catalogo_portada_cache c
   where c.company_id = p_company and c.huella = v_huella
     and c.calculado > now() - interval '6 hours';
  if found then return r; end if;

  r.company_id := p_company;
  r.huella     := v_huella;
  r.calculado  := now();
  select coalesce(array_agg(s.id order by s.rank_position), '{}'), coalesce(max(s.total_count), 0)
    into r.ids, r.total
    from search_products(p_company, p_limit => 100, p_orden => 'destacado') s;
  r.facetas := catalog_facets(p_company, p_solo_catalogo => true, p_con_atributos => false);

  insert into app.catalogo_portada_cache values (r.*)
  on conflict (company_id) do update
     set huella = excluded.huella, ids = excluded.ids, total = excluded.total,
         facetas = excluded.facetas, calculado = excluded.calculado;
  return r;
end $$;

revoke all on function app.catalogo_huella() from public, anon, authenticated;
revoke all on function app.catalogo_portada_vigente(uuid) from public, anon, authenticated;

-- Sólo para quien ve todo el catálogo de esa empresa. Para el resto devuelve
-- null y la pantalla hace las consultas de siempre, con sus permisos.
create or replace function public.catalogo_portada(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'app', 'pg_temp'
as $$
declare r app.catalogo_portada_cache;
begin
  if p_company is null or not (p_company = any (app.current_internal_company_ids())) then
    return null;
  end if;
  r := app.catalogo_portada_vigente(p_company);
  return jsonb_build_object('ids', to_jsonb(r.ids), 'total', r.total, 'facetas', r.facetas);
end $$;

revoke all on function public.catalogo_portada(uuid) from public, anon;
grant execute on function public.catalogo_portada(uuid) to authenticated;

create or replace function public.inicio_operativo(p_company uuid)
returns jsonb
language sql
stable
security invoker
set search_path to 'public', 'pg_temp'
as $$
  select jsonb_build_object(
    'actividad', (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb)
                    from informe_actividad_comercial(p_company, null) a),
    'atencion',  (select coalesce(jsonb_agg(to_jsonb(d) order by d.fecha desc), '[]'::jsonb)
                    from (select v.document_id, v.doc_type, v.numero, v.fecha,
                                 v.active_reasons, v.unverifiable_reasons
                            from revision_de_documentos v
                           where v.company_id = p_company and v.requires_attention_now) d))
$$;

revoke all on function public.inicio_operativo(uuid) from public, anon;
grant execute on function public.inicio_operativo(uuid) to authenticated;

-- El trabajo de cada 15 minutos deja la portada lista, así no la espera nadie.
create or replace function app.calentar_catalogo_publico()
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare v_empresa uuid;
begin
  if not exists (select 1 from app.facetas_publicas_cache
                  where clave = '' and calculado > now() - interval '55 minutes') then
    perform app.refrescar_facetas_publicas();
    perform app.refrescar_categorias_publicas();
  end if;
  perform catalogo_publico_listar(null, null, null, 1, 24);
  -- Sólo las empresas cuyo catálogo alguien ya abrió.
  for v_empresa in select c.company_id from app.catalogo_portada_cache c loop
    perform app.catalogo_portada_vigente(v_empresa);
  end loop;
end $$;
