-- Limpieza de lo que quedó sin uso en distribuidores (2026-11-30).
--
-- · catalogo_compartido_listar: la primera grilla del catálogo compartido. El
--   distribuidor ahora ve nuestra misma pantalla, que lee
--   catalogo_compartido_pagina/_facetas/_categorias/_atributos.
-- · precios_distribuidor: el margen y la moneda propios del distribuidor (Fase
--   3). Se decidió que el precio de venta es nuestro PVP («sugerido»); tenía
--   sólo la fila de prueba de «Distribuidor Demo».
-- Ninguna función ni pantalla los usa (verificado antes de borrar).

drop function if exists public.catalogo_compartido_listar(uuid, text, uuid, uuid, integer, integer);
drop table if exists public.precios_distribuidor;
