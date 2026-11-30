-- Ventas del distribuidor con productos compartidos (2026-11-30).
--
-- El distribuidor hace sus pedidos de venta y notas de entrega con los
-- productos del catálogo que le comparte su proveedor (Buscatools). La
-- validación de cada línea de venta (crear_pedido, guardar_pedido y demás)
-- exigía que el producto fuera de la misma empresa; ahora acepta también los
-- compartidos con ella (app.producto_compartido). Para una empresa sin
-- catálogo compartido no cambia nada. Probado en seco: cotización → pedido
-- (convertido y manual) → confirmado → nota de entrega.

create or replace function app.validar_linea_venta(p_company uuid, p_l jsonb)
 returns void
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if coalesce((p_l->>'quantity')::numeric, 0) = 0 then
    raise exception 'CANTIDAD_INVALIDA' using errcode = '22023';
  end if;
  if coalesce((p_l->>'discount_pct')::numeric, 0) < 0
     or coalesce((p_l->>'discount_pct')::numeric, 0) > 100 then
    raise exception 'DESCUENTO_INVALIDO' using errcode = '22023';
  end if;
  if coalesce((p_l->>'unit_price')::numeric, 0) < 0 then
    raise exception 'PRECIO_INVALIDO' using errcode = '22023';
  end if;
  if nullif(p_l->>'product_id', '') is not null
     and not exists (select 1 from products p
                      where p.id = (p_l->>'product_id')::uuid
                        and (p.company_id = p_company or app.producto_compartido(p.id, p_company))) then
    raise exception 'PRODUCTO_INVALIDO' using errcode = '42501';
  end if;
end;
$function$;
