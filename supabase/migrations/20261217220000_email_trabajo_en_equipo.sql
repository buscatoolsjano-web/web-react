-- info@ en equipo (2026-12-17).
--
-- Todos trabajan desde la casilla compartida. Para que eso funcione entre
-- varios hacen falta cuatro cosas, y esta migración pone la parte de la base:
--
--  1. Saber quién mandó cada mensaje del hilo («Enviado por Juan»):
--     `enviados_por_hilo_email`. Sale de `email_send_requests`, que ya guarda
--     el usuario y el id de Gmail de cada envío del ERP.
--  2. Avisar antes de contestar si otro ya contestó: `respuesta_ajena_email`
--     (para la pantalla) y el mismo chequeo dentro de
--     `asistente_preparar_respuesta` (para el Asistente).
--  3. Que el Asistente tome o asigne un hilo: `asistente_asignar_email`, que
--     resuelve la persona por nombre y usa `asignar_hilo_email` (los mismos
--     permisos y el mismo registro en `email_events`).
--  4. Avisarle a quien le asignan un hilo: `email_asignaciones_para_mi`, para
--     la campanita.
--
-- Todas respetan las casillas privadas: miran `app.puede_ver_cuenta_email` o
-- corren con RLS.

-- ── 1 · quién mandó cada mensaje ────────────────────────────────────────────
create or replace function public.enviados_por_hilo_email(p_account uuid, p_thread text)
returns table (gmail_message_id text, user_id uuid, nombre text, enviado_en timestamptz)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select r.gmail_message_id, r.user_id,
         coalesce(nullif(btrim(p.full_name), ''), 'Alguien del equipo'),
         coalesce(r.completed_at, r.updated_at)
    from email_send_requests r
    join email_accounts a on a.id = r.account_id
    left join profiles p on p.id = r.user_id
   where r.account_id = p_account
     and r.gmail_thread_id = p_thread
     and r.status = 'enviado'
     and r.gmail_message_id is not null
     and a.company_id = any (app.current_email_company_ids())
     and app.puede_ver_cuenta_email(p_account);
$$;
revoke execute on function public.enviados_por_hilo_email(uuid, text) from anon, public;
grant execute on function public.enviados_por_hilo_email(uuid, text) to authenticated, service_role;

-- ── 2 · ¿ya contestó otro? ──────────────────────────────────────────────────
-- «Otro ya contestó» = el último mensaje del hilo es NUESTRO (salió de la
-- casilla) y no lo mandó quien está por contestar. Si salió por el ERP se
-- sabe quién; si salió desde Gmail directo, sólo que alguien contestó.
-- Devuelve null cuando no hay nada que avisar.
create or replace function app.respuesta_ajena_email(p_account uuid, p_thread text)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_hilo record;
  v_req  record;
begin
  if not app.puede_ver_cuenta_email(p_account) then
    return null;
  end if;
  select t.last_message_dir, t.last_message_at into v_hilo
    from email_threads t
   where t.account_id = p_account and t.gmail_thread_id = p_thread
     and t.company_id = any (app.current_email_company_ids());
  if v_hilo.last_message_dir is distinct from 'out' then
    return null;
  end if;

  select r.user_id, coalesce(nullif(btrim(p.full_name), ''), 'Alguien del equipo') as nombre,
         coalesce(r.completed_at, r.updated_at) as cuando
    into v_req
    from email_send_requests r
    left join profiles p on p.id = r.user_id
   where r.account_id = p_account and r.gmail_thread_id = p_thread and r.status = 'enviado'
   order by coalesce(r.completed_at, r.updated_at) desc
   limit 1;

  -- La última respuesta del ERP es mía y es la última del hilo: nada que avisar.
  if v_req.user_id is not null and v_req.user_id = auth.uid()
     and v_req.cuando >= v_hilo.last_message_at - interval '2 minutes' then
    return null;
  end if;

  if v_req.user_id is not null and v_req.cuando >= v_hilo.last_message_at - interval '2 minutes' then
    return jsonb_build_object('quien', v_req.nombre, 'cuando', v_req.cuando, 'desde_gmail', false);
  end if;
  return jsonb_build_object('quien', null, 'cuando', v_hilo.last_message_at, 'desde_gmail', true);
end $$;
revoke execute on function app.respuesta_ajena_email(uuid, text) from anon, public;
grant execute on function app.respuesta_ajena_email(uuid, text) to authenticated, service_role;

create or replace function public.respuesta_ajena_email(p_account uuid, p_thread text)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_empresa uuid;
begin
  select company_id into v_empresa from email_accounts where id = p_account;
  if v_empresa is null or not (v_empresa = any (app.current_email_company_ids()))
     or not app.puede_ver_cuenta_email(p_account) then
    return null;
  end if;
  return app.respuesta_ajena_email(p_account, p_thread);
