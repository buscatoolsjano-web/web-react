-- Agentes: registro de lo que hacen y cola de aprobación (2026-12-16).
--
-- Cada persona del staff va a tener su agente (Muse, ChatGPT, Grok) conectado
-- al ERP por `erp-mcp` / `erp-api`, con SU usuario: la RLS ya acota qué ve y
-- qué toca. Faltaban dos cosas para darle a alguien un agente que escriba:
--
-- 1. **Registro.** Hasta hoy cada llamada quedaba sólo en el log de la Edge
--    Function, que dura poco y no se puede consultar. `agente_registro` guarda
--    quién, desde dónde, qué herramienta, con qué datos y cómo salió. Lo ven
--    los administradores de la empresa; nadie lo edita ni lo borra.
--
-- 2. **Aprobaciones.** Las herramientas sensibles (mandar algo a un cliente,
--    tocar precios, stock o facturas) pedidas por un agente externo de alguien
--    que no es administrador NO se ejecutan: quedan en `agente_aprobaciones`
--    y un administrador las aprueba o rechaza. La regla vive en el servidor
--    (`asistente/aprobaciones.ts`), no en el prompt del agente, así que el
--    agente no la puede saltear.
--
-- Las dos tablas se escriben SÓLO por funciones SECURITY DEFINER que ponen
-- `auth.uid()` ellas mismas: nadie puede anotar en nombre de otro.

create table public.agente_registro (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  origen text not null check (origen in ('asistente', 'api', 'mcp', 'aprobacion')),
  herramienta text not null,
  argumentos jsonb not null default '{}'::jsonb,
  ok boolean not null,
  error text,
  ms integer,
  aprobacion_id bigint,
  created_at timestamptz not null default now()
);

create index agente_registro_empresa_fecha on public.agente_registro (company_id, created_at desc);

create table public.agente_aprobaciones (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  pedido_por uuid not null references public.profiles(id),
  origen text not null check (origen in ('asistente', 'api', 'mcp')),
  herramienta text not null,
  argumentos jsonb not null default '{}'::jsonb,
  resumen text not null,
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'ejecutando', 'hecha', 'fallida', 'rechazada')),
  decidido_por uuid references public.profiles(id),
  decidido_at timestamptz,
  motivo text,
  resultado jsonb,
  created_at timestamptz not null default now()
);

create index agente_aprobaciones_empresa_estado on public.agente_aprobaciones (company_id, estado, created_at desc);
create index agente_aprobaciones_pedido_por on public.agente_aprobaciones (pedido_por, created_at desc);

alter table public.agente_registro
  add constraint agente_registro_aprobacion_fkey
  foreign key (aprobacion_id) references public.agente_aprobaciones(id) on delete set null;

alter table public.agente_registro enable row level security;
alter table public.agente_aprobaciones enable row level security;

-- Leer: el registro, los administradores de la empresa. Las aprobaciones,
-- ellos y quien la pidió (para que su agente le pueda decir cómo quedó).
create policy agente_registro_select on public.agente_registro
  for select to authenticated using (app.is_admin(company_id));

create policy agente_aprobaciones_select on public.agente_aprobaciones
  for select to authenticated using (app.is_admin(company_id) or pedido_por = auth.uid());

revoke all on public.agente_registro from anon, authenticated;
revoke all on public.agente_aprobaciones from anon, authenticated;
grant select on public.agente_registro to authenticated;
grant select on public.agente_aprobaciones to authenticated;

-- ── Escribir ──────────────────────────────────────────────────────────────

