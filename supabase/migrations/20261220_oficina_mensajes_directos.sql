-- Oficina · centro de supervisión (orden #19, 20/12/2026).
-- Mensajes directos de un usuario del ERP a un agente, con su respuesta cuando llegue (hoy no hay canal de chat real:
-- el mensaje queda encolado y Alfred lo lee por GET /alfred/mensajes y contesta por POST /alfred/responder de agente-zebrano).
-- Todo lo directo deja una fila en agentes_actividad (la misma fuente que usa la oficina) con el usuario que lo hizo.
-- Solo agrega: una tabla, una columna, una función RPC; y retoca dos funciones para que un mensaje no cambie el estado
-- del agente y para que la aprobación/descarte diga quién la hizo. Para revertir, ver el bloque "down" al final.

-- ── Mensajes directos ──────────────────────────────────────────────────────
create table if not exists public.agente_mensajes (
  id bigserial primary key,
  agente text not null references public.agentes(slug),
  usuario uuid not null,                 -- dueño de la conversación (auth.uid() del empleado que escribió)
  usuario_nombre text,
  autor text not null check (autor in ('usuario','agente')),
  texto text not null check (length(texto) between 1 and 4000),
  estado text not null default 'pendiente' check (estado in ('pendiente','respondido')),
  respuesta_a bigint references public.agente_mensajes(id),
  via text,                              -- quién trajo la respuesta (ej. 'alfred')
  created_at timestamptz not null default now(),
  respondido_at timestamptz
);
create index if not exists agente_mensajes_hilo_idx on public.agente_mensajes (agente, usuario, created_at desc);
create index if not exists agente_mensajes_pend_idx on public.agente_mensajes (created_at) where estado = 'pendiente' and autor = 'usuario';
alter table public.agente_mensajes enable row level security;
-- Cada usuario ve sus conversaciones; admin ve todas. No hay insert/update directo: se escribe por la RPC o por la función.
drop policy if exists am_sel on public.agente_mensajes;
create policy am_sel on public.agente_mensajes for select to authenticated using (es_empleado() and (usuario = auth.uid() or es_admin()));

-- Quién hizo una acción directa (mensaje, aprobación, descarte)
alter table public.agentes_actividad add column if not exists usuario uuid;

-- ── Enviar un mensaje a un agente ──────────────────────────────────────────
create or replace function public.oficina_mensaje(p_agente text, p_texto text)
returns public.agente_mensajes language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(p_texto, '')); quien text; m public.agente_mensajes;
begin
  if not es_empleado() then raise exception 'no autorizado'; end if;
  if t = '' then raise exception 'mensaje vacío'; end if;
  if not exists (select 1 from agentes where slug = p_agente and activo) then raise exception 'agente inexistente'; end if;
  select coalesce(nullif(nombre, ''), email) into quien from empleados where auth_user_id = auth.uid();
  insert into agente_mensajes (agente, usuario, usuario_nombre, autor, texto)
    values (p_agente, auth.uid(), quien, 'usuario', left(t, 4000)) returning * into m;
  insert into agentes_actividad (agente, estado, tarea, ref_tipo, ref_id, usuario)
    values (p_agente, 'esperando', left('Mensaje directo de ' || coalesce(quien, 'un usuario') || ': ' || t, 200), 'mensaje', m.id::text, auth.uid());
  return m;
end $$;
revoke all on function public.oficina_mensaje(text, text) from public, anon;
grant execute on function public.oficina_mensaje(text, text) to authenticated;

-- ── Aprobación/descarte: la actividad dice quién lo hizo ───────────────────
create or replace function public.tg_propuesta_actividad() returns trigger language plpgsql security definer set search_path = public as $$
declare quien text;
begin
  if tg_op = 'INSERT' then
    perform agente_act(new.agente, 'esperando', 'Propone: ' || coalesce(new.titulo, new.tipo), case when new.agente <> 'zebrano' then 'zebrano' end, 'propuesta', new.id::text);
  elsif new.estado is distinct from old.estado and new.estado in ('ejecutada','descartada') then
    select coalesce(nullif(nombre, ''), email) into quien from empleados where auth_user_id = new.resuelta_por;
    insert into agentes_actividad (agente, estado, tarea, ref_tipo, ref_id, usuario) values (new.agente, 'hecho',
      left((case when new.estado = 'ejecutada' then 'Aprobada' else 'Descartada' end) || coalesce(' en ' || case new.aprobado_via when 'oficina' then 'la Oficina' when 'alfred' then 'Alfred' end, '') || coalesce(' por ' || quien, '') || ': ' || coalesce(new.titulo, new.tipo), 200),
      'propuesta', new.id::text, new.resuelta_por);
  end if;
  return null;
