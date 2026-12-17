-- El chat del equipo, en tiempo real (2026-12-18).
--
-- «Que todo se mande en tiempo real y se mejore la comunicación entre los
-- usuarios». Cinco piezas, todas sobre el chat que ya había:
--
-- 1. El grupo «Equipo»: una conversación por empresa con toda la gente de
--    adentro. Las conversaciones pasan a tener tipo (directo, grupo, equipo):
--    hasta ahora «directo» era «tiene exactamente dos personas», y en una
--    empresa de dos el grupo se habría confundido con el directo.
-- 2. Los tildes de leído: chat_participantes entra a Realtime, así quien
--    escribió ve al instante cuándo el otro lo leyó (leido_hasta ya existía).
-- 3. «Escribiendo…» y «en línea» sin latidos: canales privados de Realtime.
--    Las políticas de abajo dicen quién entra a cada uno.
-- 4. Los números de documento de un mensaje («mirá la COV00011») se vuelven
--    enlaces: una consulta que respeta la RLS de quien lee.
-- 5. El Asistente manda mensajes por el chat a pedido («avisale a Juan que…»),
--    a nombre de quien se lo pidió y marcado como enviado con el Asistente.

-- ── 1. Tipos de conversación y el grupo «Equipo» ──────────────────────────────

alter table public.chat_conversaciones
  add column if not exists tipo text not null default 'directo',
  add column if not exists nombre text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chat_conversaciones_tipo_check') then
    alter table public.chat_conversaciones
      add constraint chat_conversaciones_tipo_check check (tipo in ('directo', 'grupo', 'equipo'));
  end if;
end $$;

-- Lo que ya había con otra cantidad de personas que dos era un grupo.
update public.chat_conversaciones k
   set tipo = 'grupo'
 where k.tipo = 'directo'
   and (select count(*) from public.chat_participantes x where x.conversacion_id = k.id) <> 2;

-- Uno solo por empresa.
create unique index if not exists chat_conversaciones_un_equipo
  on public.chat_conversaciones (company_id) where tipo = 'equipo';

-- Quién cuenta como «de adentro» para el chat: lo mismo que usuarios_para_chat.
create or replace function app.es_rol_de_chat(p_role text)
returns boolean
language sql immutable
as $$ select p_role in ('admin', 'employee', 'salesperson', 'technician') $$;

/*
 * Pone a la gente de adentro en el grupo «Equipo» de la empresa y saca a quien
 * ya no está. Lo crea si hay al menos dos personas. Idempotente: lo llaman la
 * migración y el disparador de membresías.
 */
create or replace function app.sincronizar_chat_equipo(p_company uuid)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_id uuid;
begin
  -- Una empresa con el chat apagado (un distribuidor) no tiene grupo.
  if not app.modulo_activo(p_company, 'chat') then
    return;
  end if;

  select id into v_id from chat_conversaciones where company_id = p_company and tipo = 'equipo';

  if v_id is null then
    if (select count(*) from company_memberships m
         where m.company_id = p_company and m.status = 'active' and app.es_rol_de_chat(m.role)) < 2 then
      return;
    end if;
    insert into chat_conversaciones (company_id, creada_por, tipo, nombre)
    values (p_company, null, 'equipo', 'Equipo')
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from chat_conversaciones where company_id = p_company and tipo = 'equipo';
    end if;
  end if;

  -- Quien entra no hereda los mensajes viejos como «sin leer»: arranca leído.
  insert into chat_participantes (conversacion_id, user_id, company_id, leido_hasta)
  select v_id, m.user_id, p_company, now()
    from company_memberships m
   where m.company_id = p_company and m.status = 'active' and app.es_rol_de_chat(m.role)
     and exists (select 1 from profiles p where p.id = m.user_id)
  on conflict do nothing;

  delete from chat_participantes x
   where x.conversacion_id = v_id
     and not exists (select 1 from company_memberships m
                      where m.company_id = p_company and m.user_id = x.user_id
                        and m.status = 'active' and app.es_rol_de_chat(m.role));
end $$;
revoke execute on function app.sincronizar_chat_equipo(uuid) from public, anon, authenticated;

create or replace function app.membresia_al_chat_equipo()
returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  perform app.sincronizar_chat_equipo(coalesce(new.company_id, old.company_id));
  return null;
exception when others then
  -- Que falle el grupo del chat nunca puede frenar dar de alta a alguien.
  return null;