end $$;
revoke execute on function public.respuesta_ajena_email(uuid, text) from anon, public;
grant execute on function public.respuesta_ajena_email(uuid, text) to authenticated, service_role;

-- El Asistente: el mismo chequeo al preparar la respuesta. No la frena: la
-- respuesta igual necesita el OK de la persona, y con este aviso a la vista
-- decide. Misma firma que la anterior (no crea sobrecarga).
create or replace function public.asistente_preparar_respuesta(p_company uuid, p_hilo uuid, p_texto text, p_todos boolean default false, p_cc text default null::text)
 returns jsonb
 language plpgsql
 stable
 set search_path to 'public', 'app', 'pg_temp'
as $function$
declare
  v_re constant text := '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$';
  v_hilo record;
  v_cc text[]; v_malos text[];
  v_nombre text; v_empresa text;
  v_texto text := btrim(coalesce(p_texto, ''));
  v_ajena jsonb;
begin
  if p_hilo is null then
    return jsonb_build_object('error', 'Falta qué conversación contestar: buscala con buscar_emails y pasá su id.');
  end if;
  if v_texto = '' then
    return jsonb_build_object('error', 'Falta el texto de la respuesta.');
  end if;
  if length(v_texto) > 20000 then
    return jsonb_build_object('error', 'El texto es demasiado largo (máximo 20.000 caracteres).');
  end if;

  select t.gmail_thread_id, t.subject, t.last_message_from, a.id as account_id, a.email_address
    into v_hilo
    from email_threads t
    join email_accounts a on a.id = t.account_id
   where t.id = p_hilo and t.company_id = p_company and a.active;
  if v_hilo.account_id is null then
    return jsonb_build_object('error', 'No encontré esa conversación entre los correos que podés ver.');
  end if;

  select array_agg(distinct x) into v_cc
    from unnest(regexp_split_to_array(lower(coalesce(p_cc, '')), '[,;\s]+')) x where x <> '';
  select array_agg(x) into v_malos from unnest(coalesce(v_cc, '{}')) x where x !~ v_re;
  if v_malos is not null then
    return jsonb_build_object('error', 'Estas direcciones no son válidas: ' || array_to_string(v_malos, ', ') || '.');
  end if;
  if coalesce(array_length(v_cc, 1), 0) > 19 then
    return jsonb_build_object('error', 'Son demasiados destinatarios en CC.');
  end if;

  v_ajena := app.respuesta_ajena_email(v_hilo.account_id, v_hilo.gmail_thread_id);

  select nullif(btrim(full_name), '') into v_nombre from profiles where id = auth.uid();
  select coalesce(nullif(btrim(name), ''), legal_name) into v_empresa from companies where id = p_company;
  v_texto := v_texto || E'\n' || coalesce(v_nombre || E'\n', '') || coalesce(v_empresa, '');

  return jsonb_build_object(
    'desde', v_hilo.email_address,
    'conversacion', v_hilo.subject,
    'ya_contestado', v_ajena,
    'aviso', case
      when v_ajena is null then null
      when (v_ajena ->> 'desde_gmail')::boolean then
        'OJO: el último mensaje de esta conversación ya es una respuesta nuestra (salió desde Gmail). '
        || 'Decíselo a la persona ANTES de pedirle el OK, para no contestarle dos veces al cliente.'
      else
        'OJO: ' || (v_ajena ->> 'quien') || ' ya contestó esta conversación ('
        || to_char((v_ajena ->> 'cuando')::timestamptz at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI')
        || '). Decíselo a la persona ANTES de pedirle el OK, para no contestarle dos veces al cliente.'
      end,
    'respuesta', jsonb_build_object(
      'account_id', v_hilo.account_id,
      'thread_id', v_hilo.gmail_thread_id,
      'propia', v_hilo.email_address,
      'todos', coalesce(p_todos, false),
      'cc', to_jsonb(coalesce(v_cc, '{}')),
      'asunto', coalesce(v_hilo.subject, ''),
      'texto', v_texto,
      -- La misma respuesta al mismo hilo el mismo día no sale dos veces.
      'client_request_id', md5(v_hilo.account_id::text || v_hilo.gmail_thread_id || v_texto
                               || coalesce(p_todos, false)::text || current_date::text)));
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $function$;

-- ── 3 · el Asistente toma o asigna un hilo ──────────────────────────────────
-- `p_persona`: «yo» (o vacío) = quien pregunta; «nadie» = lo libera; si no, el
-- nombre de alguien del equipo. Un nombre que coincide con dos personas no se
-- adivina: se devuelven las dos para que elija.
create or replace function public.asistente_asignar_email(p_company uuid, p_hilo uuid, p_persona text default null)
returns jsonb
language plpgsql
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_hilo   record;
  v_txt    text := lower(btrim(coalesce(p_persona, '')));
  v_user   uuid;
  v_nombre text;
  v_cands  jsonb;
  v_n      int;
begin
  if p_hilo is null then
    return jsonb_build_object('error', 'Falta qué conversación: buscala con buscar_emails y pasá su id.');
  end if;
  select t.account_id, t.gmail_thread_id, t.subject into v_hilo
    from email_threads t join email_accounts a on a.id = t.account_id
   where t.id = p_hilo and t.company_id = p_company and a.active;
  if v_hilo.account_id is null then
    return jsonb_build_object('error', 'No encontré esa conversación entre los correos que podés ver.');
  end if;

  if v_txt in ('', 'yo', 'mi', 'mí', 'me', 'a mi', 'a mí') then
    v_user := auth.uid();
  elsif v_txt in ('nadie', 'ninguno', 'sin asignar', 'liberar', 'libre') then
    v_user := null;
  else
    select count(*), jsonb_agg(u.full_name order by u.full_name)
      into v_n, v_cands
      from public.usuarios_asignables_email(p_company) u
     where lower(u.full_name) like '%' || v_txt || '%';
    if v_n = 0 then
      return jsonb_build_object('error', 'No hay nadie del equipo que se llame «' || btrim(p_persona) || '».',
        'equipo', (select jsonb_agg(u.full_name order by u.full_name) from public.usuarios_asignables_email(p_company) u));
    end if;
    if v_n > 1 then
      return jsonb_build_object('error', 'Hay más de una persona que coincide: preguntá cuál.', 'candidatos', v_cands);
    end if;
    select u.user_id into v_user from public.usuarios_asignables_email(p_company) u
     where lower(u.full_name) like '%' || v_txt || '%';
  end if;

  perform public.asignar_hilo_email(v_hilo.account_id, v_hilo.gmail_thread_id, v_user);
  select coalesce(nullif(btrim(full_name), ''), 'Usuario sin nombre') into v_nombre from profiles where id = v_user;

  return jsonb_build_object(
    'asignado', v_user is not null,
    'asignado_a', case when v_user is null then null when v_user = auth.uid() then 'vos' else v_nombre end,
    'conversacion', v_hilo.subject,
    'nota', case when v_user is null then 'La conversación quedó sin asignar: la ve todo el equipo.'
                 when v_user = auth.uid() then 'Quedó a tu cargo.'
                 else 'Quedó a cargo de ' || v_nombre || '. Le aparece en su campanita.' end);
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $$;
revoke execute on function public.asistente_asignar_email(uuid, uuid, text) from anon, public;
grant execute on function public.asistente_asignar_email(uuid, uuid, text) to authenticated, service_role;

-- ── 4 · lo que me asignaron otros (campanita) ───────────────────────────────
-- Las asignaciones a mí que hizo OTRA persona en los últimos 7 días, todavía
-- vigentes (sigue a mi cargo) y que no abrí desde que me la pasaron: al
-- abrir el hilo, el aviso se va solo. La hora es la de la asignación, no la
-- del correo: un correo viejo que me pasan hoy es una novedad de hoy.
create or replace function public.email_asignaciones_para_mi(p_company uuid)
returns table (id uuid, asunto text, de text, asignado_por text, cuando timestamptz)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select distinct on (t.id)
         t.id, coalesce(t.subject, '(sin asunto)'), coalesce(t.last_message_from, 'Alguien'),
         coalesce(nullif(btrim(p.full_name), ''), 'Alguien del equipo'), e.created_at
    from email_events e
    join email_thread_state st on st.account_id = e.account_id and st.gmail_thread_id = e.gmail_thread_id
    join email_threads t on t.account_id = e.account_id and t.gmail_thread_id = e.gmail_thread_id
    left join profiles p on p.id = e.actor
   where e.company_id = p_company
     and p_company = any (app.current_email_company_ids())
     and app.puede_ver_cuenta_email(e.account_id)
     and e.action = 'asignado'
     and (e.detalle ->> 'assigned_to')::uuid = auth.uid()
     and e.actor is distinct from auth.uid()
     and st.assigned_to = auth.uid()
     and st.deleted_at is null
     and e.created_at > now() - interval '7 days'
     and not exists (select 1 from email_thread_reads r
                      where r.account_id = e.account_id and r.gmail_thread_id = e.gmail_thread_id
                        and r.user_id = auth.uid() and r.last_read_at >= e.created_at)
   order by t.id, e.created_at desc;
$$;
revoke execute on function public.email_asignaciones_para_mi(uuid) from anon, public;
grant execute on function public.email_asignaciones_para_mi(uuid) to authenticated, service_role;
