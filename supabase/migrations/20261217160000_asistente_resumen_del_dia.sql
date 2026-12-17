-- El resumen del día, para el Asistente (2026-12-17).
--
-- «¿Qué tengo hoy?» en una sola llamada: los mails sin responder, las
-- cotizaciones para seguir, los pedidos sin entregar, las compras atrasadas y,
-- para un admin, las aprobaciones esperando. Cada lista trae lo más urgente
-- primero y el total aparte.
--
-- DE QUIÉN: lo de quien pregunta MÁS lo que no tiene dueño (decidido con el
-- usuario). Lo sin dueño es casi todo lo que entra por STEL, que es justo lo
-- que se queda colgado si nadie lo mira. Mismo criterio de dueño que
-- `pendiente_por_persona`: el correo por `assigned_to` (y la casilla propia es
-- toda de su dueño); los documentos por vendedor o, si no hay, por autor.
--
-- SECURITY INVOKER: cada tabla se lee con RLS, así que una casilla personal
-- ajena no aparece (app.cuentas_email_visibles) y tampoco otra empresa.

create function public.asistente_resumen_del_dia(p_company uuid)
returns jsonb
language plpgsql
stable
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_yo  uuid := auth.uid();
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_tope constant int := 8;
  v_correos jsonb; v_correos_total bigint;
  v_cotiz jsonb; v_cotiz_total bigint;
  v_pedidos jsonb; v_pedidos_total bigint;
  v_compras jsonb; v_compras_total bigint;
  v_aprob bigint;