end $$;
revoke execute on function app.membresia_al_chat_equipo() from public, anon, authenticated;

drop trigger if exists zzz_chat_equipo on public.company_memberships;
create trigger zzz_chat_equipo
  after insert or update of status, role or delete on public.company_memberships
  for each row execute function app.membresia_al_chat_equipo();

-- creada_por puede ser nulo: al grupo «Equipo» no lo crea nadie.
alter table public.chat_conversaciones alter column creada_por drop not null;

do $$
declare
  r record;
begin
  for r in select distinct company_id from public.company_memberships loop
    perform app.sincronizar_chat_equipo(r.company_id);
  end loop;
end $$;

-- El directo es el de tipo «directo», no «el que tiene dos personas».
create or replace function public.abrir_chat_directo(p_company uuid, p_otro uuid)
returns uuid
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_yo uuid := auth.uid();
  v_id uuid;
begin
  if p_company is null or not (p_company = any (app.current_internal_company_ids())) then
    raise exception 'No perteneces a esta empresa' using errcode = 'insufficient_privilege';
  end if;
  if p_otro is null or p_otro = v_yo then
    raise exception 'Elegi con quien queres hablar' using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from company_memberships m
     where m.company_id = p_company and m.user_id = p_otro and m.status = 'active'
       and app.es_rol_de_chat(m.role)
  ) then
    raise exception 'Esa persona no trabaja en esta empresa' using errcode = 'no_data_found';
  end if;

  select c.id into v_id
    from chat_conversaciones c
   where c.company_id = p_company
     and c.tipo = 'directo'
     and exists (select 1 from chat_participantes x where x.conversacion_id = c.id and x.user_id = v_yo)
     and exists (select 1 from chat_participantes x where x.conversacion_id = c.id and x.user_id = p_otro)
   limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into chat_conversaciones (company_id, creada_por, tipo) values (p_company, v_yo, 'directo')
  returning id into v_id;

  insert into chat_participantes (conversacion_id, user_id, company_id)
  values (v_id, v_yo, p_company), (v_id, p_otro, p_company);

  return v_id;
end $$;

create or replace function public.listar_chats(p_company uuid)
returns table(id uuid, con_quien text, con_quien_id uuid, ultimo_mensaje text, ultimo_mensaje_en timestamptz, sin_leer integer)
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if p_company is null or not (p_company = any (app.current_internal_company_ids())) then
    raise exception 'No perteneces a esta empresa' using errcode = 'insufficient_privilege';
  end if;

  return query
  with companeros as (
    select m.user_id, coalesce(p.full_name, 'Sin nombre') as nombre
      from company_memberships m
      join profiles p on p.id = m.user_id
     where m.company_id = p_company
       and m.status = 'active'
       and app.es_rol_de_chat(m.role)
       and m.user_id <> auth.uid()
  ),
  directos as (
    select c.user_id,
           (select k.id
              from chat_conversaciones k
             where k.company_id = p_company
               and k.tipo = 'directo'
               and exists (select 1 from chat_participantes x where x.conversacion_id = k.id and x.user_id = auth.uid())
               and exists (select 1 from chat_participantes x where x.conversacion_id = k.id and x.user_id = c.user_id)
             limit 1) as conversacion_id
      from companeros c
  ),
  filas_persona as (
    select k.id,
           c.nombre as con_quien,
           c.user_id as con_quien_id,
           k.ultimo_mensaje,
           k.ultimo_mensaje_en,
           coalesce((select count(*)::integer from chat_mensajes m
                      where m.conversacion_id = k.id
                        and m.autor_id <> auth.uid()
                        and m.created_at > coalesce(yo.leido_hasta, '-infinity'::timestamptz)), 0) as sin_leer,
           1 as orden
      from companeros c
      join directos d on d.user_id = c.user_id
      left join chat_conversaciones k on k.id = d.conversacion_id
      left join chat_participantes yo on yo.conversacion_id = k.id and yo.user_id = auth.uid()
  ),
  filas_grupo as (
    select k.id,
           coalesce(nullif(btrim(k.nombre), ''), (
             select string_agg(coalesce(p.full_name, 'Sin nombre'), ', ' order by p.full_name)
               from chat_participantes x join profiles p on p.id = x.user_id
              where x.conversacion_id = k.id and x.user_id <> auth.uid()
           ), 'Sin nadie') as con_quien,
           null::uuid as con_quien_id,
           k.ultimo_mensaje,
           k.ultimo_mensaje_en,
           (select count(*)::integer from chat_mensajes m
             where m.conversacion_id = k.id
               and m.autor_id <> auth.uid()
               and m.created_at > coalesce(yo.leido_hasta, '-infinity'::timestamptz)) as sin_leer,
           case when k.tipo = 'equipo' then 0 else 1 end as orden
      from chat_conversaciones k
      join chat_participantes yo on yo.conversacion_id = k.id and yo.user_id = auth.uid()
     where k.company_id = p_company
       and k.tipo <> 'directo'
  )
  select f.id, f.con_quien, f.con_quien_id, f.ultimo_mensaje, f.ultimo_mensaje_en, f.sin_leer
    from (select * from filas_persona union all select * from filas_grupo) f
   -- Lo que espera primero; después el grupo de todos; después lo más reciente.
   order by (f.sin_leer > 0) desc,
            f.orden,
            f.ultimo_mensaje_en desc nulls last,
            f.con_quien;
