-- El catálogo del distribuidor, igual al nuestro (2026-11-30).
--
-- «Que esté de la misma manera que lo vemos nosotros: lista o tabla y los
-- mismos filtros.» La pantalla del distribuidor es LA MISMA que la nuestra; lo
-- que cambia es de dónde salen los datos. Estas funciones devuelven lo mismo que
-- `search_products`, `catalog_facets` y las lecturas de categorías y atributos,
-- con la misma forma, pero:
--   · sobre el catálogo del proveedor (el de su catalog_shares) y con sus
--     restricciones de marcas/rubros;
--   · sin costos, sin otras listas y sin stock;
--   · el precio es nuestro PVP (el «precio de venta sugerido») y cada fila
--     trae además `costo_distribuidor`: lo que él nos paga.
-- La tabla products sigue cerrada por RLS para otras empresas.

-- El PVP del dueño para unos productos: fórmula (costo × múltiplo) o, si no, la
-- lista por defecto. Es lo que muestra nuestro catálogo como precio.
create or replace function app.pvp_compartido(p_owner uuid, p_ids uuid[])
 returns table (product_id uuid, pvp numeric)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $$
  with lista_def as (
    select l.id from price_lists l where l.company_id = p_owner and l.is_default limit 1
  )
  select i.id,
         coalesce(
           (select pv.pvp from product_pvp pv where pv.company_id = p_owner and pv.product_id = i.id limit 1),
           (select pp.amount from product_prices pp, lista_def ld
             where pp.price_list_id = ld.id and pp.product_id = i.id
               and (pp.valid_from is null or pp.valid_from <= current_date)
               and (pp.valid_to is null or pp.valid_to >= current_date)
             order by pp.valid_from desc nulls last limit 1))
    from unnest(p_ids) as i(id)
$$;

-- El catálogo compartido activo de una empresa, si quien pregunta es de ella.
create or replace function app.compartido_para(p_company uuid)
 returns catalog_shares
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'pg_temp'
as $$
declare s catalog_shares;
begin
  if not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into s from catalog_shares where distributor_company_id = p_company and is_active;
  return s;
end
$$;

-- Una página del catálogo: el ranking de search_products y las filas con la
-- forma del listado del ERP, en UN viaje.
create or replace function public.catalogo_compartido_pagina(
  p_company uuid,
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_category uuid default null,
  p_brand uuid default null,
  p_attrs jsonb default null,
  p_type text[] default null,
  p_ranges jsonb default null,
  p_orden text default 'nombre',
  p_series text[] default null
)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'extensions', 'pg_temp'
as $$
declare
  s catalog_shares := app.compartido_para(p_company);
  v_ids uuid[];
  v_total bigint := 0;
  v_vacio jsonb := jsonb_build_object('total', 0, 'filas', '[]'::jsonb);
begin
  if s.id is null then return v_vacio; end if;
  if p_category is not null and s.category_ids is not null and not (p_category = any (s.category_ids)) then return v_vacio; end if;
  if p_brand is not null and s.brand_ids is not null and not (p_brand = any (s.brand_ids)) then return v_vacio; end if;

  if s.brand_ids is null and s.category_ids is null then
    select coalesce(array_agg(r.id order by r.rank_position), '{}'), coalesce(max(r.total_count), 0)
      into v_ids, v_total
      from search_products(s.owner_company_id, p_query, p_limit, p_offset, p_category, p_brand,
                           p_attrs, p_type, p_ranges, p_orden, true, p_series) r;
  else
    -- Con marcas o rubros restringidos: el ranking entero, filtrado, y recién
    -- ahí la página (el total tiene que coincidir con lo que se ve).
    with r as (
      select sp.id, sp.rank_position
        from search_products(s.owner_company_id, p_query, 100000, 0, p_category, p_brand,
                             p_attrs, p_type, p_ranges, p_orden, true, p_series) sp
        join products p on p.id = sp.id
       where (s.brand_ids is null or p.brand_id = any (s.brand_ids))
         and (s.category_ids is null or p.category_id = any (s.category_ids))
    )
    select (select count(*) from r),
           coalesce((select array_agg(id order by rank_position) from
                      (select id, rank_position from r order by rank_position limit p_limit offset p_offset) x), '{}')
      into v_total, v_ids;
  end if;

  return jsonb_build_object(
    'total', v_total,
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'sku', p.sku, 'name', p.name, 'model_code', p.model_code,
               'series', p.series, 'product_type', p.product_type, 'attributes', p.attributes,
               'is_kit', p.is_kit, 'needs_review', false,
               'brands', case when b.id is null then null else jsonb_build_object('id', b.id, 'name', b.name, 'is_active', b.is_active) end,
               'product_categories', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'is_active', c.is_active) end,
               'product_prices', case when pv.pvp is null then '[]'::jsonb
                                      else jsonb_build_array(jsonb_build_object('amount', pv.pvp, 'price_list_id', null, 'valid_from', null, 'valid_to', null)) end,
               'product_images', coalesce((
                  select jsonb_agg(jsonb_build_object('source_url', i.source_url, 'thumb_url', i.thumb_url, 'medium_url', i.medium_url,
                                                      'kind', i.kind, 'position', i.position, 'is_primary', i.is_primary))
                    from product_images i where i.product_id = p.id and i.is_primary), '[]'::jsonb),
               'costo_distribuidor', co.precio
             ) order by u.ord)
        from unnest(v_ids) with ordinality as u(id, ord)
        join products p on p.id = u.id
        left join brands b on b.id = p.brand_id
        left join product_categories c on c.id = p.category_id
        left join app.pvp_compartido(s.owner_company_id, v_ids) pv on pv.product_id = p.id
        left join app.precios_compartidos(s.id, v_ids) co on co.product_id = p.id
    ), '[]'::jsonb)
  );
