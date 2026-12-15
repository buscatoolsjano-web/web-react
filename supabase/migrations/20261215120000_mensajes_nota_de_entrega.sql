-- Los mensajes de la base, con los nombres de la app (2026-12-15).
--
-- La app dice «nota de entrega» (nunca «remito»), «nota de entrega del
-- proveedor» (nunca «recepción») y «pedido de compra». Los mensajes que arma
-- la base —errores de los triggers, notas de los movimientos de stock, las
-- respuestas del Asistente, los nombres del registro de borrados— todavía
-- decían los nombres viejos y llegaban así a la pantalla.
--
-- Cambia SÓLO textos entre comillas que ve una persona. Los identificadores
-- (`remito`, `recepcion`, `app.anulando_recepcion`, los códigos REMITO_*) no
-- se tocan. Cada reemplazo exige encontrar el texto exacto: si una función ya
-- no lo tiene, la migración falla en vez de seguir a medias.
--
-- Las funciones están en los esquemas public y app. Se reescribe cada función desde su propia definición actual
-- (`pg_get_functiondef`), así que la firma no cambia y no aparece ninguna
-- sobrecarga.

do $$
declare
  r record;
  v_def text;
  v_actual text;
  v_fn text := '';
begin
  for r in
    select * from (values
      ('anular_entrega', $a$'El remito %s vino de STEL: se anula en STEL.'$a$, $b$'La nota de entrega %s vino de STEL: se anula en STEL.'$b$),
      ('anular_entrega', $a$'El remito %s está en borrador: no movió stock, se cancela o se borra directamente.'$a$, $b$'La nota de entrega %s está en borrador: no movió stock, se cancela o se borra directamente.'$b$),
      ('anular_entrega', $a$'Anulación del remito '$a$, $b$'Anulación de la nota de entrega '$b$),

      ('anular_recepcion', $a$'La recepción no existe'$a$, $b$'La nota de entrega del proveedor no existe'$b$),
      ('anular_recepcion', $a$'Sin permiso para anular recepciones en esta empresa'$a$, $b$'No tenés permiso para anular notas de entrega de proveedor en esta empresa'$b$),
      ('anular_recepcion', $a$'La recepción % está en borrador: no movió stock, se borra directamente'$a$, $b$'La nota de entrega % está en borrador: no movió stock, se borra directamente'$b$),
      ('anular_recepcion', $a$'La recepción % está en la factura %: anulá o descartá primero esa factura'$a$, $b$'La nota de entrega % está en la factura %: anulá o descartá primero esa factura'$b$),
      ('anular_recepcion', $a$'Anulación de la recepción '$a$, $b$'Anulación de la nota de entrega '$b$),

      ('asistente_cambiar_estado', $a$'Para un pedido a proveedor: confirmado o cancelado.'$a$, $b$'Para un pedido de compra: confirmado o cancelado.'$b$),
      ('asistente_crear_pedido_compra', $a$'Pedido a proveedor creado en borrador.'$a$, $b$'Pedido de compra creado en borrador.'$b$),
      ('asistente_preparar_envio', $a$'Se puede enviar una cotización, un pedido, una factura o un pedido a proveedor. No encontré «'$a$, $b$'Se puede enviar una cotización, un pedido, una factura o un pedido de compra. No encontré «'$b$),
      ('asistente_registrar_factura_proveedor', $a$'No encontré el pedido a proveedor «'$a$, $b$'No encontré el pedido de compra «'$b$),
      ('asistente_registrar_factura_proveedor', $a$'. Primero registrá la recepción.'$a$, $b$'. Primero registrá la nota de entrega del proveedor.'$b$),
      ('asistente_registrar_recepcion', $a$'No encontré el pedido a proveedor «'$a$, $b$'No encontré el pedido de compra «'$b$),
      ('asistente_registrar_recepcion', $a$'Recepción confirmada: el stock ya entró.'$a$, $b$'Nota de entrega confirmada: el stock ya entró.'$b$),
      ('asistente_registrar_recepcion', $a$'Recepción en borrador: el stock entra al confirmarla.'$a$, $b$'Nota de entrega en borrador: el stock entra al confirmarla.'$b$),

      ('bloquear_lineas_entrega_despachada', $a$'Las líneas del remito %s (%s) no se modifican.'$a$, $b$'Las líneas de la nota de entrega %s (%s) no se modifican.'$b$),

      ('confirmar_entrega', $a$'El remito % está cancelado'$a$, $b$'La nota de entrega % está cancelada'$b$),
      ('confirmar_entrega', $a$'Remito ' || v_number || ' · kit '$a$, $b$'Nota de entrega ' || v_number || ' · kit '$b$),
      ('confirmar_entrega', $a$'Remito ' || v_number);$a$, $b$'Nota de entrega ' || v_number);$b$),

      ('confirmar_recepcion', $a$'La recepción no existe'$a$, $b$'La nota de entrega del proveedor no existe'$b$),
      ('confirmar_recepcion', $a$'Sin permiso para confirmar recepciones en esta empresa'$a$, $b$'No tenés permiso para confirmar notas de entrega de proveedor en esta empresa'$b$),
      ('confirmar_recepcion', $a$'La recepción no tiene líneas'$a$, $b$'La nota de entrega no tiene líneas'$b$),
      ('confirmar_recepcion', $a$'Recepción ' || v_r.number$a$, $b$'Nota de entrega de proveedor ' || v_r.number$b$),

      ('entidad_borrable', $a$'el remito'$a$, $b$'la nota de entrega'$b$),
      ('entidad_borrable', $a$'la orden de compra'$a$, $b$'el pedido de compra'$b$),
      ('entidad_borrable', $a$'la recepción'$a$, $b$'la nota de entrega del proveedor'$b$),
      ('entidad_borrable', $a$'la factura de compra'$a$, $b$'la factura de proveedor'$b$),

      ('marcar_entrega_recibida', $a$'El remito no existe'$a$, $b$'La nota de entrega no existe'$b$),
      ('marcar_entrega_recibida', $a$'El remito % no está despachado: primero se despacha'$a$, $b$'La nota de entrega % no está despachada: primero se despacha'$b$),

      ('proteger_borrado_entrega', $a$'El remito % es histórico y no se borra'$a$, $b$'La nota de entrega % es histórica (viene de STEL, el sistema anterior) y no se borra'$b$),
      ('proteger_borrado_entrega', $a$'El remito % todavía tiene stock afuera: anulalo primero, que devuelve las unidades'$a$, $b$'La nota de entrega % todavía tiene stock afuera: anulala primero, que devuelve las unidades'$b$),
      ('proteger_borrado_entrega', $a$'El remito % está despachado: anulalo antes de borrarlo'$a$, $b$'La nota de entrega % está despachada: anulala antes de borrarla'$b$),

      ('proteger_estado_entrega', $a$'Un remito nuevo nace en borrador; se despacha con Confirmar y despachar.'$a$, $b$'Una nota de entrega nueva nace en borrador; se despacha con «Confirmar y despachar».'$b$),
      ('proteger_estado_entrega', $a$'El remito %s ya descontó stock: para dejarlo sin efecto hay que anularlo, que devuelve las unidades.'$a$, $b$'La nota de entrega %s ya descontó stock: para dejarla sin efecto hay que anularla, que devuelve las unidades.'$b$),
      ('proteger_estado_entrega', $a$'El remito %s está cancelado.'$a$, $b$'La nota de entrega %s está cancelada.'$b$),
      ('proteger_estado_entrega', $a$'El estado de un remito sólo avanza con Confirmar y despachar, que descuenta el stock.'$a$, $b$'El estado de una nota de entrega sólo avanza con «Confirmar y despachar», que descuenta el stock.'$b$),

      ('proteger_lineas_recepcion', $a$'La recepción % está confirmada: sus líneas no se tocan'$a$, $b$'La nota de entrega % está confirmada: sus líneas no se tocan'$b$),

      ('proteger_recepcion_confirmada', $a$'La recepción % movió stock: anulala primero, después se puede borrar'$a$, $b$'La nota de entrega % movió stock: anulala primero, después se puede borrar'$b$),
      ('proteger_recepcion_confirmada', $a$'La recepción % está en la factura %: borrá primero esa factura'$a$, $b$'La nota de entrega % está en la factura %: borrá primero esa factura'$b$),
      ('proteger_recepcion_confirmada', $a$'La recepción % está %: no se modifica'$a$, $b$'La nota de entrega % está %: no se modifica'$b$),
      ('proteger_recepcion_confirmada', $a$'El número de la recepción no se cambia'$a$, $b$'El número de la nota de entrega no se cambia'$b$),
      ('proteger_recepcion_confirmada', $a$'Una recepción se confirma con confirmar_recepcion(), no cambiándole el estado'$a$, $b$'Una nota de entrega se confirma con «Confirmar nota de entrega», no cambiándole el estado'$b$),
      ('proteger_recepcion_confirmada', $a$'Una recepción se anula con anular_recepcion()'$a$, $b$'Una nota de entrega se anula con «Anular nota de entrega»'$b$),

      ('validar_linea_factura', $a$'La línea de recepción no existe'$a$, $b$'La línea de la nota de entrega no existe'$b$),
      ('validar_linea_factura', $a$'Esa recepción es de otra empresa'$a$, $b$'Esa nota de entrega es de otra empresa'$b$),
      ('validar_linea_factura', $a$'La recepción % es de otro proveedor'$a$, $b$'La nota de entrega % es de otro proveedor'$b$),
      ('validar_linea_factura', $a$'La recepción % no está confirmada: todavía no llegó nada'$a$, $b$'La nota de entrega % no está confirmada: todavía no llegó nada'$b$),

      ('validar_linea_recepcion', $a$'La línea es de otra empresa que la recepción'$a$, $b$'La línea es de otra empresa que la nota de entrega'$b$),
      ('validar_linea_recepcion', $a$'Esa línea no es del pedido de esta recepción'$a$, $b$'Esa línea no es del pedido de esta nota de entrega'$b$)
    ) t(fn, viejo, nuevo)
    order by fn
  loop
    -- Al cambiar de función, se guarda la anterior y se lee la nueva.
    if r.fn <> v_fn then
      if v_fn <> '' then execute v_def; end if;
      select count(*) into strict v_actual from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'app') and p.proname = r.fn;
      if v_actual <> '1' then
        raise exception 'Se esperaba UNA función % (en public o app) y hay %', r.fn, v_actual;
      end if;
      select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'app') and p.proname = r.fn;
      v_fn := r.fn;
    end if;
    if strpos(v_def, r.viejo) = 0 then
      raise exception '% ya no tiene el texto %', r.fn, r.viejo;
    end if;
    v_def := replace(v_def, r.viejo, r.nuevo);
  end loop;
  execute v_def;
end
$$;
