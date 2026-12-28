-- Lo que se le pide al Asistente y lo que contesta (2026-12-28).
--
-- `agente_registro` ya guardaba cada herramienta que se usó, pero no POR QUÉ:
-- qué dijo la persona ni qué se le contestó. Sin eso no hay trazabilidad para
-- una persona ni contexto para otra IA que siga el trabajo.
--
-- Un TURNO es un pedido con su respuesta. Los turnos de una misma charla
-- comparten `conversacion_id`, y cada acción de `agente_registro` queda atada
-- a su turno.
--
-- LAS CASILLAS PERSONALES SIGUEN SIENDO PRIVADAS. Si para contestar se usó el
-- correo y la persona tiene casilla propia, la respuesta puede traer mails que
-- ni un administrador ve. Esa respuesta —y las que siguen en la misma charla,
-- que pueden repetirla— sólo la lee su dueño. Por eso la tabla no se lee
-- directo: se lee por `asistente_historial`, que la tapa.

create table public.asistente_turnos (
  id uuid primary key,
  conversacion_id uuid not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  pregunta text not null,
  -- El nombre del documento adjunto. Su contenido no se guarda.
  adjunto text,
  -- La pantalla que tenía adelante.
  pantalla text,
  respuesta text,
  estado text not null default 'en_curso' check (estado in ('en_curso', 'ok', 'error')),
  error text,
  proveedor text,
  llamadas integer,
  privado boolean not null default false,
  created_at timestamptz not null default now(),
  terminado_at timestamptz
);

create index asistente_turnos_empresa_fecha on public.asistente_turnos (company_id, created_at desc);
create index asistente_turnos_persona_fecha on public.asistente_turnos (user_id, created_at desc);
create index asistente_turnos_conversacion on public.asistente_turnos (conversacion_id, created_at);

-- Sin políticas ni permisos: sólo se llega por las funciones de abajo.
alter table public.asistente_turnos enable row level security;
revoke all on public.asistente_turnos from public, anon, authenticated;

-- A qué turno pertenece cada acción. Sin clave foránea a propósito: el turno
-- se anota sin demorar la respuesta, y una acción no puede perderse porque su
-- turno todavía no llegó.
alter table public.agente_registro add column turno_id uuid;
create index agente_registro_turno on public.agente_registro (turno_id) where turno_id is not null;

-- La firma cambia: se borra la vieja, o quedarían dos y la llamada sería
-- ambigua. Quien llama sin `p_turno` (erp-api, erp-mcp) sigue igual.
drop function public.agente_registrar(uuid, text, text, jsonb, boolean, text, integer, bigint);

