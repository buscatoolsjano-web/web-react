-- El buscador de productos, por los índices (2026-12-18).
--
-- Medido en la app: 1,2 a 1,5 s desde que se termina de escribir hasta ver los
-- resultados. Cada búsqueda recorría los ~22.000 productos DOS veces —una para
-- la lista (`search_products`) y otra para los filtros (`catalog_facets`)—
-- calculando la similitud difusa de cada nombre: ~240 ms de CPU cada una, en
-- paralelo, sobre una base chica que se satura con la concurrencia.
--
-- Los índices de trigramas ya existían pero no se podían usar: `<%` y `@@` no
-- son «leakproof», y bajo RLS Postgres no los empuja al índice.
--
-- Ahora el texto se resuelve UNA vez en `app.productos_por_texto`:
--
--  1. Primero lo que coincide de verdad: todas las palabras escritas están en
--     el producto, o coincide por la búsqueda de texto de siempre.
--  2. Sólo si no hay nada, la búsqueda difusa de antes.
--
-- Cambia qué se ve: «torquimetro» devolvía 1.817 productos, casi todos por
-- parecido lejano; ahora, los 50 que lo dicen.
--
-- SEGURIDAD: la función es SECURITY DEFINER para poder usar los índices, pero
-- sólo devuelve ids y sólo de una empresa de quien pregunta. Las dos RPC siguen
-- siendo INVOKER: leen `products` con RLS, así que lo que no se puede ver sigue
-- sin verse aunque su id esté en la lista.

-- La versión anterior, entera, para poder volver (execute de la columna def).
create table app.respaldo_funciones_busqueda_20261218 as
select p.proname::text as funcion, pg_get_functiondef(p.oid) as def, now() as respaldado_at
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('search_products', 'catalog_facets');
alter table app.respaldo_funciones_busqueda_20261218 enable row level security;
revoke all on app.respaldo_funciones_busqueda_20261218 from anon, authenticated;

create or replace function app.productos_por_texto(p_company uuid, p_query text)
returns uuid[]
language plpgsql stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
set plan_cache_mode to 'force_custom_plan'
as $f$
declare
  v_ids      uuid[];
  v_patrones text[];
begin
  if auth.uid() is not null and not (p_company = any (app.current_company_ids())) then
    return '{}';
  end if;

  select array_agg('%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    into v_patrones
    from regexp_split_to_table(lower(btrim(p_query)), '\s+') t
   where t <> '';

  if v_patrones is null then
    return '{}';
  end if;

  select array_agg(p.id) into v_ids
    from products p
   where p.company_id = p_company
     and p.deleted_at is null
     and (p.search_vector @@ websearch_to_tsquery('spanish', p_query)
          or p.texto_busqueda like all (v_patrones));

  if v_ids is null then
    perform set_config('pg_trgm.word_similarity_threshold', '0.4', true);
    select array_agg(p.id) into v_ids
      from products p
     where p.company_id = p_company
       and p.deleted_at is null
       and (p_query <% p.name or p_query <% p.sku);
  end if;

  return coalesce(v_ids, '{}');
end $f$;

revoke execute on function app.productos_por_texto(uuid, text) from public, anon;
grant execute on function app.productos_por_texto(uuid, text) to authenticated, service_role;

-- Las dos RPC se editan sobre su definición viva, con cada reemplazo verificado:
-- si algo no está exactamente como se espera, la migración falla entera. La firma
-- y los permisos no cambian.
do $mig$
declare
  v_def   text;
  v_viejo text;
  v_par   text[];
  -- función | texto viejo | texto nuevo
  v_cambios text[][] := array[
    ['search_products', E'  v_qn text;\nBEGIN', E'  v_qn text;\n  v_ids uuid[];\nBEGIN'],
    ['search_products',
     'IF v_busca THEN v_qn := lower(extensions.unaccent(btrim(p_query))); END IF;',
     E'IF v_busca THEN\n    v_qn := lower(extensions.unaccent(btrim(p_query)));\n    v_ids := app.productos_por_texto(p_company, p_query);\n  END IF;'],
    ['search_products',
     E'OR p.search_vector @@ websearch_to_tsquery(\'spanish\', p_query)\n           OR p_query <% p.name\n           OR p_query <% p.sku)',
     'OR p.id = ANY(v_ids))'],
    -- Orden «destacado» (el de entrada): stock y foto de una pasada, no 22.000
    -- búsquedas sueltas por producto.
    ['search_products',
     E'EXISTS (SELECT 1 FROM product_images i\n                    WHERE i.product_id = p.id AND i.is_primary)',
     'p.id IN (SELECT i.product_id FROM product_images i WHERE i.is_primary)'],
    ['search_products',
     E'LEFT JOIN LATERAL (\n      SELECT sum(sb.on_hand)               AS saldo_real,',
     E'LEFT JOIN (\n      SELECT sb.product_id,\n             sum(sb.on_hand)               AS saldo_real,'],
    ['search_products',
     E'WHERE sb.product_id = p.id\n         AND v_necesita_stock\n    ) s ON true',
     E'WHERE v_necesita_stock\n         AND (v_ids IS NULL OR sb.product_id = ANY(v_ids))\n       GROUP BY sb.product_id\n    ) s ON s.product_id = p.id'],
    ['search_products', E'SET work_mem TO \'16MB\'', E'SET work_mem TO \'16MB\'\n SET plan_cache_mode TO \'force_custom_plan\''],
    ['catalog_facets', E'  v_resultado jsonb;\nBEGIN', E'  v_resultado jsonb;\n  v_ids uuid[];\nBEGIN\n  IF v_busca THEN v_ids := app.productos_por_texto(p_company, p_query); END IF;'],
    ['catalog_facets',
     E'OR p.search_vector @@ websearch_to_tsquery(\'spanish\', p_query)\n           OR p_query <% p.name\n           OR p_query <% p.sku)',
     'OR p.id = ANY(v_ids))'],
    ['catalog_facets', E'SET work_mem TO \'16MB\'', E'SET work_mem TO \'16MB\'\n SET plan_cache_mode TO \'force_custom_plan\'']
  ];
  v_fn text;
begin
  foreach v_fn in array array['search_products', 'catalog_facets'] loop
    select replace(pg_get_functiondef(p.oid), E'\r', '') into strict v_def
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_fn;
    foreach v_par slice 1 in array v_cambios loop
      if v_par[1] <> v_fn then continue; end if;
      v_viejo := v_par[2];
      if (length(v_def) - length(replace(v_def, v_viejo, ''))) <> length(v_viejo) then
        raise exception '%: no aparece exactamente una vez: %', v_fn, v_viejo;
      end if;
      v_def := replace(v_def, v_viejo, v_par[3]);
    end loop;
    execute v_def;
  end loop;
end $mig$;
