-- Fotos y datos de impresión de los productos compartidos (2026-12-01).
--
-- El PDF de una cotización (y la hoja del documento) arma cada línea con la foto
-- del producto, la marca, el modelo, el origen y sus características. Lo lee de
-- products/product_images de la propia empresa, así que en las cotizaciones de
-- un distribuidor —hechas con productos del proveedor— salían sin foto. Esta
-- función devuelve esos mismos datos para los productos compartidos con la
-- empresa (sólo ésos: nada de costos ni de productos que no se le comparten).

create or replace function public.catalogo_compartido_impresion(p_company uuid, p_ids uuid[])
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'pg_temp'
as $$
begin
  if not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'model_code', p.model_code, 'series', p.series, 'origin_country', p.origin_country,
             'ncm_code', p.ncm_code, 'product_type', p.product_type, 'attributes', p.attributes,
             'brands', case when b.id is null then null else jsonb_build_object('name', b.name) end,
             'product_categories', case when c.id is null then null else jsonb_build_object('slug', c.slug) end,
             'foto', (select coalesce(i.thumb_url, i.source_url) from product_images i
                       where i.product_id = p.id and coalesce(i.thumb_url, i.source_url) is not null
                       order by i.is_primary desc, i.position limit 1)))
      from products p
      left join brands b on b.id = p.brand_id
      left join product_categories c on c.id = p.category_id
     where p.id = any (p_ids)
       and app.producto_compartido(p.id, p_company)), '[]'::jsonb);
end
$$;

revoke all on function public.catalogo_compartido_impresion(uuid, uuid[]) from public, anon;
grant execute on function public.catalogo_compartido_impresion(uuid, uuid[]) to authenticated;

-- Mails para el distribuidor (2026-12-01): conecta SU casilla de Gmail desde
-- Emails y manda lo que quiera (cotizaciones incluidas). Es el mismo módulo que
-- usa Buscatools, por empresa: la casilla y los mails son suyos.
do $$
declare v_def text; v_nueva text;
begin
  v_def := pg_get_functiondef('public.config_alta_distribuidor'::regproc);
  v_nueva := replace(v_def, 'values (v_slug, v_nombre, v_moneda, true, false, array[''pedidos''])',
                            'values (v_slug, v_nombre, v_moneda, true, false, array[''emails'', ''pedidos''])');
  if v_nueva = v_def then raise exception 'config_alta_distribuidor: el parche no entró'; end if;
  execute v_nueva;
end
$$;

update companies
   set modulos = (select array_agg(distinct m order by m) from unnest(modulos || array['emails']) m)
 where modulos is not null
   and id in (select distributor_company_id from catalog_shares)
   and not ('emails' = any (modulos));

-- Monedas de otros países (2026-12-01), para que un distribuidor cotice en la
-- suya. El catálogo sigue en USD: si cotiza en otra moneda, los precios los
-- carga él (la app no propone un precio de lista en otra moneda).
insert into currencies (code, name, symbol, decimals) values
  ('CLP', 'Peso chileno', '$', 0),
  ('UYU', 'Peso uruguayo', '$', 2),
  ('PYG', 'Guaraní', '₲', 0),
  ('BOB', 'Boliviano', 'Bs', 2),
  ('BRL', 'Real', 'R$', 2),
  ('PEN', 'Sol', 'S/', 2),
  ('COP', 'Peso colombiano', '$', 2),
  ('MXN', 'Peso mexicano', '$', 2)
on conflict (code) do nothing;
