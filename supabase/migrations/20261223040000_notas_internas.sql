-- Notas internas en cotizaciones y pedidos, con menciones.
--
-- Las ve la gente de adentro de la empresa; nunca un cliente, y no salen en el
-- PDF. No se editan ni se borran, igual que el chat: son el registro de lo que
-- se habló. Se escriben sólo por `agregar_nota_documento`, que valida que el
-- documento y las personas mencionadas sean de la misma empresa.
create table public.document_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  quote_id uuid references public.sales_quotes(id) on delete cascade,
  order_id uuid references public.sales_orders(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  texto text not null check (texto = btrim(texto) and char_length(texto) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint document_notes_un_documento check (num_nonnulls(quote_id, order_id) = 1)
);
create index ix_document_notes_quote on public.document_notes (quote_id, created_at) where quote_id is not null;
create index ix_document_notes_order on public.document_notes (order_id, created_at) where order_id is not null;
create index ix_document_notes_company on public.document_notes (company_id);
create index ix_document_notes_author on public.document_notes (author_id);

create table public.document_note_mentions (
  note_id uuid not null references public.document_notes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  visto_en timestamptz,
  primary key (note_id, user_id)
);
create index ix_document_note_mentions_pendientes
  on public.document_note_mentions (user_id, company_id) where visto_en is null;
create index ix_document_note_mentions_company on public.document_note_mentions (company_id);

alter table public.document_notes enable row level security;
alter table public.document_note_mentions enable row level security;
revoke all on public.document_notes, public.document_note_mentions from public, anon, authenticated;
grant select on public.document_notes, public.document_note_mentions to authenticated;

create policy document_notes_select on public.document_notes for select to authenticated
  using (company_id = any ((select app.current_internal_company_ids())::uuid[]));
create policy document_note_mentions_select on public.document_note_mentions for select to authenticated
  using (company_id = any ((select app.current_internal_company_ids())::uuid[]));

-- Quién puede ver las notas de una empresa. No usa `app.rol_tiene`: esa
-- función resuelve el rol a medida de quien pregunta, y acá se pregunta por
-- otras personas.
create function app.miembros_internos(p_company uuid)
returns setof uuid language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select m.user_id
    from company_memberships m
   where m.company_id = p_company and m.status = 'active'
     and (m.role = 'admin'
       or case when m.custom_role_id is not null
            then exists (select 1 from custom_role_capabilities c
                          where c.company_id = p_company and c.custom_role_id = m.custom_role_id and c.capability = 'comercial_ver')
            else exists (select 1 from role_capabilities rc
                          where rc.company_id = p_company and rc.role = m.role and rc.capability = 'comercial_ver')
          end);
$$;
revoke all on function app.miembros_internos(uuid) from public, anon, authenticated;

create function public.usuarios_para_notas(p_company uuid)
returns table (user_id uuid, nombre text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $$
begin
  if p_company is null or not (p_company = any (app.current_internal_company_ids())) then
    raise exception 'No perteneces a esta empresa' using errcode = 'insufficient_privilege';
  end if;
  return query
  select p.id, p.full_name
    from app.miembros_internos(p_company) m(id) join profiles p on p.id = m.id
   where coalesce(btrim(p.full_name), '') <> ''
   order by p.full_name;
end $$;

create function public.agregar_nota_documento(
  p_tipo text, p_documento uuid, p_texto text, p_menciones uuid[] default '{}')
returns uuid
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  v_company uuid;
  v_nota uuid;
  v_texto text := btrim(coalesce(p_texto, ''), E' \t\r\n');
  v_menciones uuid[];
begin
  if p_tipo = 'cotizacion' then
    select company_id into v_company from sales_quotes where id = p_documento;
  elsif p_tipo = 'pedido' then
    select company_id into v_company from sales_orders where id = p_documento;
  else
    raise exception 'Tipo de documento no válido' using errcode = 'invalid_parameter_value';
  end if;
  -- El mismo error si no existe o si es de otra empresa: no se cuenta cuál.
  if v_company is null or not (v_company = any (app.current_internal_company_ids())) then
    raise exception 'No podés escribir notas en este documento' using errcode = 'insufficient_privilege';
  end if;
  if char_length(v_texto) not between 1 and 2000 then
    raise exception 'La nota tiene que tener entre 1 y 2000 caracteres' using errcode = 'invalid_parameter_value';
  end if;

  select coalesce(array_agg(distinct u), '{}') into v_menciones
    from unnest(coalesce(p_menciones, '{}')) u where u is not null and u <> auth.uid();
  if exists (select 1 from unnest(v_menciones) u where u not in (select app.miembros_internos(v_company))) then
    raise exception 'Una de las personas mencionadas no puede ver este documento' using errcode = 'invalid_parameter_value';
  end if;

  insert into document_notes (company_id, quote_id, order_id, author_id, texto)
  values (v_company,
          case when p_tipo = 'cotizacion' then p_documento end,
          case when p_tipo = 'pedido' then p_documento end,
          auth.uid(), v_texto)
  returning id into v_nota;
  insert into document_note_mentions (note_id, user_id, company_id)
  select v_nota, u, v_company from unnest(v_menciones) u;
  return v_nota;
end $$;

-- Las que siguen corren con los permisos de quien pregunta: filtra la RLS.
create function public.notas_de_documento(p_tipo text, p_documento uuid)
returns table (id uuid, autor_id uuid, autor text, texto text, creada timestamptz, menciones jsonb)
language sql stable set search_path to 'public', 'pg_temp'
as $$
  select n.id, n.author_id, coalesce(p.full_name, 'Alguien'), n.texto, n.created_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'nombre', coalesce(q.full_name, 'Alguien'), 'visto', m.visto_en is not null) order by q.full_name)
                     from document_note_mentions m left join profiles q on q.id = m.user_id
                    where m.note_id = n.id), '[]'::jsonb)
    from document_notes n left join profiles p on p.id = n.author_id
   where (p_tipo = 'cotizacion' and n.quote_id = p_documento)
      or (p_tipo = 'pedido' and n.order_id = p_documento)
   order by n.created_at, n.id;
