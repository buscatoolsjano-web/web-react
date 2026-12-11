-- 2026-12-11: «quiero agregar la descripción en la factura, la idea es ponerle
-- nombre y descripción», como en Ventas. `description_snapshot` ya guarda el
-- NOMBRE de la línea (por historia); la descripción larga va en una columna
-- nueva. Aditiva: las 1.871 líneas existentes quedan igual, con la nueva en NULL.
alter table public.supplier_invoice_lines add column detail_snapshot text;
comment on column public.supplier_invoice_lines.detail_snapshot is
  'Descripción larga de la línea, debajo del nombre (description_snapshot). Arranca con la del pedido de compra.';
