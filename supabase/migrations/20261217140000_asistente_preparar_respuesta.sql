-- Responder dentro del hilo desde el Asistente (2026-12-17).
--
-- La base arma la respuesta y el ejecutor la manda por la API de correo, como
-- `asistente_preparar_email`. La diferencia: acá no hay «para» ni asunto. A
-- quién se contesta y el «Re:» salen del último mensaje del hilo, que el
-- ejecutor lee de Gmail al mandar (la base no guarda los mensajes).
--
-- SECURITY INVOKER: el hilo se lee con RLS, así que una casilla personal ajena
-- no aparece (app.cuentas_email_visibles).

create function public.asistente_preparar_respuesta(
  p_company uuid,
  p_hilo uuid,
  p_texto text,
  p_todos boolean default false,
  p_cc text default null
) returns jsonb
language plpgsql
stable
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_re constant text := '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$';
  v_hilo record;
  v_cc text[]; v_malos text[];
  v_nombre text; v_empresa text;
  v_texto text := btrim(coalesce(p_texto, ''));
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

  select nullif(btrim(full_name), '') into v_nombre from profiles where id = auth.uid();
  select coalesce(nullif(btrim(name), ''), legal_name) into v_empresa from companies where id = p_company;
  v_texto := v_texto || E'\n' || coalesce(v_nombre || E'\n', '') || coalesce(v_empresa, '');

  return jsonb_build_object(
    'desde', v_hilo.email_address,
    'conversacion', v_hilo.subject,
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
end $$;

revoke all on function public.asistente_preparar_respuesta(uuid, uuid, text, boolean, text) from public, anon;
grant execute on function public.asistente_preparar_respuesta(uuid, uuid, text, boolean, text) to authenticated;
