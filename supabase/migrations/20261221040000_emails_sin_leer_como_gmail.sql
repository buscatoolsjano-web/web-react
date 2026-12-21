-- «Sin leer» como en Gmail (2026-12-21).
--
-- El contador del menú decía 6.210 y la bandeja 3.691 en Recibidos. Era cierto
-- con la regla de antes —un hilo está leído sólo si ESTA persona lo abrió en
-- el ERP— pero el equipo lee el correo en Gmail, y para el ERP todo lo que se
-- leyó ahí seguía sin leer. Un número que nunca baja no avisa nada.
--
-- Ahora un hilo está sin leer si Gmail lo tiene como no leído (la etiqueta
-- UNREAD, que la sincronización ya mantiene al día) Y esta persona no lo abrió
-- en el ERP desde el último mensaje. Lo que se leyó en Gmail deja de contar;
-- lo que se abre en el ERP deja de contar para quien lo abrió.
--
-- Medido antes de aplicar, en Recibidos: info@ pasa de 3.644 a 57 (lo mismo
-- que muestra Gmail).
--
-- Sólo cambia la expresión de `sin_leer`, en sus dos lugares de la bandeja y
-- en la ficha del cliente. La firma es la misma: `create or replace` reemplaza
-- la función, no crea otra.

create or replace function public.listar_bandeja_email(p_company uuid, p_account uuid default null::uuid, p_q text default null::text, p_sin_leer boolean default false, p_estado text default null::text, p_asignado text default null::text, p_cliente text default null::text, p_adjuntos boolean default false, p_carpeta text default null::text, p_etiqueta uuid default null::uuid, p_limite integer default 25, p_offset integer default 0, p_sin_responder boolean default false, p_excluir_resueltos boolean default false)
 returns table(id uuid, account_id uuid, gmail_thread_id text, subject text, snippet text, last_message_at timestamp with time zone, last_message_from text, last_message_dir text, participants text[], message_count integer, has_attachments boolean, workflow_status text, assigned_to uuid, assigned_name text, customer_id uuid, customer_name text, vinculo_origen text, sin_leer boolean, eliminado boolean, etiquetas jsonb, total bigint, total_sin_leer bigint)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_company is null or not (p_company = any (app.current_email_company_ids())) then
    raise exception 'No podés ver el correo de esta empresa' using errcode = 'insufficient_privilege';
  end if;

  return query
  with filtro as (
    select nullif(
             '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%',
             '%%') as patron
  ),
  base as (
    select t.id, t.account_id, t.gmail_thread_id, t.subject, t.snippet,
           t.last_message_at, t.last_message_from, t.last_message_dir,
           t.participants, t.message_count, t.has_attachments,
           coalesce(st.workflow_status, 'pendiente') as workflow_status,
           st.assigned_to, st.customer_id, st.vinculo_origen,
           ('UNREAD' = any (t.gmail_labels)
            and coalesce(t.last_message_at, '-infinity'::timestamptz)
                > coalesce(r.last_read_at, '-infinity'::timestamptz)) as sin_leer,
           st.deleted_at is not null as eliminado
      from email_threads t
      cross join filtro f
      cross join lateral (
        select 'DRAFT' = any (t.gmail_labels) as es_borrador,
               'SPAM'  = any (t.gmail_labels) as es_spam,
               'TRASH' = any (t.gmail_labels) as es_papelera
      ) g
      left join email_thread_state st
             on st.account_id = t.account_id and st.gmail_thread_id = t.gmail_thread_id
      left join email_thread_reads r
             on r.account_id = t.account_id and r.gmail_thread_id = t.gmail_thread_id
            and r.user_id = (select auth.uid())
     where t.company_id = p_company and t.account_id = any ((select app.cuentas_email_visibles())::uuid[])
       and (p_account is null or t.account_id = p_account)
       and (coalesce(p_carpeta, 'todos') = 'borradores'
            or not (g.es_borrador
                    and not ('SENT' = any (t.gmail_labels) or 'INBOX' = any (t.gmail_labels))))
       and case coalesce(p_carpeta, 'todos')
             when 'borradores' then st.deleted_at is null and not (g.es_spam or g.es_papelera)
                                    and 'DRAFT' = any (t.gmail_labels)
             when 'eliminados' then st.deleted_at is not null or g.es_spam or g.es_papelera
             when 'recibidos'  then st.deleted_at is null and not (g.es_spam or g.es_papelera)
                                    and 'INBOX' = any (t.gmail_labels)
             when 'enviados'   then st.deleted_at is null and not (g.es_spam or g.es_papelera)
                                    and 'SENT'  = any (t.gmail_labels)
             when 'archivados' then st.deleted_at is null and not (g.es_spam or g.es_papelera)
                                    and not 'INBOX' = any (t.gmail_labels)
                                    and not 'SENT'  = any (t.gmail_labels)
             else st.deleted_at is null and not (g.es_spam or g.es_papelera)
           end
       and (p_etiqueta is null or exists (
              select 1 from email_thread_labels tl
               where tl.account_id = t.account_id
                 and tl.gmail_thread_id = t.gmail_thread_id
                 and tl.label_id = p_etiqueta))
       and (not coalesce(p_adjuntos, false) or t.has_attachments)
       and (p_estado is null or coalesce(st.workflow_status, 'pendiente') = p_estado)
       and (not coalesce(p_excluir_resueltos, false)
            or coalesce(st.workflow_status, 'pendiente') <> 'resuelto')
       and (not coalesce(p_sin_responder, false) or t.last_message_dir = 'in')
       and (p_asignado is null
            or (p_asignado = 'nadie' and st.assigned_to is null)
            or (p_asignado = 'yo'    and st.assigned_to = (select auth.uid()))
            or (st.assigned_to::text = p_asignado))
       and (p_cliente is null
            or (p_cliente = 'con' and st.customer_id is not null)
            or (p_cliente = 'sin' and st.customer_id is null))
       and (f.patron is null
            or t.subject ilike f.patron
            or t.snippet ilike f.patron
            or t.last_message_from ilike f.patron
            or array_to_string(t.participants, ' ') ilike f.patron
            or (st.customer_id is not null and exists (
                  select 1 from customers cb
                   where cb.id = st.customer_id
                     and (cb.legal_name ilike f.patron or cb.trade_name ilike f.patron))))
       and (not coalesce(p_sin_leer, false)
            or ('UNREAD' = any (t.gmail_labels)
                and coalesce(t.last_message_at, '-infinity'::timestamptz)
                    > coalesce(r.last_read_at, '-infinity'::timestamptz)))
  ),
  pagina as (
    select b.*,
           count(*) over () as total,
           count(*) filter (where b.sin_leer) over () as total_sin_leer
      from base b
     order by b.last_message_at desc nulls last, b.id desc
     limit least(greatest(coalesce(p_limite, 25), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select p.id, p.account_id, p.gmail_thread_id, p.subject, p.snippet,
         p.last_message_at, p.last_message_from, p.last_message_dir,
         p.participants, p.message_count, p.has_attachments,
         p.workflow_status, p.assigned_to,
         (select pr.full_name from profiles pr where pr.id = p.assigned_to),
         p.customer_id,
         (select coalesce(c.trade_name, c.legal_name) from customers c where c.id = p.customer_id),
         p.vinculo_origen, p.sin_leer, p.eliminado,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', l.id, 'nombre', l.nombre, 'color', l.color)
                            order by l.nombre)
             from email_thread_labels tl
             join email_labels l on l.id = tl.label_id
            where tl.account_id = p.account_id and tl.gmail_thread_id = p.gmail_thread_id
         ), '[]'::jsonb),
         p.total, p.total_sin_leer
    from pagina p
   order by p.last_message_at desc nulls last, p.id desc;