$$;

create function public.mis_menciones(p_company uuid)
returns table (nota_id uuid, tipo text, documento_id uuid, numero text, autor text, texto text, creada timestamptz)
language sql stable set search_path to 'public', 'pg_temp'
as $$
  select n.id,
         case when n.quote_id is not null then 'cotizacion' else 'pedido' end,
         coalesce(n.quote_id, n.order_id), coalesce(c.number, o.number),
         coalesce(p.full_name, 'Alguien'), n.texto, n.created_at
    from document_note_mentions m
    join document_notes n on n.id = m.note_id
    left join sales_quotes c on c.id = n.quote_id
    left join sales_orders o on o.id = n.order_id
    left join profiles p on p.id = n.author_id
   where m.user_id = (select auth.uid()) and m.company_id = p_company and m.visto_en is null
   order by n.created_at desc limit 50;
$$;

-- Sólo toca las menciones propias.
create function public.marcar_menciones_vistas(p_tipo text, p_documento uuid)
returns void language sql security definer set search_path to 'public', 'pg_temp'
as $$
  update document_note_mentions m set visto_en = now()
    from document_notes n
   where n.id = m.note_id and m.user_id = auth.uid() and m.visto_en is null
     and ((p_tipo = 'cotizacion' and n.quote_id = p_documento)
       or (p_tipo = 'pedido' and n.order_id = p_documento));
$$;

revoke all on function public.usuarios_para_notas(uuid), public.agregar_nota_documento(text, uuid, text, uuid[]),
  public.notas_de_documento(text, uuid), public.mis_menciones(uuid), public.marcar_menciones_vistas(text, uuid)
  from public, anon;
grant execute on function public.usuarios_para_notas(uuid), public.agregar_nota_documento(text, uuid, text, uuid[]),
  public.notas_de_documento(text, uuid), public.mis_menciones(uuid), public.marcar_menciones_vistas(text, uuid)
  to authenticated;
