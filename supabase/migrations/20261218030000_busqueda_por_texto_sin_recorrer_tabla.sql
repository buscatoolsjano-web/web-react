-- La primera búsqueda tras una pausa tardaba ~2,3 s en la base.
--
-- `texto_busqueda like all (array)` no puede usar el índice de trigramas, así
-- que app.productos_por_texto recorría las 5.547 páginas (43 MB) de products en
-- cada búsqueda. Con la base en uso son 30 ms; si esas páginas no se tocaron
-- hace un rato, más de un segundo. Se agrega la palabra más larga como `like`
-- suelto, que sí usa el índice: ~300 páginas. El `like all` sigue decidiendo,
-- así que el resultado es el mismo (42 comparaciones idénticas, dos empresas).
create or replace function app.productos_por_texto(p_company uuid, p_query text)
returns uuid[]
language plpgsql stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
set plan_cache_mode to 'force_custom_plan'
as $f$
declare
  v_ids      uuid[];
  v_patrones text[];
  v_larga    text;
begin
  if auth.uid() is not null and not (p_company = any (app.current_company_ids())) then
    return '{}';
  end if;

  select array_agg(x.patron), (array_agg(x.patron order by length(x.t) desc))[1]
    into v_patrones, v_larga
    from (select t, '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%' as patron
            from regexp_split_to_table(lower(btrim(p_query)), '\s+') t
           where t <> '') x;

  if v_patrones is null then
    return '{}';
  end if;

  select array_agg(p.id) into v_ids
    from products p
   where p.company_id = p_company
     and p.deleted_at is null
     and (p.search_vector @@ websearch_to_tsquery('spanish', p_query)
          or (p.texto_busqueda like v_larga and p.texto_busqueda like all (v_patrones)));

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