end $function$;

-- La ficha del cliente, con la misma regla.
create or replace function public.emails_del_cliente(
  p_customer uuid,
  p_limite integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  account_id uuid,
  casilla text,
  subject text,
  snippet text,
  last_message_at timestamptz,
  last_message_from text,
  last_message_dir text,
  message_count integer,
  has_attachments boolean,
  workflow_status text,
  sin_leer boolean,
  total bigint
)
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select t.id, t.account_id, a.email_address, t.subject, t.snippet,
         t.last_message_at, t.last_message_from, t.last_message_dir,
         t.message_count, t.has_attachments, s.workflow_status,
         ('UNREAD' = any (t.gmail_labels)
          and coalesce(t.last_message_at, '-infinity'::timestamptz)
              > coalesce(r.last_read_at, '-infinity'::timestamptz)) as sin_leer,
         count(*) over () as total
    from email_thread_state s
    join email_threads t on t.account_id = s.account_id and t.gmail_thread_id = s.gmail_thread_id
    join email_accounts a on a.id = t.account_id
    left join email_thread_reads r
           on r.account_id = t.account_id and r.gmail_thread_id = t.gmail_thread_id
          and r.user_id = (select auth.uid())
   where s.customer_id = p_customer
     and s.deleted_at is null
     and not ('SPAM' = any (t.gmail_labels) or 'TRASH' = any (t.gmail_labels))
   order by t.last_message_at desc nulls last
   limit greatest(1, least(coalesce(p_limite, 25), 100))
  offset greatest(0, coalesce(p_offset, 0));
$$;
