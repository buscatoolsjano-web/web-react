-- Emails: cada hilo se vincula solo a su cliente cuando no hay dudas.
--
-- Hasta ahora el ERP SUGERÍA el cliente al abrir el hilo, pero nunca lo
-- aplicaba: de 6.825 hilos de Buscatools, 4 estaban vinculados. Sin ese
-- vínculo, la ficha del cliente no puede mostrar sus mails ni se puede crear
-- una cotización desde un mail con el cliente ya puesto.
--
-- Se vincula sólo si hay UN candidato, con las mismas reglas que las
-- sugerencias (`sugerencias_cliente_email`):
--   · exacto: alguna dirección externa del hilo está cargada en un único
--     cliente (sus contactos o sus emails). Si hay direcciones de dos clientes
--     distintos, no se toca: es ambiguo.
--   · dominio: ninguna dirección es exacta y el dominio está en
--     `email_domains` de un único cliente. Nunca gmail, hotmail, etc.
-- Lo ambiguo queda como hoy: sugerencias para elegir a mano.
--
-- Nunca pisa una decisión de una persona: no toca un hilo ya vinculado, uno
-- eliminado, ni uno que alguien desvinculó alguna vez.
--
-- Cada vínculo deja un `cliente_vinculado` en `email_events` sin actor y con
-- `automatico: true`, para que se sepa que no lo hizo nadie.
--
-- Corre para cada hilo nuevo (disparador) y, una vez, sobre todos los hilos
-- que ya existen (al final).

create or replace function app.vincular_hilos_email_automatico(p_account uuid, p_threads text[] default null)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_empresa uuid;
  v_propia  text;
  v_cant    integer;
