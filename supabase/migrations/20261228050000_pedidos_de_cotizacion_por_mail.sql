-- Los pedidos de cotización que llegan por mail (2026-12-28).
--
-- Cuando entra un mail a la casilla PROPIA de una persona, Claude lo lee y deja
-- acá lo que piden: qué productos, cuántos y cuáles reconoció en el catálogo.
-- Es una PROPUESTA: no hay cotización, ni número, ni precio hasta que la
-- persona la abre, la revisa y aprieta «Crear cotización».
--
-- Primera etapa, a propósito: sólo la casilla propia de quien está usando el
-- ERP. Ni info@ ni la de otra persona pasan por acá.
--
-- El mail no se guarda: quedan los renglones y un resumen corto. Se ven con la
-- misma regla que la casilla (`app.cuentas_email_visibles`): lo de una casilla
-- personal no lo ve nadie más, tampoco un administrador.

create table public.email_pedidos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  account_id uuid not null references public.email_accounts(id) on delete cascade,
  gmail_thread_id text not null,
  -- El hilo del índice, para abrir el mail.
  hilo_id uuid references public.email_threads(id) on delete set null,
  user_id uuid not null references public.profiles(id),
  -- El último mensaje que se leyó: si entra otro, se vuelve a leer.
  mensaje_at timestamptz,
  estado text not null default 'leyendo'
    check (estado in ('leyendo', 'listo', 'no_es_pedido', 'error', 'cotizado', 'descartado')),
  resumen text,
  referencia text,
  lineas jsonb not null default '[]'::jsonb check (jsonb_typeof(lineas) = 'array'),
  -- Lo que no se pudo leer («un Excel adjunto»): se le dice a la persona.
  avisos text[] not null default '{}',
  quote_id uuid references public.sales_quotes(id) on delete set null,
  error text,
  intentos integer not null default 1,
  tomado_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, gmail_thread_id)
);

create index email_pedidos_por_revisar on public.email_pedidos (company_id, mensaje_at desc) where estado = 'listo';
create index email_pedidos_hilo on public.email_pedidos (hilo_id);
create index email_pedidos_cotizacion on public.email_pedidos (quote_id) where quote_id is not null;
create index email_pedidos_persona on public.email_pedidos (user_id, tomado_at);

alter table public.email_pedidos enable row level security;
revoke all on public.email_pedidos from public, anon, authenticated;
grant select on public.email_pedidos to authenticated;

create policy email_pedidos_select on public.email_pedidos for select to authenticated
  using (company_id = any ((select app.current_email_company_ids())::uuid[])
         and account_id = any ((select app.cuentas_email_visibles())::uuid[]));

-- Los mails de mi casilla que falta leer. Sólo lo recibido en la última semana
-- y que Gmail no haya mandado a promociones, redes, foros o avisos.
create function app.email_pedidos_por_leer(p_company uuid)
returns setof public.email_threads
language sql stable security definer set search_path = public, pg_temp
as $$
  select t.*
    from email_accounts a
    join email_threads t on t.account_id = a.id
    left join email_pedidos p on p.account_id = t.account_id and p.gmail_thread_id = t.gmail_thread_id
   where a.owner_user_id = auth.uid() and a.active and a.company_id = p_company
     and a.company_id = any (app.current_email_company_ids())
     and t.last_message_dir = 'in'
     and t.last_message_at > now() - interval '7 days'
     and 'INBOX' = any (t.gmail_labels)
     and not t.gmail_labels && array['SPAM', 'TRASH', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL',
                                     'CATEGORY_FORUMS', 'CATEGORY_UPDATES']
     and not exists (select 1 from email_thread_state s
                      where s.account_id = t.account_id and s.gmail_thread_id = t.gmail_thread_id
                        and s.deleted_at is not null)
     and (p.id is null
          -- Entró un mensaje nuevo después de la última lectura.
          or (p.estado in ('listo', 'no_es_pedido', 'error') and p.mensaje_at < t.last_message_at)
          -- Falló: se prueba hasta tres veces, con un rato en el medio.
          or (p.estado = 'error' and p.intentos < 3 and p.tomado_at < now() - interval '10 minutes')
          -- Quedó a la mitad.
          or (p.estado = 'leyendo' and p.intentos < 3 and p.tomado_at < now() - interval '5 minutes'));
$$;
revoke all on function app.email_pedidos_por_leer(uuid) from public;

-- Cuántos faltan leer: es lo único que se pregunta cada tanto. `null` si la
-- persona no conectó una casilla propia: ahí no se vuelve a preguntar.
create function public.email_pedidos_pendientes(p_company uuid)
returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  select case when exists (select 1 from email_accounts a
                            where a.owner_user_id = auth.uid() and a.active and a.company_id = p_company)
              then (select count(*)::integer from (select 1 from app.email_pedidos_por_leer(p_company) limit 20) x) end;