create function public.agente_registrar(
  p_company uuid,
  p_origen text,
  p_herramienta text,
  p_argumentos jsonb,
  p_ok boolean,
  p_error text default null,
  p_ms integer default null,
  p_aprobacion bigint default null
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso';
  end if;
  insert into agente_registro (company_id, user_id, origen, herramienta, argumentos, ok, error, ms, aprobacion_id)
  values (p_company, auth.uid(), p_origen, p_herramienta, coalesce(p_argumentos, '{}'::jsonb),
          p_ok, left(p_error, 2000), p_ms, p_aprobacion);
end;
$$;

create function public.agente_pedir_aprobacion(
  p_company uuid,
  p_origen text,
  p_herramienta text,
  p_argumentos jsonb,
  p_resumen text
) returns bigint
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_id bigint;
begin
  if auth.uid() is null or not (p_company = any (app.current_company_ids())) then
    raise exception 'sin_permiso';
  end if;
  insert into agente_aprobaciones (company_id, pedido_por, origen, herramienta, argumentos, resumen)
  values (p_company, auth.uid(), p_origen, p_herramienta, coalesce(p_argumentos, '{}'::jsonb), left(p_resumen, 1000))
  returning id into v_id;
  return v_id;
end;
$$;

-- Tomarla para ejecutar: de «pendiente» a «ejecutando» en un solo UPDATE, así
-- dos administradores que aprueban a la vez no la ejecutan dos veces.
create function public.agente_aprobacion_tomar(p_id bigint)
returns table (company_id uuid, herramienta text, argumentos jsonb)
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  return query
  update agente_aprobaciones a
     set estado = 'ejecutando', decidido_por = auth.uid(), decidido_at = now()
   where a.id = p_id and a.estado = 'pendiente' and app.is_admin(a.company_id)
  returning a.company_id, a.herramienta, a.argumentos;
  if not found then
    raise exception 'no_disponible';
  end if;
end;
$$;

create function public.agente_aprobacion_cerrar(p_id bigint, p_ok boolean, p_resultado jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update agente_aprobaciones
     set estado = case when p_ok then 'hecha' else 'fallida' end, resultado = p_resultado
   where id = p_id and estado = 'ejecutando' and decidido_por = auth.uid();
  if not found then
    raise exception 'no_disponible';
  end if;
end;
$$;

create function public.agente_aprobacion_rechazar(p_id bigint, p_motivo text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update agente_aprobaciones a
     set estado = 'rechazada', decidido_por = auth.uid(), decidido_at = now(),
         motivo = nullif(trim(left(p_motivo, 500)), '')
   where a.id = p_id and a.estado = 'pendiente' and app.is_admin(a.company_id);
  if not found then
    raise exception 'no_disponible';
  end if;
end;
$$;

-- La herramienta `mis_aprobaciones`: cómo quedó lo que pidió esta persona.
-- INVOKER, como el resto de las herramientas: la RLS ya deja ver sólo lo propio.
create function public.asistente_mis_aprobaciones(p_company uuid, p_usuario uuid)
returns table (
  numero bigint, herramienta text, resumen text, estado text, motivo text,
  pedida timestamptz, decidida timestamptz
)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select id, herramienta, resumen, estado, motivo, created_at, decidido_at
    from agente_aprobaciones
   where company_id = p_company and pedido_por = p_usuario
   order by created_at desc
   limit 20;
$$;

revoke all on function public.agente_registrar(uuid, text, text, jsonb, boolean, text, integer, bigint) from public, anon;
revoke all on function public.agente_pedir_aprobacion(uuid, text, text, jsonb, text) from public, anon;
revoke all on function public.agente_aprobacion_tomar(bigint) from public, anon;
revoke all on function public.agente_aprobacion_cerrar(bigint, boolean, jsonb) from public, anon;
revoke all on function public.agente_aprobacion_rechazar(bigint, text) from public, anon;
revoke all on function public.asistente_mis_aprobaciones(uuid, uuid) from public, anon;

grant execute on function public.agente_registrar(uuid, text, text, jsonb, boolean, text, integer, bigint) to authenticated;
grant execute on function public.agente_pedir_aprobacion(uuid, text, text, jsonb, text) to authenticated;
grant execute on function public.agente_aprobacion_tomar(bigint) to authenticated;
grant execute on function public.agente_aprobacion_cerrar(bigint, boolean, jsonb) to authenticated;
grant execute on function public.agente_aprobacion_rechazar(bigint, text) to authenticated;
grant execute on function public.asistente_mis_aprobaciones(uuid, uuid) to authenticated;