begin
  select company_id, lower(btrim(email_address)) into v_empresa, v_propia
    from email_accounts where id = p_account;
  if v_empresa is null then
    return 0;
  end if;

  with hilos as (
    select t.gmail_thread_id, t.participants
      from email_threads t
     where t.account_id = p_account
       and (p_threads is null or t.gmail_thread_id = any (p_threads))
       and not exists (
             select 1 from email_thread_state s
              where s.account_id = t.account_id and s.gmail_thread_id = t.gmail_thread_id
                and (s.customer_id is not null or s.deleted_at is not null))
       and not exists (
             select 1 from email_events e
              where e.account_id = t.account_id and e.gmail_thread_id = t.gmail_thread_id
                and e.action = 'cliente_desvinculado')
  ),
  dirs as (
    select distinct h.gmail_thread_id, lower(btrim(p)) as dir, split_part(lower(btrim(p)), '@', 2) as dominio
      from hilos h, unnest(h.participants) as p
     where position('@' in p) > 1
       and lower(btrim(p)) <> v_propia
       -- El dominio propio es de la empresa (colegas), salvo que sea uno público
       -- como gmail.com: en una casilla personal, los clientes con gmail cuentan.
       and (split_part(lower(btrim(p)), '@', 2) <> split_part(v_propia, '@', 2)
            or split_part(v_propia, '@', 2) in ('gmail.com','googlemail.com','hotmail.com','outlook.com','yahoo.com'))
  ),
  -- Dirección → cliente (y contacto, si la dirección es de un contacto).
  por_direccion as (
    select d.gmail_thread_id, d.dir, cc.customer_id, cc.id as contact_id
      from dirs d
      join customer_contacts cc on lower(btrim(cc.email)) = d.dir
      join customers cu on cu.id = cc.customer_id
     where cu.company_id = v_empresa and cu.deleted_at is null
    union
    select d.gmail_thread_id, d.dir, cu.id, null::uuid
      from dirs d
      join customers cu on d.dir = any (select lower(btrim(e)) from unnest(cu.emails) e)
     where cu.company_id = v_empresa and cu.deleted_at is null
  ),
  exacto as (
    select gmail_thread_id, min(customer_id::text)::uuid as customer_id
      from por_direccion
     group by gmail_thread_id
    having count(distinct customer_id) = 1
  ),
  con_exacta as (
    select distinct gmail_thread_id from por_direccion
  ),
  por_dominio as (
    select distinct d.gmail_thread_id, cu.id as customer_id
      from dirs d
      join customers cu on d.dominio = any (select lower(btrim(x)) from unnest(cu.email_domains) x)
     where cu.company_id = v_empresa and cu.deleted_at is null
       and d.gmail_thread_id not in (select gmail_thread_id from con_exacta)
       and d.dominio not in ('gmail.com','googlemail.com','hotmail.com','hotmail.com.ar','outlook.com',
                             'outlook.com.ar','live.com','live.com.ar','yahoo.com','yahoo.com.ar',
                             'icloud.com','me.com','aol.com','protonmail.com','proton.me',
                             'fibertel.com.ar','speedy.com.ar','arnet.com.ar','ciudad.com.ar')
  ),
  dominio as (
    select gmail_thread_id, min(customer_id::text)::uuid as customer_id
      from por_dominio
     group by gmail_thread_id
    having count(distinct customer_id) = 1
  ),
  elegidos as (
    select e.gmail_thread_id, e.customer_id,
           (select min(pd.contact_id::text)::uuid from por_direccion pd
             where pd.gmail_thread_id = e.gmail_thread_id and pd.customer_id = e.customer_id) as contact_id,
           'exacto'::text as origen
      from exacto e
    union all
    select gmail_thread_id, customer_id, null::uuid, 'sugerido_dominio' from dominio
  ),
  vinculados as (
    insert into email_thread_state (company_id, account_id, gmail_thread_id,
                                    customer_id, customer_contact_id, vinculo_origen)
    select v_empresa, p_account, gmail_thread_id, customer_id, contact_id, origen
      from elegidos
    on conflict (account_id, gmail_thread_id) do update
       set customer_id = excluded.customer_id,
           customer_contact_id = excluded.customer_contact_id,
           vinculo_origen = excluded.vinculo_origen
     where email_thread_state.customer_id is null
       and email_thread_state.deleted_at is null
    returning gmail_thread_id, customer_id, customer_contact_id, vinculo_origen
  ),
  eventos as (
    insert into email_events (company_id, account_id, gmail_thread_id, action, actor, detalle)
    select v_empresa, p_account, gmail_thread_id, 'cliente_vinculado', null,
           jsonb_build_object('customer_id', customer_id, 'contact_id', customer_contact_id,
                              'origen', vinculo_origen, 'automatico', true)
      from vinculados
    returning 1
  )
  select count(*) into v_cant from eventos;

  return v_cant;
end
$$;

revoke execute on function app.vincular_hilos_email_automatico(uuid, text[]) from public, anon, authenticated;

-- Hilo nuevo (lo trae la sincronización de Gmail): se intenta vincular.
create or replace function app.vincular_hilo_email_al_llegar()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  perform app.vincular_hilos_email_automatico(new.account_id, array[new.gmail_thread_id]);
  return null;
end
$$;

revoke execute on function app.vincular_hilo_email_al_llegar() from public, anon, authenticated;

drop trigger if exists trg_email_threads_vincular_cliente on public.email_threads;
create trigger trg_email_threads_vincular_cliente
  after insert on public.email_threads
  for each row execute function app.vincular_hilo_email_al_llegar();

-- Una vez: los hilos que ya existen, cuenta por cuenta (cada una con su empresa).
select app.vincular_hilos_email_automatico(id) from public.email_accounts;

-- Los mails de un cliente, para su ficha.
--
-- Corre con los permisos de quien pregunta (security invoker): la RLS de
-- `email_threads` y `email_thread_state` ya decide qué casillas ve cada uno,
-- así que una casilla personal ajena nunca aparece en la ficha.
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
         coalesce(t.last_message_at, '-infinity'::timestamptz)
           > coalesce(r.last_read_at, '-infinity'::timestamptz) as sin_leer,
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

revoke execute on function public.emails_del_cliente(uuid, integer, integer) from public, anon;
grant execute on function public.emails_del_cliente(uuid, integer, integer) to authenticated;

create index if not exists email_thread_state_customer_idx
  on public.email_thread_state (customer_id)
  where customer_id is not null;