end $$;

-- ── 2. Tildes de leído en vivo ────────────────────────────────────────────────

do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_participantes') then
    alter publication supabase_realtime add table public.chat_participantes;
  end if;
end $$;

-- ── 5 (columna). De dónde salió cada mensaje ──────────────────────────────────

alter table public.chat_mensajes
  add column if not exists origen text not null default 'pantalla';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chat_mensajes_origen_check') then
    alter table public.chat_mensajes
      add constraint chat_mensajes_origen_check check (origen in ('pantalla', 'asistente', 'agente'));
  end if;
end $$;

create or replace function public.enviar_mensaje_chat(p_conversacion uuid, p_texto text)
returns chat_mensajes
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_texto   text := btrim(coalesce(p_texto, ''));
  v_empresa uuid;
  v_fila    chat_mensajes;
begin
  select c.company_id into v_empresa
    from chat_conversaciones c
    join chat_participantes x on x.conversacion_id = c.id and x.user_id = auth.uid()
   where c.id = p_conversacion;
  if v_empresa is null then
    raise exception 'Esa conversacion no existe o no es tuya' using errcode = 'insufficient_privilege';
  end if;
  if v_texto = '' then
    raise exception 'El mensaje esta vacio' using errcode = 'check_violation';
  end if;
  if length(v_texto) > 4000 then
    raise exception 'El mensaje no puede pasar de 4000 caracteres' using errcode = 'check_violation';
  end if;

  insert into chat_mensajes (conversacion_id, company_id, autor_id, texto, origen)
  values (p_conversacion, v_empresa, auth.uid(), v_texto, app.origen_actividad())
  returning * into v_fila;

  update chat_conversaciones
     set ultimo_mensaje_en = v_fila.created_at,
         ultimo_mensaje = left(v_texto, 200)
   where id = p_conversacion;

  update chat_participantes
     set leido_hasta = v_fila.created_at
   where conversacion_id = p_conversacion and user_id = auth.uid();

  return v_fila;
end $$;

-- ── 3. Canales privados: «en línea» y «escribiendo…» ──────────────────────────

-- La presencia del equipo pasa a ser de toda la gente de adentro (vendedores y
-- técnicos usan el chat), no sólo de quien escribe documentos.
drop policy if exists equipo_presencia_leer on realtime.messages;
create policy equipo_presencia_leer on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('presence', 'broadcast')
    and split_part(realtime.topic(), ':', 1) = 'equipo'
    and split_part(realtime.topic(), ':', 2) in (select unnest(app.current_internal_company_ids())::text)
  );
drop policy if exists equipo_presencia_escribir on realtime.messages;
create policy equipo_presencia_escribir on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension in ('presence', 'broadcast')
    and split_part(realtime.topic(), ':', 1) = 'equipo'
    and split_part(realtime.topic(), ':', 2) in (select unnest(app.current_internal_company_ids())::text)
  );

-- «Escribiendo…» va por un canal por conversación: sólo sus participantes.
drop policy if exists chat_escribiendo_leer on realtime.messages;
create policy chat_escribiendo_leer on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and split_part(realtime.topic(), ':', 1) = 'escribiendo'
    and split_part(realtime.topic(), ':', 2) in (select unnest(app.mis_conversaciones_chat())::text)
  );