begin
  if p_company is null or v_yo is null then
    return jsonb_build_object('error', 'No sé de qué empresa armar el resumen.');
  end if;

  -- Mails: recibidos, en la bandeja, el último mensaje es de afuera y no está
  -- resuelto (la definición de «sin responder» de la bandeja). Los de la
  -- última semana, el que más espera primero: lo de antes ya no es «hoy».
  with base as (
    select t.id, t.subject, t.last_message_from, t.last_message_at, a.email_address as casilla,
           st.assigned_to, p.full_name as asignado
      from email_threads t
      join email_accounts a on a.id = t.account_id and a.active
      left join email_thread_state st
             on st.account_id = t.account_id and st.gmail_thread_id = t.gmail_thread_id
      left join profiles p on p.id = st.assigned_to
     where t.company_id = p_company
       and st.deleted_at is null
       and 'INBOX' = any (t.gmail_labels)
       and not 'SPAM' = any (t.gmail_labels) and not 'TRASH' = any (t.gmail_labels)
       and not 'DRAFT' = any (t.gmail_labels)
       -- Promociones, redes, notificaciones y foros de Gmail no son trabajo: en
       -- una casilla personal eran 51 de 52.
       and not t.gmail_labels && array['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS']
       and t.last_message_dir = 'in'
       and coalesce(st.workflow_status, 'pendiente') <> 'resuelto'
       and (a.owner_user_id = v_yo or st.assigned_to = v_yo or st.assigned_to is null)
       and t.last_message_at >= v_hoy - 7
  )
  select (select count(*) from base),
         (select jsonb_agg(jsonb_build_object(
                   'id', b.id, 'asunto', b.subject, 'de', b.last_message_from,
                   'fecha', b.last_message_at, 'casilla', b.casilla,
                   'dias_esperando', v_hoy - (b.last_message_at at time zone 'America/Argentina/Buenos_Aires')::date,
                   'asignado_a', b.asignado) order by b.last_message_at)
            from (select * from base order by last_message_at limit v_tope) b)
    into v_correos_total, v_correos;

  -- Cotizaciones para seguir: enviadas sin respuesta, con el seguimiento
  -- vencido o mandadas hace entre 3 y 30 días (antes es pronto para insistir;
  -- después ya se enfrió y no es tarea del día).
  with base as (
    select q.number, q.quote_date, q.next_follow_up, q.total, q.currency_code,
           coalesce(nullif(btrim(c.trade_name), ''), c.legal_name) as cliente
      from sales_quotes q
      left join customers c on c.id = q.customer_id
     where q.company_id = p_company and q.status = 'sent'
       and (coalesce(q.salesperson_id, q.created_by) = v_yo or coalesce(q.salesperson_id, q.created_by) is null)
       and (q.next_follow_up <= v_hoy or q.quote_date between v_hoy - 30 and v_hoy - 3)
  )
  select (select count(*) from base),
         (select jsonb_agg(jsonb_build_object(
                   'numero', b.number, 'cliente', b.cliente, 'total', b.total, 'moneda', b.currency_code,
                   'enviada', b.quote_date, 'dias', v_hoy - b.quote_date,
                   'seguimiento_vencido', coalesce(b.next_follow_up <= v_hoy, false)))
            from (select * from base
                   order by (next_follow_up <= v_hoy) is true desc, quote_date
                   limit v_tope) b)
    into v_cotiz_total, v_cotiz;

  -- Pedidos confirmados sin entregar (parciales incluidos), el más viejo primero.
  with base as (
    select o.number, o.order_date, o.fulfillment_status, o.total, o.currency_code,
           coalesce(nullif(btrim(c.trade_name), ''), c.legal_name) as cliente
      from sales_orders o
      left join customers c on c.id = o.customer_id
     where o.company_id = p_company and o.commercial_status = 'confirmed'
       and o.fulfillment_status <> 'delivered'
       and (coalesce(o.salesperson_id, o.created_by) = v_yo or coalesce(o.salesperson_id, o.created_by) is null)
  )
  select (select count(*) from base),
         (select jsonb_agg(jsonb_build_object(
                   'numero', b.number, 'cliente', b.cliente, 'total', b.total, 'moneda', b.currency_code,
                   'fecha', b.order_date, 'dias', v_hoy - b.order_date,
                   'entrega', case b.fulfillment_status when 'partially_delivered' then 'parcial' else 'pendiente' end))
            from (select * from base order by order_date limit v_tope) b)
    into v_pedidos_total, v_pedidos;

  -- Pedidos de compra que ya tendrían que haber llegado.
  with base as (
    select p.number, p.expected_date, p.total, p.currency_code,
           coalesce(nullif(btrim(s.trade_name), ''), s.legal_name) as proveedor
      from purchase_orders p
      left join suppliers s on s.id = p.supplier_id
     where p.company_id = p_company and p.status not in ('draft', 'cancelled')
       and p.receipt_status <> 'received' and p.expected_date < v_hoy
       and (p.created_by = v_yo or p.created_by is null)
  )
  select (select count(*) from base),
         (select jsonb_agg(jsonb_build_object(
                   'numero', b.number, 'proveedor', b.proveedor, 'total', b.total, 'moneda', b.currency_code,
                   'debia_llegar', b.expected_date, 'dias_de_atraso', v_hoy - b.expected_date))
            from (select * from base order by expected_date limit v_tope) b)
    into v_compras_total, v_compras;

  -- Aprobaciones esperando: sólo las ve (y las decide) un admin.
  if app."current_role"(p_company) = 'admin' then
    select count(*) into v_aprob from agente_aprobaciones a
     where a.company_id = p_company and a.estado = 'pendiente';
  end if;

  return jsonb_build_object(
    'fecha', v_hoy,
    'alcance', 'Lo tuyo y lo que no tiene dueño.',
    'correos_total', v_correos_total,
    'correos', coalesce(v_correos, '[]'),
    'cotizaciones_para_seguir_total', v_cotiz_total,
    'cotizaciones_para_seguir', coalesce(v_cotiz, '[]'),
    'pedidos_sin_entregar_total', v_pedidos_total,
    'pedidos_sin_entregar', coalesce(v_pedidos, '[]'),
    'compras_atrasadas_total', v_compras_total,
    'compras_atrasadas', coalesce(v_compras, '[]'),
    'aprobaciones_pendientes', v_aprob);
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $$;

revoke all on function public.asistente_resumen_del_dia(uuid) from public, anon;
grant execute on function public.asistente_resumen_del_dia(uuid) to authenticated;
