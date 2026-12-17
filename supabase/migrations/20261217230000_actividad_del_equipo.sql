-- Actividad del equipo (2026-12-17).
--
-- «Cada usuario tiene que saber qué hizo el otro»: una sola línea de tiempo con
-- lo que hace la gente, en vez de los registros sueltos que ya había (ventas,
-- compras, catálogo, correo, Asistente), que nadie podía ver juntos.
--
-- Cómo se llena:
--   · Disparadores AFTER sobre los documentos y sus renglones, clientes,
--     proveedores y productos. Registran SÓLO lo que hace una persona
--     (`auth.uid()` presente): la sincronización con STEL, los cron y los
--     scripts corren sin usuario y no ensucian la línea de tiempo.
--   · Lo que pasa en la casilla COMPARTIDA (asignar, cambiar estado, contestar)
--     se copia de `email_events`. Las casillas con dueño son privadas
--     (`app.cuentas_email_visibles`) y NO entran.
--   · Lo que hace el Asistente queda a nombre de quien se lo pidió, marcado
--     con origen «asistente» (la Edge Function manda la cabecera `x-origen`).
--
-- Para que no sea ruido: las ediciones seguidas de la misma persona sobre el
-- mismo documento (autoguardado, renglón por renglón) se juntan en una sola
-- fila durante 15 minutos. Un cambio de estado o un borrado van siempre en su
-- propia fila. Y el disparador NUNCA hace fallar la operación: si algo sale
-- mal, se pierde la anotación, no la cotización.

