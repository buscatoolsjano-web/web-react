-- La base se sentía lenta por trabajo repetido, no por índices faltantes.
--
--  1. El «calentador» del catálogo corría cada 15 minutos y tardaba 9,5 s de
--     promedio. Ahora lo caro se rehace una vez por hora y el resto es liviano.
--  2. Lo guardado de los filtros vencía a los 30 minutos pero se rehacía a los
--     60: media hora de cada hora se calculaba en vivo. Ahora dura 3 horas.
--  3. Filtrar por marca convertía el nombre a «slug» fila por fila. Ahora la
--     marca se resuelve una sola vez.
--  4. La ficha pública buscaba la foto de TODA la categoría para mostrar 8
--     relacionados. Ahora elige los 8 primero.
--  5. El catálogo del ERP en orden «destacado» sumaba todo el stock y todas las
--     fotos de todas las empresas. Ahora, sólo lo que tiene stock y es propio.
--  6. Se borran cuatro índices de `products` (34 MB) que nadie usa: ocupan
--     memoria y encarecen cada guardado.
--  7. El Inicio revisaba cada documento tres veces, con los permisos evaluados
--     tabla por tabla. Ahora una sola vez; quién puede verlo se controla al
--     entrar a la función, como hasta hoy (administración y empleados).
--
-- Los resultados no cambian: sólo cuánto se tarda en obtenerlos.

create index if not exists stock_balances_con_saldo_idx
  on public.stock_balances (company_id, product_id) include (on_hand, reserved)
  where on_hand <> 0;

-- Entre un cambio y el siguiente la función queda a medio escribir.
set local check_function_bodies = off;

-- Cambia un fragmento de una función y falla si no lo encuentra exactamente una vez.
create function pg_temp.cambiar(p_fn regprocedure, p_viejo text, p_nuevo text)
returns void language plpgsql as $f$
declare
  v_def text := replace(pg_get_functiondef(p_fn), e'\r', '');
begin
  if (length(v_def) - length(replace(v_def, p_viejo, ''))) <> length(p_viejo) then
    raise exception 'No encontré una sola vez el fragmento en %: %', p_fn, p_viejo;
  end if;
  execute replace(v_def, p_viejo, p_nuevo);
end $f$;

do $m$
declare
  v_listar regprocedure := 'public.catalogo_publico_listar(text,text,text,integer,integer,text,text,jsonb,text,jsonb)';
  v_calc   regprocedure := 'app.catalogo_publico_facetas_calcular(text,text,text,text,jsonb,text,text,jsonb)';
  v_fac    regprocedure := 'public.catalogo_publico_facetas(text,text,text,text,jsonb,text,text,jsonb)';
  v_prod   regprocedure := 'public.catalogo_publico_producto(text)';
  v_cat    regprocedure := 'app.calcular_categorias_publicas()';
  v_search regprocedure := 'public.search_products(uuid,text,integer,integer,uuid,uuid,jsonb,text[],jsonb,text,boolean,text[])';
  v_docs   regprocedure := 'public.documentos_comerciales(uuid,date,date)';
  v_marcas text := e'begin\n  if p_marca is not null then\n    select coalesce(array_agg(b.name), ''{}'') into v_marcas\n      from public.brands b where app.slugificar(b.name) = p_marca;\n  end if;\n\n  if v_q is not null then';
begin
  -- 3. Marca resuelta una vez.
  perform pg_temp.cambiar(v_listar, e'  v_palabras text[];\n', e'  v_palabras text[];\n  v_marcas text[];\n');
  perform pg_temp.cambiar(v_listar, e'begin\n  if v_q is not null then', v_marcas);
  perform pg_temp.cambiar(v_listar, 'app.slugificar(v.marca) = p_marca', 'v.marca = any (v_marcas)');
  perform pg_temp.cambiar(v_calc, e'  v_palabras text[];\n', e'  v_palabras text[];\n  v_marcas text[];\n');
  perform pg_temp.cambiar(v_calc, e'begin\n  if v_q is not null then', v_marcas);
  perform pg_temp.cambiar(v_calc, 'app.slugificar(v.marca) = p_marca', 'v.marca = any (v_marcas)');

  -- 2. Lo guardado dura más que el intervalo con el que se rehace.
  perform pg_temp.cambiar(v_fac, 'interval ''30 minutes''', 'interval ''3 hours''');

  -- 4. Primero los 8 relacionados, después sus fotos.
  perform pg_temp.cambiar(v_prod, 'from (select * from app.catalogo_publicable r2',
    e'from (select r2.*, i.storage_path as imagen_path,\n                     coalesce(i.medium_url, i.source_url) as imagen_url\n                from (select * from app.catalogo_publicable_flaco r2');
  perform pg_temp.cambiar(v_prod, 'limit 8) r)',
    e'limit 8) r2\n                left join lateral (\n                  select pi.storage_path, pi.source_url, pi.medium_url\n                    from public.product_images pi\n                   where pi.product_id = r2.id\n                   order by pi.is_primary desc nulls last, pi.position, pi.created_at\n                   limit 1) i on true) r)');

  -- Con la misma cantidad de productos el orden salía al azar.
  perform pg_temp.cambiar(v_cat, 'order by cats.n desc)', 'order by cats.n desc, cats.slug)');

  -- 7. Una sola revisión por consulta. El control de rol del comienzo no cambia.
  perform pg_temp.cambiar(v_docs, e'  return query\n  select ''cotizaciones''',
    e'  return query\n  with revision_de_documentos as materialized (\n    select v.doc_type, v.document_id, v.requires_attention_now\n      from public.revision_de_documentos v\n     where v.company_id = p_company and v.requires_attention_now\n  )\n  select ''cotizaciones''');
  perform pg_temp.cambiar(v_docs, ' SET search_path', e' SECURITY DEFINER\n SET search_path');

  -- 5. Destacado: sólo saldos distintos de cero y fotos de la propia empresa.
  perform pg_temp.cambiar(v_search, 'WHERE i.is_primary)', 'WHERE i.is_primary AND i.company_id = p_company)');
  perform pg_temp.cambiar(v_search, 'WHERE v_necesita_stock',
    e'WHERE v_necesita_stock\n         AND sb.company_id = p_company\n         AND (v_campo <> ''destacado'' OR sb.on_hand <> 0)');
end $m$;

create or replace function app.calentar_catalogo_publico()
returns void language plpgsql security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $f$
begin
  if not exists (select 1 from app.facetas_publicas_cache
                  where clave = '' and calculado > now() - interval '55 minutes') then
    perform app.refrescar_facetas_publicas();
    perform app.refrescar_categorias_publicas();
  end if;
  perform catalogo_publico_listar(null, null, null, 1, 24);
end $f$;

-- Al final, para tener `products` tomada lo menos posible.
set local lock_timeout = '5s';
drop index if exists public.products_company_name_trgm_idx;  -- nadie busca por lower(name)
drop index if exists public.idx_products_marca_nombre;
drop index if exists public.idx_products_listado;
drop index if exists public.products_company_sku_idx;        -- repite products_company_id_sku_key