end
$$;

-- Los filtros: lo mismo que catalog_facets sobre el catálogo del proveedor.
create or replace function public.catalogo_compartido_facetas(
  p_company uuid,
  p_query text default null,
  p_category uuid default null,
  p_brand uuid default null,
  p_type text[] default null,
  p_attrs jsonb default null,
  p_ranges jsonb default null,
  p_series text[] default null,
  p_con_atributos boolean default true
)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'extensions', 'pg_temp'
as $$
declare
  s catalog_shares := app.compartido_para(p_company);
  v jsonb;
begin
  if s.id is null then
    return jsonb_build_object('total', 0, 'total_catalogo', 0, 'brands', '[]'::jsonb, 'categories', '[]'::jsonb,
                              'product_types', '[]'::jsonb, 'series', '[]'::jsonb, 'attributes', '[]'::jsonb);
  end if;
  v := catalog_facets(p_company => s.owner_company_id, p_query => p_query, p_category => p_category, p_brand => p_brand,
                      p_type => p_type, p_attrs => p_attrs, p_ranges => p_ranges, p_solo_catalogo => true,
                      p_series => p_series, p_con_atributos => p_con_atributos);
  -- Con rubros o marcas restringidos, sólo se ofrecen ésos.
  if s.category_ids is not null then
    v := jsonb_set(v, '{categories}', coalesce((select jsonb_agg(e) from jsonb_array_elements(v->'categories') e
                                                  where (e->>'id')::uuid = any (s.category_ids)), '[]'::jsonb));
  end if;
  if s.brand_ids is not null then
    v := jsonb_set(v, '{brands}', coalesce((select jsonb_agg(e) from jsonb_array_elements(v->'brands') e
                                              where (e->>'id')::uuid = any (s.brand_ids)), '[]'::jsonb));
  end if;
  return v;
end
$$;

-- Los rubros del proveedor (la guía con fotos los usa).
create or replace function public.catalogo_compartido_categorias(p_company uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'pg_temp'
as $$
declare s catalog_shares := app.compartido_para(p_company);
begin
  if s.id is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'slug_publico', c.slug_publico,
                                        'needs_review', c.needs_review, 'position', c.position) order by c.position)
      from product_categories c
     where c.company_id = s.owner_company_id and c.is_active
       and (s.category_ids is null or c.id = any (s.category_ids))), '[]'::jsonb);
end
$$;

-- Las características (etiquetas, unidades, opciones y rangos) del proveedor.
create or replace function public.catalogo_compartido_atributos(p_company uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'pg_temp'
as $$
declare s catalog_shares := app.compartido_para(p_company);
begin
  if s.id is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', d.id, 'key', d.key, 'label', d.label, 'unit', d.unit, 'data_type', d.data_type,
             'is_filterable', d.is_filterable, 'position', d.position, 'is_enumerated', d.is_enumerated,
             'show_in_sheet', d.show_in_sheet, 'range_group', d.range_group, 'range_role', d.range_role,
             'range_label', d.range_label,
             'product_attribute_options', coalesce((select jsonb_agg(jsonb_build_object('value', o.value, 'position', o.position))
                                                      from product_attribute_options o where o.definition_id = d.id), '[]'::jsonb)
           ) order by d.position, d.key)
      from product_attribute_definitions d
     where d.company_id = s.owner_company_id), '[]'::jsonb);
end
$$;

-- La ficha suma el PVP sugerido (`precio` sigue siendo su costo).
create or replace function public.catalogo_compartido_producto(p_company uuid, p_product uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $$
declare
  s catalog_shares;
  p products;
begin
  if not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not app.producto_compartido(p_product, p_company) then
    return null;
  end if;
  select * into s from catalog_shares where distributor_company_id = p_company and is_active;
  select * into p from products where id = p_product;

  return jsonb_build_object(
    'id', p.id, 'sku', p.sku, 'nombre', p.name, 'modelo', p.model_code,
    'descripcion', p.description, 'descripcionLarga', p.description_long,
    'marca', (select jsonb_build_object('id', b.id, 'nombre', b.name) from brands b where b.id = p.brand_id),
    'categoria', (select jsonb_build_object('id', c.id, 'nombre', c.name) from product_categories c where c.id = p.category_id),
    'imagenes', coalesce((select jsonb_agg(coalesce(i.medium_url, i.source_url, i.thumb_url) order by i.is_primary desc, i.position)
                            from product_images i where i.product_id = p.id), '[]'::jsonb),
    'atributos', coalesce((
      select jsonb_agg(jsonb_build_object('etiqueta', coalesce(d.label, a.key), 'valor', a.value #>> '{}', 'unidad', d.unit)
                       order by d.position nulls last, a.key)
        from jsonb_each(coalesce(p.attributes, '{}'::jsonb)) a
        left join product_attribute_definitions d on d.company_id = p.company_id and d.key = a.key
       where a.value is not null and a.value <> 'null'::jsonb and (a.value #>> '{}') <> ''), '[]'::jsonb),
    'precio', (select precio from app.precios_compartidos(s.id, array[p.id])),
    'pvp', (select pvp from app.pvp_compartido(s.owner_company_id, array[p.id])),
    'moneda', (select currency_code from price_lists where company_id = s.owner_company_id and is_default limit 1),
    'proveedor', (select name from companies where id = s.owner_company_id)
  );
end
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'catalogo_compartido_pagina(uuid, text, integer, integer, uuid, uuid, jsonb, text[], jsonb, text, text[])',
    'catalogo_compartido_facetas(uuid, text, uuid, uuid, text[], jsonb, jsonb, text[], boolean)',
    'catalogo_compartido_categorias(uuid)',
    'catalogo_compartido_atributos(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;