end $$;

-- ── Estado de la oficina: los mensajes no cambian el estado del agente ─────
-- (igual que antes, solo que "ult" ignora las filas ref_tipo = 'mensaje')
create or replace function public.oficina_estado() returns jsonb language sql stable set search_path = public as $$
  with ult as (
    select distinct on (agente) agente, estado, tarea, hacia, created_at from agentes_actividad where ref_tipo is distinct from 'mensaje' order by agente, created_at desc
  ), pend as (
    select agente, count(*) n from agente_propuestas where estado in ('nueva','enviada','error_envio') group by agente
  ), fact as (
    select count(*) n from facturas_compra where estado = 'pendiente'
  )
  select jsonb_build_object(
    'agentes', (select jsonb_agg(jsonb_build_object(
        'slug', a.slug, 'nombre', a.nombre, 'puesto', a.puesto, 'area', a.area, 'color', a.color, 'pagina', a.pagina, 'descripcion', a.descripcion, 'bloqueo', a.bloqueo,
        'pendientes', coalesce(p.n, 0) + case when a.slug = 'guatambu' then (select n from fact) else 0 end,
        'ultima', case when u.agente is null then null else jsonb_build_object('estado', u.estado, 'tarea', u.tarea, 'hacia', u.hacia, 'at', u.created_at) end,
        'estado', case
          when a.bloqueo is not null and coalesce(p.n,0) = 0 and (u.created_at is null or u.created_at < now() - interval '15 minutes') then 'trabado'
          when u.created_at > now() - interval '15 minutes' and u.estado = 'trabajando' then 'trabajando'
          when coalesce(p.n, 0) + case when a.slug = 'guatambu' then (select n from fact) else 0 end > 0 then 'esperando'
          when u.created_at > now() - interval '15 minutes' then 'trabajando'
          else 'libre' end
      ) order by a.orden) from agentes a left join ult u on u.agente = a.slug left join pend p on p.agente = a.slug where a.activo),
    'pases', coalesce((select jsonb_agg(jsonb_build_object('de', agente, 'a', hacia, 'tarea', tarea, 'at', created_at) order by created_at desc)
        from (select * from agentes_actividad where hacia is not null and created_at > now() - interval '2 hours' order by created_at desc limit 8) x), '[]'::jsonb),
    'tablero', jsonb_build_object(
      'consultas_7d', (select count(*) from prospectos where created_at > now() - interval '7 days'),
      'cotizaciones_7d', (select count(*) from cotizacion_resumen where precio_sugerido > 0 and updated_at > now() - interval '7 days'),
      'monto_7d', (select coalesce(sum(precio_sugerido), 0) from cotizacion_resumen where precio_sugerido > 0 and updated_at > now() - interval '7 days'),
      'aprobadas_30d', (select count(*) from cotizacion_sesiones where estado = 'aprobada' and updated_at > now() - interval '30 days'),
      'por_aprobar', (select count(*) from agente_propuestas where estado in ('nueva','enviada','error_envio')),
      'conocimiento', (select count(*) from conocimiento_cotizaciones),
      'aprendizajes', (select count(*) from cotizador_aprendizajes)
    )
  );
$$;

-- El chat del panel se entera de la respuesta en vivo
do $$ begin
  alter publication supabase_realtime add table public.agente_mensajes;
exception when duplicate_object then null; end $$;

-- ── down (revertir) ────────────────────────────────────────────────────────
-- alter publication supabase_realtime drop table public.agente_mensajes;
-- drop function if exists public.oficina_mensaje(text, text);
-- drop table if exists public.agente_mensajes;
-- alter table public.agentes_actividad drop column if exists usuario;
-- tg_propuesta_actividad y oficina_estado: volver a la versión de 20261114_oficina_agentes.sql / la anterior (sin "por" y sin el filtro ref_tipo).