create table if not exists public.team_activity (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  actor_id    uuid references auth.users(id) on delete set null,
  origen      text not null default 'pantalla' check (origen in ('pantalla', 'asistente', 'agente')),
  area        text not null,
  entidad     text not null,
  entidad_id  uuid,
  etiqueta    text,
  accion      text not null,
  detalle     jsonb not null default '{}'::jsonb,
  veces       integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.team_activity is
  'Actividad del equipo (2026-12-17): quién hizo qué, sobre qué documento y cuándo. La llenan disparadores; nadie escribe a mano.';

create index if not exists team_activity_empresa_idx on public.team_activity (company_id, updated_at desc);
create index if not exists team_activity_actor_idx on public.team_activity (company_id, actor_id, updated_at desc);
create index if not exists team_activity_entidad_idx on public.team_activity (entidad_id, updated_at desc) where entidad_id is not null;

alter table public.team_activity enable row level security;

drop policy if exists team_activity_select on public.team_activity;
create policy team_activity_select on public.team_activity
  for select to authenticated
  using (company_id in (select unnest(app.current_writer_company_ids())));
-- Sin políticas de escritura: sólo los disparadores (security definer) escriben.

revoke insert, update, delete on public.team_activity from anon, authenticated;
grant select on public.team_activity to authenticated;

-- Tiempo real: la pantalla se actualiza sola.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_activity') then
    alter publication supabase_realtime add table public.team_activity;
  end if;
end $$;

-- ── Quién lo hizo y desde dónde ─────────────────────────────────────────────
create or replace function app.origen_actividad()
returns text
language plpgsql stable
set search_path to 'pg_temp'
as $$
declare
  v text;
begin
  v := lower(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-origen', ''));
  return case when v in ('asistente', 'agente') then v else 'pantalla' end;
exception when others then
  return 'pantalla';
end $$;

-- ── Anotar (con la regla de juntar ediciones) ───────────────────────────────
create or replace function app.anotar_actividad(
  p_company uuid, p_area text, p_entidad text, p_entidad_id uuid,
  p_etiqueta text, p_accion text, p_detalle jsonb default '{}'::jsonb)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid  uuid := auth.uid();
  v_id   bigint;
  v_ids  jsonb;
begin
  if v_uid is null or p_company is null then
    return;
  end if;

  if p_accion = 'edito' then
    -- La misma persona, el mismo documento, hace menos de 15 minutos: se suma.
    if p_entidad_id is not null then
      select id into v_id from team_activity
       where company_id = p_company and actor_id = v_uid and entidad = p_entidad
         and entidad_id = p_entidad_id and accion in ('creo', 'edito')
         and updated_at > now() - interval '15 minutes'
       order by id desc limit 1;
    end if;

    if v_id is not null then
      update team_activity
         set updated_at = now(),
             veces = veces + 1,
             etiqueta = coalesce(p_etiqueta, etiqueta),
             detalle = jsonb_set(detalle, '{campos}',
                         (select coalesce(jsonb_agg(distinct c), '[]'::jsonb)
                            from (select jsonb_array_elements_text(coalesce(detalle -> 'campos', '[]'::jsonb)) c
                                  union
                                  select jsonb_array_elements_text(coalesce(p_detalle -> 'campos', '[]'::jsonb))) x))
       where id = v_id;
      return;
    end if;

    -- Productos: una edición masiva (muchos productos en pocos minutos) es UNA fila.
    if p_entidad = 'producto' then
      select id, coalesce(detalle -> 'ids', '[]'::jsonb) into v_id, v_ids from team_activity
       where company_id = p_company and actor_id = v_uid and entidad = 'producto'
         and accion = 'edito' and updated_at > now() - interval '3 minutes'
       order by id desc limit 1;
      if v_id is not null then
        update team_activity
           set updated_at = now(),
               veces = veces + 1,
               entidad_id = null,
               etiqueta = null,
               detalle = detalle || jsonb_build_object(
                 'ids', case when jsonb_array_length(v_ids) < 50 and not v_ids ? p_entidad_id::text
                             then v_ids || to_jsonb(p_entidad_id::text) else v_ids end,
                 'cantidad', coalesce((detalle ->> 'cantidad')::int, 1)
                             + case when v_ids ? p_entidad_id::text then 0 else 1 end)
         where id = v_id;
        return;
      end if;
      p_detalle := p_detalle || jsonb_build_object('ids', jsonb_build_array(p_entidad_id::text), 'cantidad', 1);
    end if;
  end if;

  insert into team_activity (company_id, actor_id, origen, area, entidad, entidad_id, etiqueta, accion, detalle)
  values (p_company, v_uid, app.origen_actividad(), p_area, p_entidad, p_entidad_id, p_etiqueta, p_accion,
          coalesce(p_detalle, '{}'::jsonb));
end $$;
revoke execute on function app.anotar_actividad(uuid, text, text, uuid, text, text, jsonb) from public, anon, authenticated;

-- ── Cómo se llama una fila, para leerla ─────────────────────────────────────
create or replace function app.etiqueta_actividad(p_fila jsonb)
returns text
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_quien text;
begin
  if p_fila ? 'customer_id' and p_fila ->> 'customer_id' is not null then
    select coalesce(nullif(btrim(trade_name), ''), legal_name) into v_quien
      from customers where id = (p_fila ->> 'customer_id')::uuid;
  elsif p_fila ? 'supplier_id' and p_fila ->> 'supplier_id' is not null then
    select coalesce(nullif(btrim(trade_name), ''), legal_name) into v_quien
      from suppliers where id = (p_fila ->> 'supplier_id')::uuid;
  end if;
  return nullif(concat_ws(' · ',
    coalesce(nullif(p_fila ->> 'number', ''), nullif(p_fila ->> 'sku', '')),
    coalesce(v_quien, nullif(btrim(p_fila ->> 'trade_name'), ''), nullif(p_fila ->> 'legal_name', ''),
             nullif(p_fila ->> 'name', ''))), '');
exception when others then
  return null;
end $$;
revoke execute on function app.etiqueta_actividad(jsonb) from public, anon, authenticated;

-- ── El disparador de los documentos y fichas ────────────────────────────────
-- TG_ARGV: [0] área, [1] entidad.
create or replace function app.registrar_actividad()
returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_nuevo jsonb;
  v_viejo jsonb;
  v_fila  jsonb;
  v_accion text;
  v_detalle jsonb := '{}'::jsonb;
  v_campos jsonb;
  v_ruido constant text[] := array['updated_at', 'updated_by', 'created_at', 'created_by', 'search_vector',
    'fts', 'descripcion_concatenada', 'last_synced_at', 'synced_at', 'version', 'lock_version'];
begin
  if auth.uid() is null then
    return null;
  end if;

  v_nuevo := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_viejo := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_fila := coalesce(v_nuevo, v_viejo);

  if tg_op = 'INSERT' then
    v_accion := 'creo';
  elsif tg_op = 'DELETE' then
    v_accion := 'borro';
  elsif v_viejo ->> 'deleted_at' is null and v_nuevo ->> 'deleted_at' is not null then
    v_accion := 'borro';
  elsif v_viejo ->> 'deleted_at' is not null and v_nuevo ->> 'deleted_at' is null then
    v_accion := 'restauro';
  elsif v_nuevo ? 'status' and (v_viejo ->> 'status') is distinct from (v_nuevo ->> 'status') then
    v_accion := 'cambio_estado';
    v_detalle := jsonb_build_object('de', v_viejo ->> 'status', 'a', v_nuevo ->> 'status');
  else
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_campos
      from jsonb_object_keys(v_nuevo) k
     where k <> all (v_ruido) and k not like '%\_tsv' and (v_nuevo -> k) is distinct from (v_viejo -> k);
    if jsonb_array_length(v_campos) = 0 then
      return null;  -- Nada cambió de verdad (sólo la fecha de actualización).
    end if;
    v_accion := 'edito';
    v_detalle := jsonb_build_object('campos', v_campos);
  end if;

  perform app.anotar_actividad((v_fila ->> 'company_id')::uuid, tg_argv[0], tg_argv[1],
                               (v_fila ->> 'id')::uuid, app.etiqueta_actividad(v_fila), v_accion, v_detalle);
  return null;
exception when others then
  return null;  -- La anotación nunca frena la operación.
end $$;
revoke execute on function app.registrar_actividad() from public, anon, authenticated;

-- ── El de los renglones: cuenta como editar el documento ────────────────────
-- TG_ARGV: [0] área, [1] entidad, [2] tabla del documento, [3] columna que lo apunta.
create or replace function app.registrar_actividad_renglon()
returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_fila   jsonb;
  v_padre  uuid;
  v_doc    jsonb;
begin
  if auth.uid() is null then
    return null;
  end if;
  v_fila := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_padre := (v_fila ->> tg_argv[3])::uuid;
  if v_padre is null then
    return null;
  end if;
  execute format('select to_jsonb(d) from public.%I d where d.id = $1', tg_argv[2]) into v_doc using v_padre;
  if v_doc is null then
    return null;  -- El documento se está borrando entero: eso ya lo anota su propio disparador.
  end if;
  perform app.anotar_actividad((v_fila ->> 'company_id')::uuid, tg_argv[0], tg_argv[1], v_padre,
                               app.etiqueta_actividad(v_doc), 'edito', jsonb_build_object('campos', jsonb_build_array('renglones')));
  return null;
exception when others then
  return null;
end $$;
revoke execute on function app.registrar_actividad_renglon() from public, anon, authenticated;

-- ── Dónde se engancha ───────────────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in select * from (values
      ('sales_quotes',      'ventas',   'cotizacion'),
      ('sales_orders',      'ventas',   'pedido'),
      ('deliveries',        'ventas',   'nota_entrega'),
      ('sales_invoices',    'ventas',   'factura'),
      ('customers',         'clientes', 'cliente'),
      ('purchase_orders',   'compras',  'pedido_compra'),
      ('goods_receipts',    'compras',  'recepcion'),
      ('supplier_invoices', 'compras',  'factura_proveedor'),
      ('suppliers',         'compras',  'proveedor'),
      ('products',          'catalogo', 'producto')
    ) as t(tabla, area, entidad)
  loop
    execute format('drop trigger if exists zzz_actividad on public.%I', r.tabla);
    execute format('create trigger zzz_actividad after insert or update or delete on public.%I
                    for each row execute function app.registrar_actividad(%L, %L)', r.tabla, r.area, r.entidad);
  end loop;

  for r in select * from (values
      ('sales_quote_lines',      'ventas',  'cotizacion',        'sales_quotes',      'quote_id'),
      ('sales_order_lines',      'ventas',  'pedido',            'sales_orders',      'order_id'),
      ('delivery_lines',         'ventas',  'nota_entrega',      'deliveries',        'delivery_id'),
      ('sales_invoice_lines',    'ventas',  'factura',           'sales_invoices',    'invoice_id'),
      ('purchase_order_lines',   'compras', 'pedido_compra',     'purchase_orders',   'purchase_order_id'),
      ('goods_receipt_lines',    'compras', 'recepcion',         'goods_receipts',    'goods_receipt_id'),
      ('supplier_invoice_lines', 'compras', 'factura_proveedor', 'supplier_invoices', 'supplier_invoice_id')
    ) as t(tabla, area, entidad, padre, columna)
  loop
    execute format('drop trigger if exists zzz_actividad on public.%I', r.tabla);
    execute format('create trigger zzz_actividad after insert or update or delete on public.%I
                    for each row execute function app.registrar_actividad_renglon(%L, %L, %L, %L)',
                   r.tabla, r.area, r.entidad, r.padre, r.columna);
  end loop;
end $$;

-- ── El correo de la casilla compartida ──────────────────────────────────────
create or replace function app.registrar_actividad_correo()
returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_hilo record;
  v_accion text;
begin
  if new.actor is null or auth.uid() is null or new.actor <> auth.uid() then
    return null;
  end if;
  -- Casilla con dueño = privada: no entra.
  if exists (select 1 from email_accounts a where a.id = new.account_id and a.owner_user_id is not null) then
    return null;
  end if;
  v_accion := case new.action
    when 'asignado'          then 'asigno'
    when 'estado_cambiado'   then 'cambio_estado'
    when 'respuesta_enviada' then 'respondio'
    when 'email_enviado'     then 'envio'
    when 'hilo_eliminado'    then 'borro'
    when 'hilo_restaurado'   then 'restauro'
    when 'cliente_vinculado' then 'vinculo_cliente'
    else null end;
  if v_accion is null then
    return null;
  end if;
  select t.id, t.subject into v_hilo from email_threads t
   where t.account_id = new.account_id and t.gmail_thread_id = new.gmail_thread_id;

  perform app.anotar_actividad(new.company_id, 'correo', 'correo', v_hilo.id, nullif(v_hilo.subject, ''), v_accion,
    case v_accion
      when 'asigno' then jsonb_build_object('a', (select coalesce(nullif(btrim(p.full_name), ''), 'alguien')
                                                    from profiles p where p.id = (new.detalle ->> 'assigned_to')::uuid),
                                            'libero', coalesce((new.detalle ->> 'desasignado')::boolean, false))
      when 'cambio_estado' then jsonb_build_object('de', new.detalle ->> 'anterior', 'a', new.detalle ->> 'workflow_status')
      else '{}'::jsonb end);
  return null;
exception when others then
  return null;
end $$;
revoke execute on function app.registrar_actividad_correo() from public, anon, authenticated;

drop trigger if exists zzz_actividad on public.email_events;
create trigger zzz_actividad after insert on public.email_events
  for each row execute function app.registrar_actividad_correo();

-- ── Leer la actividad ───────────────────────────────────────────────────────
-- Corre con los permisos de quien pregunta (RLS de team_activity). Paginado
-- hacia atrás por id.
create or replace function public.actividad_equipo(
  p_company uuid, p_persona uuid default null, p_area text default null,
  p_desde timestamptz default null, p_hasta timestamptz default null,
  p_entidad_id uuid default null, p_antes bigint default null, p_limite integer default 50)
returns table (id bigint, actor_id uuid, actor text, origen text, area text, entidad text, entidad_id uuid,
               etiqueta text, accion text, detalle jsonb, veces integer, created_at timestamptz, updated_at timestamptz)
language sql stable
set search_path to 'public', 'pg_temp'
as $$
  select a.id, a.actor_id, coalesce(nullif(btrim(p.full_name), ''), 'Alguien del equipo'),
         a.origen, a.area, a.entidad, a.entidad_id, a.etiqueta, a.accion, a.detalle, a.veces, a.created_at, a.updated_at
    from team_activity a
    left join profiles p on p.id = a.actor_id
   where a.company_id = p_company
     and (p_persona is null or a.actor_id = p_persona)
     and (p_area is null or a.area = p_area)
     and (p_desde is null or a.updated_at >= p_desde)
     and (p_hasta is null or a.updated_at < p_hasta)
     and (p_entidad_id is null or a.entidad_id = p_entidad_id)
     and (p_antes is null or a.id < p_antes)
   order by a.id desc
   limit least(greatest(coalesce(p_limite, 50), 1), 200);
$$;
revoke execute on function public.actividad_equipo(uuid, uuid, text, timestamptz, timestamptz, uuid, bigint, integer) from anon, public;
grant execute on function public.actividad_equipo(uuid, uuid, text, timestamptz, timestamptz, uuid, bigint, integer) to authenticated, service_role;

-- La gente del equipo, para el filtro «Persona».
create or replace function public.equipo_de_la_empresa(p_company uuid)
returns table (user_id uuid, nombre text)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select m.user_id, coalesce(nullif(btrim(p.full_name), ''), 'Usuario sin nombre')
    from company_memberships m
    left join profiles p on p.id = m.user_id
   where m.company_id = p_company
     and p_company in (select unnest(app.current_writer_company_ids()))
     and m.status = 'active'
     and m.role in ('admin', 'employee')
   order by 2;
$$;
revoke execute on function public.equipo_de_la_empresa(uuid) from anon, public;
grant execute on function public.equipo_de_la_empresa(uuid) to authenticated, service_role;

-- ── El Asistente: «¿qué hizo Juan hoy?» ─────────────────────────────────────
-- p_persona: nombre (o «yo»); p_cuando: 'hoy', 'ayer', 'semana' o una fecha
-- AAAA-MM-DD; p_documento: un número (COV-0123) para ver quién lo tocó.
create or replace function public.asistente_actividad(
  p_company uuid, p_persona text default null, p_cuando text default 'hoy', p_documento text default null)
returns jsonb
language plpgsql stable
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_txt   text := lower(btrim(coalesce(p_persona, '')));
  v_user  uuid;
  v_n     int;
  v_cands jsonb;
  v_hoy   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_desde timestamptz;
  v_hasta timestamptz;
  v_filas jsonb;
  v_doc   text := nullif(btrim(coalesce(p_documento, '')), '');
begin
  if v_txt in ('yo', 'mi', 'mí', 'me') then
    v_user := auth.uid();
  elsif v_txt <> '' then
    select count(*), jsonb_agg(e.nombre order by e.nombre) into v_n, v_cands
      from public.equipo_de_la_empresa(p_company) e where lower(e.nombre) like '%' || v_txt || '%';
    if v_n = 0 then
      return jsonb_build_object('error', 'No hay nadie del equipo que se llame «' || btrim(p_persona) || '».',
        'equipo', (select jsonb_agg(e.nombre order by e.nombre) from public.equipo_de_la_empresa(p_company) e));
    elsif v_n > 1 then
      return jsonb_build_object('error', 'Hay más de una persona que coincide: preguntá cuál.', 'candidatos', v_cands);
    end if;
    select e.user_id into v_user from public.equipo_de_la_empresa(p_company) e where lower(e.nombre) like '%' || v_txt || '%';
  end if;

  case lower(coalesce(nullif(btrim(p_cuando), ''), 'hoy'))
    when 'hoy'    then v_desde := v_hoy::timestamp at time zone 'America/Argentina/Buenos_Aires';
    when 'ayer'   then v_desde := (v_hoy - 1)::timestamp at time zone 'America/Argentina/Buenos_Aires';
                       v_hasta := v_hoy::timestamp at time zone 'America/Argentina/Buenos_Aires';
    when 'semana' then v_desde := (v_hoy - 7)::timestamp at time zone 'America/Argentina/Buenos_Aires';
    when 'todo'   then v_desde := null;
    else
      begin
        v_desde := (btrim(p_cuando))::date::timestamp at time zone 'America/Argentina/Buenos_Aires';
        v_hasta := v_desde + interval '1 day';
      exception when others then
        return jsonb_build_object('error', 'No entendí la fecha: usá hoy, ayer, semana o AAAA-MM-DD.');
      end;
  end case;
  if v_doc is not null then
    v_desde := null; v_hasta := null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'quien', x.actor, 'que', x.accion, 'sobre', x.entidad, 'documento', x.etiqueta,
           'con_asistente', x.origen <> 'pantalla', 'veces', x.veces, 'detalle', x.detalle,
           'cuando', to_char(x.updated_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'),
           'id', x.entidad_id) order by x.id desc), '[]'::jsonb)
    into v_filas
    from public.actividad_equipo(p_company, v_user, null, v_desde, v_hasta, null, null, 200) x
   where v_doc is null or x.etiqueta ilike '%' || v_doc || '%';

  return jsonb_build_object('total', jsonb_array_length(v_filas), 'actividad', v_filas,
    'nota', 'Sólo figura lo que hizo una persona en el ERP (o el Asistente a su pedido). La sincronización con STEL y las casillas de correo privadas no entran.');
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $$;
revoke execute on function public.asistente_actividad(uuid, text, text, text) from anon, public;
grant execute on function public.asistente_actividad(uuid, text, text, text) to authenticated, service_role;

-- ── Quién está ahora: presencia por canal privado de Realtime ───────────────
-- Canal `equipo:<company_id>`: sólo entra la gente de esa empresa.
drop policy if exists equipo_presencia_leer on realtime.messages;
create policy equipo_presencia_leer on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('presence', 'broadcast')
    and split_part(realtime.topic(), ':', 1) = 'equipo'
    and split_part(realtime.topic(), ':', 2) in (select unnest(app.current_writer_company_ids())::text)
  );