$$;

-- Toma UN mail para leer. Dos pestañas a la vez no toman el mismo.
-- Con `p_hilo` lee ése aunque ya se haya leído («Volver a leer»).
create function public.email_pedido_tomar(p_company uuid, p_hilo uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_yo uuid := auth.uid();
  t email_threads;
  v_id uuid;
  v_propia text;
begin
  if v_yo is null or not exists (
       select 1 from company_memberships m
        where m.user_id = v_yo and m.company_id = p_company and m.status = 'active'
          and m.role in ('admin', 'employee')) then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;

  -- Un tope por día: cada lectura se paga.
  if (select count(*) from email_pedidos where user_id = v_yo and tomado_at > now() - interval '1 day') >= 150 then
    return jsonb_build_object('motivo', 'limite');
  end if;

  if p_hilo is not null then
    select th.* into t
      from email_threads th join email_accounts a on a.id = th.account_id
     where th.id = p_hilo and a.owner_user_id = v_yo and a.active and a.company_id = p_company
       and a.company_id = any (app.current_email_company_ids());
    if t.id is null then
      raise exception 'SIN_PERMISO' using errcode = '42501';
    end if;
  else
    select * into t from app.email_pedidos_por_leer(p_company) order by last_message_at desc limit 1;
    if t.id is null then
      return null;
    end if;
  end if;

  insert into email_pedidos as p (company_id, account_id, gmail_thread_id, hilo_id, user_id, mensaje_at)
  values (t.company_id, t.account_id, t.gmail_thread_id, t.id, v_yo, t.last_message_at)
  on conflict (account_id, gmail_thread_id) do update
     set estado = 'leyendo', hilo_id = excluded.hilo_id, user_id = v_yo, error = null,
         intentos = case when p_hilo is not null or p.mensaje_at < excluded.mensaje_at then 1 else p.intentos + 1 end,
         mensaje_at = excluded.mensaje_at, tomado_at = now(), updated_at = now()
   where p.estado <> 'cotizado'
     and (p.estado <> 'leyendo' or p.tomado_at < now() - interval '5 minutes')
     and (p_hilo is not null
          or p.mensaje_at < excluded.mensaje_at
          or p.tomado_at < now() - interval '5 minutes')
  returning p.id into v_id;

  -- Lo tomó otra pestaña, o ya es una cotización.
  if v_id is null then
    return null;
  end if;

  select email_address into v_propia from email_accounts where id = t.account_id;
  return jsonb_build_object(
    'id', v_id, 'account_id', t.account_id, 'gmail_thread_id', t.gmail_thread_id,
    'hilo_id', t.id, 'asunto', t.subject, 'propia', v_propia);
end;
$$;

-- Guarda lo leído. Sólo quien lo tomó, y sólo mientras se está leyendo.
create function public.email_pedido_guardar(
  p_id uuid,
  p_estado text,
  p_resumen text default null,
  p_referencia text default null,
  p_lineas jsonb default '[]'::jsonb,
  p_avisos text[] default '{}',
  p_error text default null
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if p_estado not in ('listo', 'no_es_pedido', 'error') then
    raise exception 'ESTADO_INVALIDO' using errcode = '22023';
  end if;
  update email_pedidos
     set estado = p_estado, resumen = left(p_resumen, 500), referencia = left(p_referencia, 120),
         lineas = coalesce(p_lineas, '[]'::jsonb), avisos = coalesce(p_avisos, '{}'),
         error = left(p_error, 300), updated_at = now()
   where id = p_id and user_id = auth.uid() and estado = 'leyendo';
  return found;
end;
$$;

-- Lo que decide la persona: descartarlo, traerlo de vuelta, o la cotización
-- que salió de ahí.
create function public.email_pedido_decidir(p_id uuid, p_accion text, p_quote uuid default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v email_pedidos;
begin
  select * into v from email_pedidos
   where id = p_id and account_id = any (app.cuentas_email_visibles())
   for update;
  if v.id is null then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;

  if p_accion = 'cotizado' then
    if not exists (select 1 from sales_quotes q where q.id = p_quote and q.company_id = v.company_id) then
      raise exception 'COTIZACION_INVALIDA' using errcode = '22023';
    end if;
    update email_pedidos set estado = 'cotizado', quote_id = p_quote, updated_at = now() where id = p_id;
  elsif p_accion = 'descartar' then
    update email_pedidos set estado = 'descartado', updated_at = now()
     where id = p_id and estado in ('listo', 'error', 'no_es_pedido');
  elsif p_accion = 'recuperar' then
    update email_pedidos set estado = 'listo', updated_at = now() where id = p_id and estado = 'descartado';
  else
    raise exception 'ACCION_INVALIDA' using errcode = '22023';
  end if;
end;
$$;

-- Un renglón del mail contra el catálogo.
--
-- Se da por reconocido sólo lo que no deja dudas: el código exacto, o UN único
-- producto que coincide con todo lo que escribieron. Si hay varios, van como
-- opciones y elige la persona: un «parecido» acá es mercadería equivocada.
create function public.email_pedido_reconocer(p_company uuid, p_codigo text, p_texto text)
returns jsonb
language plpgsql stable set search_path = public, extensions, pg_temp
as $$
declare
  v_codigo text := nullif(btrim(coalesce(p_codigo, '')), '');
  v_texto  text := nullif(btrim(coalesce(p_texto, '')), '');
  v_pid    uuid;
  v_b      jsonb;
  v_op     jsonb := '[]'::jsonb;
  v_unico  text;
  v_n      integer;
  v_es_cod boolean;
begin
  if not (p_company = any (app.current_company_ids())) then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;

  if v_codigo is not null then
    v_pid := app.producto_por_sku_exacto(p_company, v_codigo);
    if v_pid is null then
      -- El modelo, si es de un solo producto (con el índice de las OC).
      select count(*), min(p.id::text)::uuid into v_n, v_pid
        from products p
       where p.company_id = p_company and p.deleted_at is null
         and app.normalizar_texto_oc(p.model_code) = app.normalizar_texto_oc(v_codigo);
      if v_n <> 1 then v_pid := null; end if;
    end if;
    if v_pid is not null then
      return (select jsonb_build_object('product_id', p.id, 'sku', p.sku, 'nombre', p.name, 'por', 'codigo')
                from products p where p.id = v_pid);
    end if;
  end if;

  foreach v_texto in array array_remove(array[v_codigo, v_texto], null)
  loop
    v_es_cod := v_texto is not distinct from v_codigo;
    v_b := public.asistente_buscar_productos(p_company, left(v_texto, 200), 4);
    if coalesce((v_b ->> 'resultados')::integer, 0) = 0 then continue; end if;
    if (v_b ->> 'coinciden_del_todo')::integer = 1 and not v_es_cod then
      -- El que coincide del todo no siempre viene primero en la lista.
      select x ->> 'sku' into v_unico
        from jsonb_array_elements(v_b -> 'productos') x
       where split_part(x ->> 'coincide', ' de ', 1) = split_part(x ->> 'coincide', ' de ', 2)
         -- Una sola palabra («atornillador») no alcanza para darlo por seguro.
         and split_part(x ->> 'coincide', ' de ', 2)::integer >= 2
       limit 1;
      if v_unico is not null then
        return (select jsonb_build_object('product_id', p.id, 'sku', p.sku, 'nombre', p.name, 'por', 'descripcion')
                  from products p
                 where p.company_id = p_company and p.deleted_at is null and p.sku = v_unico limit 1);
      end if;
    end if;
    select v_op || coalesce(jsonb_agg(jsonb_build_object('sku', x ->> 'sku', 'nombre', x ->> 'nombre')), '[]'::jsonb)
      into v_op
      from (select value as x from jsonb_array_elements(v_b -> 'productos')
             -- Un código se ofrece sólo si se parece como código; un texto, si
             -- coincide todo, o le falta una palabra de cuatro o más. Lo demás
             -- confunde: a «ZZ-99871» el buscador le contesta con un sensor.
             where case when v_es_cod then value ->> 'encontrado_por' in ('sku', 'codigo', 'modelo')
                        else split_part(value ->> 'coincide', ' de ', 2)::integer
                             - split_part(value ->> 'coincide', ' de ', 1)::integer
                             <= case when split_part(value ->> 'coincide', ' de ', 2)::integer >= 4 then 1 else 0 end end
             limit 3) y;
    exit when jsonb_array_length(v_op) >= 3;
  end loop;

  return jsonb_build_object('product_id', null, 'opciones',
    (select coalesce(jsonb_agg(o), '[]'::jsonb) from (select o from jsonb_array_elements(v_op) o limit 3) z));
end;
$$;

revoke all on function public.email_pedidos_pendientes(uuid) from public, anon;
revoke all on function public.email_pedido_tomar(uuid, uuid) from public, anon;
revoke all on function public.email_pedido_guardar(uuid, text, text, text, jsonb, text[], text) from public, anon;
revoke all on function public.email_pedido_decidir(uuid, text, uuid) from public, anon;
revoke all on function public.email_pedido_reconocer(uuid, text, text) from public, anon;
grant execute on function public.email_pedidos_pendientes(uuid) to authenticated;
grant execute on function public.email_pedido_tomar(uuid, uuid) to authenticated;
grant execute on function public.email_pedido_guardar(uuid, text, text, text, jsonb, text[], text) to authenticated;
grant execute on function public.email_pedido_decidir(uuid, text, uuid) to authenticated;
grant execute on function public.email_pedido_reconocer(uuid, text, text) to authenticated;