create function public.agente_registrar(
  p_company uuid,
  p_origen text,
  p_herramienta text,
  p_argumentos jsonb,
  p_ok boolean,
  p_error text default null,
  p_ms integer default null,
  p_aprobacion bigint default null,
  p_turno uuid default null
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso';
  end if;
  insert into agente_registro (company_id, user_id, origen, herramienta, argumentos, ok, error, ms, aprobacion_id, turno_id)
  values (p_company, auth.uid(), p_origen, p_herramienta, coalesce(p_argumentos, '{}'::jsonb),
          p_ok, left(p_error, 2000), p_ms, p_aprobacion, p_turno);
end;
$$;

create function public.asistente_turno_abrir(
  p_id uuid,
  p_company uuid,
  p_conversacion uuid,
  p_pregunta text,
  p_adjunto text default null,
  p_pantalla text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or p_company is null or not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso';
  end if;
  insert into asistente_turnos (id, conversacion_id, company_id, user_id, pregunta, adjunto, pantalla)
  values (p_id, p_conversacion, p_company, auth.uid(), left(p_pregunta, 20000), left(p_adjunto, 300), left(p_pantalla, 200));
end;
$$;

-- Se cierra UNA vez y sólo lo cierra su dueño: después no se toca más.
create function public.asistente_turno_cerrar(
  p_id uuid,
  p_ok boolean,
  p_respuesta text default null,
  p_error text default null,
  p_proveedor text default null,
  p_llamadas integer default null,
  p_correo boolean default false
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update asistente_turnos t
     set estado = case when p_ok then 'ok' else 'error' end,
         respuesta = left(p_respuesta, 40000),
         error = left(p_error, 2000),
         proveedor = left(p_proveedor, 60),
         llamadas = p_llamadas,
         privado = coalesce(p_correo, false)
                   and exists (select 1 from email_accounts a where a.owner_user_id = auth.uid()),
         terminado_at = now()
   where t.id = p_id and t.user_id = auth.uid() and t.estado = 'en_curso';
end;
$$;

-- El historial: un administrador ve el de toda la empresa; los demás, el suyo.
create function public.asistente_historial(
  p_company uuid,
  p_buscar text default null,
  p_usuario uuid default null,
  p_offset integer default 0,
  p_limite integer default 20
) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_yo uuid := auth.uid();
  v_admin boolean;
  v_patron text := '%' || replace(replace(replace(btrim(p_buscar), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_total bigint;
  v_filas jsonb;
begin
  if v_yo is null or p_company is null or not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso';
  end if;
  v_admin := coalesce(app.is_admin(p_company), false);

  with visibles as materialized (
    select t.*,
           -- Tapada: no es mía, y en esta charla ya se había leído correo personal.
           (t.user_id <> v_yo and exists (
              select 1 from asistente_turnos a
               where a.conversacion_id = t.conversacion_id and a.user_id = t.user_id
                 and a.privado and a.created_at <= t.created_at)) as tapada
      from asistente_turnos t
     where t.company_id = p_company
       and (v_admin or t.user_id = v_yo)
       and (p_usuario is null or t.user_id = p_usuario)
  ), hallados as materialized (
    select * from visibles v
     where v_patron is null or v_patron = '%%'
        or v.pregunta ilike v_patron
        -- Lo tapado tampoco se encuentra: si no, buscando se adivina.
        or (not v.tapada and v.respuesta ilike v_patron)
  ), pagina as (
    select * from hallados order by created_at desc, id
     limit least(greatest(coalesce(p_limite, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
  )
  select (select count(*) from hallados),
         (select jsonb_agg(jsonb_build_object(
            'id', p.id,
            'conversacion', p.conversacion_id,
            'usuario', p.user_id,
            'quien', pr.full_name,
            'cuando', p.created_at,
            'segundos', round(extract(epoch from p.terminado_at - p.created_at)::numeric, 1),
            'pregunta', p.pregunta,
            'adjunto', p.adjunto,
            'pantalla', p.pantalla,
            'respuesta', case when p.tapada then null else p.respuesta end,
            'tapada', p.tapada,
            -- Diez minutos sin cerrar es que se cortó: la función no vive tanto.
            'estado', case when p.estado = 'en_curso' and p.created_at < now() - interval '10 minutes'
                           then 'cortado' else p.estado end,
            'error', case when p.tapada then null else p.error end,
            'acciones', coalesce((
              select jsonb_agg(jsonb_build_object(
                       'id', r.id, 'herramienta', r.herramienta, 'ok', r.ok,
                       'error', case when p.tapada then null else r.error end,
                       'aprobacion', r.aprobacion_id, 'aprobacion_estado', ap.estado) order by r.id)
                from agente_registro r
                left join agente_aprobaciones ap on ap.id = r.aprobacion_id
               where r.turno_id = p.id and r.user_id = p.user_id and r.company_id = p.company_id), '[]'::jsonb)
          ) order by p.created_at desc, p.id)
            from pagina p left join profiles pr on pr.id = p.user_id)
    into v_total, v_filas;

  return jsonb_build_object('total', v_total, 'filas', coalesce(v_filas, '[]'::jsonb));
end;
$$;

revoke all on function public.agente_registrar(uuid, text, text, jsonb, boolean, text, integer, bigint, uuid) from public, anon;
revoke all on function public.asistente_turno_abrir(uuid, uuid, uuid, text, text, text) from public, anon;
revoke all on function public.asistente_turno_cerrar(uuid, boolean, text, text, text, integer, boolean) from public, anon;
revoke all on function public.asistente_historial(uuid, text, uuid, integer, integer) from public, anon;

grant execute on function public.agente_registrar(uuid, text, text, jsonb, boolean, text, integer, bigint, uuid) to authenticated;
grant execute on function public.asistente_turno_abrir(uuid, uuid, uuid, text, text, text) to authenticated;
grant execute on function public.asistente_turno_cerrar(uuid, boolean, text, text, text, integer, boolean) to authenticated;
grant execute on function public.asistente_historial(uuid, text, uuid, integer, integer) to authenticated;