drop policy if exists equipo_presencia_escribir on realtime.messages;
create policy equipo_presencia_escribir on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension in ('presence', 'broadcast')
    and split_part(realtime.topic(), ':', 1) = 'equipo'
    and split_part(realtime.topic(), ':', 2) in (select unnest(app.current_writer_company_ids())::text)
  );

-- ── Para no arrancar en blanco: lo creado en el ERP en los últimos 30 días ──
-- Sólo documentos y fichas con autor (`created_by`), que son los nacidos en el
-- ERP; lo importado de STEL no tiene autor y no entra.
insert into public.team_activity (company_id, actor_id, origen, area, entidad, entidad_id, etiqueta, accion, created_at, updated_at)
select x.company_id, x.created_by, 'pantalla', x.area, x.entidad, x.id, app.etiqueta_actividad(x.fila), 'creo', x.created_at, x.created_at
  from (
    select company_id, created_by, 'ventas' area, 'cotizacion' entidad, id, to_jsonb(t) fila, created_at from sales_quotes t
    union all select company_id, created_by, 'ventas', 'pedido', id, to_jsonb(t), created_at from sales_orders t
    union all select company_id, created_by, 'ventas', 'nota_entrega', id, to_jsonb(t), created_at from deliveries t
    union all select company_id, created_by, 'ventas', 'factura', id, to_jsonb(t), created_at from sales_invoices t
    union all select company_id, created_by, 'clientes', 'cliente', id, to_jsonb(t), created_at from customers t
    union all select company_id, created_by, 'compras', 'pedido_compra', id, to_jsonb(t), created_at from purchase_orders t
    union all select company_id, created_by, 'compras', 'recepcion', id, to_jsonb(t), created_at from goods_receipts t
    union all select company_id, created_by, 'compras', 'factura_proveedor', id, to_jsonb(t), created_at from supplier_invoices t
    union all select company_id, created_by, 'compras', 'proveedor', id, to_jsonb(t), created_at from suppliers t
  ) x
 where x.created_by is not null
   and x.created_at > now() - interval '30 days'
   and not exists (select 1 from public.team_activity a where a.entidad_id = x.id and a.accion = 'creo');
