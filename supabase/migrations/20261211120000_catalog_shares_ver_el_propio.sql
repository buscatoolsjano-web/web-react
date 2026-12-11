-- 2026-12-11: una empresa completa (Torquear, GAS) puede leer el catálogo de su
-- proveedor sin copiarlo. Sus usuarios internos tienen que poder ver QUE su
-- empresa lo usa (el front lo lee embebido en las membresías).
create policy catalog_shares_select_distribuidor on public.catalog_shares
  for select to authenticated
  using (distributor_company_id = any (app.current_internal_company_ids()));

-- Datos (aplicados aparte, 2026-12-11): Torquear y GAS LLC con el catálogo de
-- Buscatools, 0 % de descuento.
--   insert into catalog_shares (owner_company_id, distributor_company_id, descuento_pct, is_active)
--   values ('bbcb2cee-…', 'a034b9d5-… Torquear', 0, true), ('bbcb2cee-…', '4af743df-… GAS LLC', 0, true);