drop policy if exists chat_escribiendo_escribir on realtime.messages;
create policy chat_escribiendo_escribir on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and split_part(realtime.topic(), ':', 1) = 'escribiendo'
    and split_part(realtime.topic(), ':', 2) in (select unnest(app.mis_conversaciones_chat())::text)
  );

-- ── 4. Números de documento → enlaces ─────────────────────────────────────────

-- Con la RLS de quien lee (no es security definer): si no puede ver el
-- documento, el número queda como texto.
create or replace function public.chat_documentos(p_company uuid, p_numeros text[])
returns table (numero text, entidad text, id uuid)
language sql stable
set search_path to 'public', 'pg_temp'
as $$
  with pedidos as (
    select distinct upper(btrim(n)) n from unnest(p_numeros[1:20]) n where btrim(n) <> ''
  )
  select d.number, d.entidad, d.id from (
              select number, 'cotizacion' entidad, id, company_id from sales_quotes
    union all select number, 'pedido', id, company_id from sales_orders
    union all select number, 'nota_entrega', id, company_id from deliveries
    union all select number, 'factura', id, company_id from sales_invoices
    union all select number, 'pedido_compra', id, company_id from purchase_orders
    union all select number, 'recepcion', id, company_id from goods_receipts
    union all select number, 'factura_proveedor', id, company_id from supplier_invoices
  ) d
  join pedidos p on upper(d.number) = p.n
  where d.company_id = p_company;
$$;
revoke execute on function public.chat_documentos(uuid, text[]) from anon, public;
grant execute on function public.chat_documentos(uuid, text[]) to authenticated, service_role;

-- ── 5. El Asistente manda mensajes por el chat ────────────────────────────────

create or replace function public.asistente_mandar_chat(p_company uuid, p_persona text, p_texto text)
returns jsonb
language plpgsql
set search_path to 'public', 'app', 'pg_temp'
as $$
declare
  v_txt   text := lower(btrim(coalesce(p_persona, '')));
  v_n     int;
  v_cands jsonb;
  v_otro  uuid;
  v_nombre text;
  v_conv  uuid;
begin
  if btrim(coalesce(p_texto, '')) = '' then
    return jsonb_build_object('error', 'Falta el mensaje.');
  end if;
  if v_txt = '' then
    return jsonb_build_object('error', 'Falta a quién mandárselo: el nombre de alguien del equipo, o «equipo» para el grupo de todos.');
  end if;

  if v_txt in ('equipo', 'todos', 'el equipo', 'grupo', 'todo el equipo') then
    select k.id into v_conv
      from chat_conversaciones k
      join chat_participantes yo on yo.conversacion_id = k.id and yo.user_id = auth.uid()
     where k.company_id = p_company and k.tipo = 'equipo';
    if v_conv is null then
      return jsonb_build_object('error', 'Esta empresa todavía no tiene grupo del equipo.');
    end if;
    v_nombre := 'el grupo Equipo';
  else
    select count(*), jsonb_agg(u.nombre order by u.nombre) into v_n, v_cands
      from public.usuarios_para_chat(p_company) u where lower(u.nombre) like '%' || v_txt || '%';
    if v_n = 0 then
      return jsonb_build_object('error', 'No hay nadie del equipo que se llame «' || btrim(p_persona) || '».',
        'equipo', (select jsonb_agg(u.nombre order by u.nombre) from public.usuarios_para_chat(p_company) u));
    elsif v_n > 1 then
      return jsonb_build_object('error', 'Hay más de una persona que coincide: preguntá cuál.', 'candidatos', v_cands);
    end if;
    select u.user_id, u.nombre into v_otro, v_nombre
      from public.usuarios_para_chat(p_company) u where lower(u.nombre) like '%' || v_txt || '%';
    v_conv := public.abrir_chat_directo(p_company, v_otro);
  end if;

  perform public.enviar_mensaje_chat(v_conv, p_texto);
  return jsonb_build_object('enviado', true, 'a', v_nombre, 'conversacion', v_conv,
    'nota', 'Salió por el chat interno a nombre de quien lo pidió, marcado «con el Asistente».');
exception when others then
  return jsonb_build_object('error', app.asistente_error(sqlerrm));
end $$;
revoke execute on function public.asistente_mandar_chat(uuid, text, text) from anon, public;
grant execute on function public.asistente_mandar_chat(uuid, text, text) to authenticated, service_role;
