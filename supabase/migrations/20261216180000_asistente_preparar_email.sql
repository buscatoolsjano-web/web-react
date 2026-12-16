-- Un mail libre desde el Asistente (2026-12-16).
--
-- Igual que `asistente_preparar_envio`, la base ARMA el correo y el ejecutor
-- lo manda por la API de correo del ERP con la sesión de quien lo pide. Acá:
--   · se validan los destinatarios (formato, sin repetidos, hasta 20 en total);
--   · se elige la cuenta de la empresa con la misma regla que los documentos;
--   · se agrega la firma: el nombre de quien lo pide y la empresa. El agente
--     cierra con un saludo y no pone nombre, así no sale firmado dos veces ni
--     con un nombre inventado.
-- No manda nada: devuelve el pedido de envío, o un `error` para el agente.

create or replace function public.asistente_preparar_email(
  p_company uuid,
  p_para text,
  p_asunto text,
  p_texto text,
  p_cc text default null
) returns jsonb
language plpgsql
stable
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_re constant text := '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$';
  v_para text[]; v_cc text[]; v_malos text[];
  v_cuenta record; v_nombre text; v_empresa text;
  v_asunto text := btrim(coalesce(p_asunto, ''));
  v_texto text := btrim(coalesce(p_texto, ''));
begin
  if v_asunto = '' then
    return jsonb_build_object('error', 'Falta el asunto.');
  end if;
  if v_texto = '' then
    return jsonb_build_object('error', 'Falta el texto del correo.');
  end if;
  if length(v_asunto) > 200 then
    return jsonb_build_object('error', 'El asunto es demasiado largo (máximo 200 caracteres).');
  end if;
  if length(v_texto) > 20000 then
    return jsonb_build_object('error', 'El texto es demasiado largo (máximo 20.000 caracteres).');
  end if;

  select array_agg(distinct x) into v_para
    from unnest(regexp_split_to_array(lower(coalesce(p_para, '')), '[,;\s]+')) x where x <> '';
  select array_agg(distinct x) into v_cc
    from unnest(regexp_split_to_array(lower(coalesce(p_cc, '')), '[,;\s]+')) x where x <> '';
  v_cc := array(select x from unnest(coalesce(v_cc, '{}')) x where not x = any(coalesce(v_para, '{}')));

  if coalesce(array_length(v_para, 1), 0) = 0 then
    return jsonb_build_object('error', 'Falta a quién mandarlo («para»).');
  end if;
  select array_agg(x) into v_malos
    from unnest(v_para || v_cc) x where x !~ v_re;
  if v_malos is not null then
    return jsonb_build_object('error', 'Estas direcciones no son válidas: ' || array_to_string(v_malos, ', ') || '.');
  end if;
  if array_length(v_para, 1) + coalesce(array_length(v_cc, 1), 0) > 20 then
    return jsonb_build_object('error', 'Son demasiados destinatarios (máximo 20 entre «para» y CC).');
  end if;

  select a.id, a.email_address into v_cuenta
    from email_accounts a where a.company_id = p_company and a.active order by a.created_at limit 1;
  if v_cuenta.id is null then
    return jsonb_build_object('error', 'Esta empresa no tiene una cuenta de correo conectada en el ERP (Emails).');
  end if;

  select nullif(btrim(full_name), '') into v_nombre from profiles where id = auth.uid();
  select coalesce(nullif(btrim(name), ''), legal_name) into v_empresa from companies where id = p_company;

  -- El saludo de cierre lo escribe el agente; acá van sólo el nombre y la empresa.
  v_texto := v_texto || E'\n' || coalesce(v_nombre || E'\n', '') || coalesce(v_empresa, '');

  return jsonb_build_object(
    'desde', v_cuenta.email_address,
    'envio', jsonb_build_object(
      'account_id', v_cuenta.id,
      'para', to_jsonb(v_para),
      'cc', to_jsonb(v_cc),
      'asunto', v_asunto,
      'texto', v_texto,
      -- El mismo correo repetido el mismo día no sale dos veces.
      'client_request_id', md5(v_cuenta.id::text || array_to_string(v_para, ',') || array_to_string(v_cc, ',')
                               || v_asunto || v_texto || current_date::text)));
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $$;

revoke all on function public.asistente_preparar_email(uuid, text, text, text, text) from public, anon;
grant execute on function public.asistente_preparar_email(uuid, text, text, text, text) to authenticated;
