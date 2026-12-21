-- Orden #22 (21/12/2026): mejoras comerciales.
-- 1) Embudo: seguimiento a los 2, 5 y 10 días de cada consulta/cotización abierta. El sistema deja el borrador como propuesta de Cedro
--    (estado 'nueva'); el ciclo de agente-zebrano la pasa a Alfred. Nada sale a un cliente sin el "dale" (Oficina o Alfred).
-- 2) Plantillas del cotizador con lista de precios. Los precios solo cambian al aprobar una propuesta 'cambio_precio' de Nogal.
-- 3) Tablero del embudo (vista embudo_cotizaciones) con probabilidad editable y total ponderado.
-- 4) Avisos de seña y cobro pendiente (avisos_cobro()).
-- 5) Negocio: negocio_resumen() y kpi_negocio_mensual.registros_cobro (0 = sin datos, no "$0").
-- Todo agrega; para revertir: ver el bloque REVERTIR al final.

-- ── Probabilidad de cierre editable ──────────────────────────────────────────
create table public.embudo_probabilidad (
  ref_tipo text not null check (ref_tipo in ('proyecto', 'prospecto')),
  ref_id uuid not null,
  probabilidad int not null check (probabilidad between 0 and 100),
  actualizado_por uuid,
  actualizado_at timestamptz not null default now(),
  primary key (ref_tipo, ref_id)
);
alter table public.embudo_probabilidad enable row level security;
create policy embudo_prob_sel on public.embudo_probabilidad for select to authenticated using (es_empleado());
grant select on public.embudo_probabilidad to authenticated;

-- ── Tablero: cotizaciones y consultas abiertas ───────────────────────────────
-- Proyectos en Prospecto (consulta) o Cotizado, y prospectos en "cotizado". Antigüedad desde la fecha de cotización (o de alta).
-- Probabilidad por defecto: consulta 10 %, cotizado hasta 10 días 30 %, hasta 30 días 20 %, más viejo o histórico 5 %.
create view public.embudo_cotizaciones with (security_invoker = true) as
with hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d),
base as (
  select 'proyecto'::text as ref_tipo, p.id as ref_id, coalesce(c.nombre, p.nombre) as cliente, c.telefono, p.nombre as trabajo,
         p.tipo_trabajo, p.estado, coalesce(p.valor_final, p.valor_estimado) as monto,
         coalesce(p.fecha_cotizado, p.fecha_creacion, p.created_at::date) as desde, p.historico
  from proyectos p left join clientes c on c.id = p.cliente_id
  where p.estado in ('prospecto', 'cotizado')
  union all
  select 'prospecto', x.id, nullif(btrim(concat_ws(' ', x.nombre, x.apellido)), ''), x.telefono, coalesce(x.descripcion_proyecto, x.tipo_trabajo),
         x.tipo_trabajo, 'cotizado', x.presupuesto_estimado, coalesce(x.ultimo_contacto, x.updated_at, x.created_at)::date, false
  from prospectos x where coalesce(x.activo, true) and x.estado = 'cotizado'
),
seg as (
  select split_part(origen, ':', 3) as ref_tipo, split_part(origen, ':', 4) as ref_id,
         max((accion->>'paso')::int) as ultimo_paso,
         count(*) filter (where estado = 'ejecutada') as seg_aprobados,
         count(*) filter (where estado in ('nueva', 'enviada', 'error_envio')) as seg_pendientes
  from agente_propuestas where origen like 'zebrano:embudo:%' group by 1, 2
),
t as (
  select b.*, (select d from hoy) - b.desde as dias, s.ultimo_paso, coalesce(s.seg_aprobados, 0) as seg_aprobados, coalesce(s.seg_pendientes, 0) as seg_pendientes,
         pr.probabilidad as prob_editada
  from base b
  left join seg s on s.ref_tipo = b.ref_tipo and s.ref_id = b.ref_id::text
  left join embudo_probabilidad pr on pr.ref_tipo = b.ref_tipo and pr.ref_id = b.ref_id
)
select ref_tipo, ref_id, cliente, telefono, trabajo, tipo_trabajo, estado, monto, desde, dias, historico,
  case when historico then 'Histórico'
       when dias > 30 then 'Frío'
       when estado = 'prospecto' and ultimo_paso is null then 'Consulta'
       when ultimo_paso is null then 'Cotizado'
       else 'Seguimiento ' || case ultimo_paso when 2 then 1 when 5 then 2 else 3 end || '/3' end as etapa,
  ultimo_paso, seg_aprobados, seg_pendientes,
  case when historico or dias > 30 or coalesce(ultimo_paso, 0) >= 10 then null
       else desde + (select min(s) from unnest(array[2, 5, 10]) s where s > coalesce(ultimo_paso, 0)) end as proximo_seguimiento,
  coalesce(prob_editada, case when historico then 5 when estado = 'prospecto' then 10 when dias <= 10 then 30 when dias <= 30 then 20 else 5 end) as probabilidad,
  prob_editada is not null as probabilidad_editada,
  round(coalesce(monto, 0) * coalesce(prob_editada, case when historico then 5 when estado = 'prospecto' then 10 when dias <= 10 then 30 when dias <= 30 then 20 else 5 end) / 100.0) as ponderado
from t;
grant select on public.embudo_cotizaciones to authenticated;

create or replace function public.embudo_set_probabilidad(p_ref_tipo text, p_ref_id uuid, p_probabilidad int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_empleado() or coalesce(get_mi_rol(), '') not in ('admin', 'gestion', 'ventas') then raise exception 'Solo admin, gestión o ventas'; end if;
  if p_probabilidad is null then delete from embudo_probabilidad where ref_tipo = p_ref_tipo and ref_id = p_ref_id; return; end if;
  insert into embudo_probabilidad (ref_tipo, ref_id, probabilidad, actualizado_por) values (p_ref_tipo, p_ref_id, p_probabilidad, auth.uid())
  on conflict (ref_tipo, ref_id) do update set probabilidad = excluded.probabilidad, actualizado_por = excluded.actualizado_por, actualizado_at = now();
end $$;
revoke execute on function public.embudo_set_probabilidad(text, uuid, int) from public, anon;
grant execute on function public.embudo_set_probabilidad(text, uuid, int) to authenticated;

-- ── Seguimientos programados (2, 5 y 10 días) ────────────────────────────────
-- Uno por vez: si hay un seguimiento esperando el "dale", no se arma el siguiente. Pasados 30 días (o histórico) no se arma nada:
-- queda en el tablero como "Frío" para que Martín decida. Lo llama el ciclo diario de agente-zebrano.
create or replace function public.embudo_programar()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; paso int; nom text; trab text; de_trab text; txt text;
begin
  for r in select * from embudo_cotizaciones e where not e.historico and e.dias between 2 and 30 and e.seg_pendientes = 0 loop
    paso := case when r.dias >= 10 then 10 when r.dias >= 5 then 5 else 2 end;
    continue when coalesce(r.ultimo_paso, 0) >= paso;
    nom := coalesce(nullif(split_part(btrim(coalesce(r.cliente, '')), ' ', 1), ''), '');
    trab := case r.tipo_trabajo when 'cocina' then 'la cocina' when 'dormitorio' then 'el mueble del dormitorio' when 'living' then 'el mueble del living'
              when 'home_office' then 'el escritorio' when 'bano' then 'el mueble del baño' when 'vestidor' then 'el vestidor' when 'placard' then 'el placard'
              else 'tu mueble' end;
    de_trab := case when trab like 'el %' then 'del ' || substr(trab, 4) else 'de ' || trab end;
    txt := 'Hola' || case when nom <> '' then ' ' || nom else '' end || ', ' || case
      when r.estado = 'prospecto' and paso = 2 then '¿cómo va? Soy Martín, de Zebrano. Para pasarte el presupuesto ' || de_trab || ' me faltan las medidas y, si podés, una foto del lugar. Mandámelas por acá y te lo armo.'
      when r.estado = 'prospecto' and paso = 5 then '¿seguís con la idea ' || de_trab || '? Si te resulta más fácil, coordinamos una visita para medir y lo charlamos ahí.'
      when r.estado = 'prospecto' then 'te escribo por ' || trab || '. Si lo dejaste para más adelante no hay drama: avisame y lo retomamos cuando quieras.'
      when paso = 2 then '¿cómo va? Soy Martín, de Zebrano. ¿Pudiste ver el presupuesto ' || de_trab || '? Si hay algo que no cierra o querés cambiar algo, decime y lo ajustamos.'
      when paso = 5 then 'vuelvo por el presupuesto ' || de_trab || '. Si el número quedó alto, contame cuánto tenías pensado invertir y vemos qué tocar: material, herrajes o hacerlo por etapas.'
      else '¿seguís con ' || trab || ' en carpeta? Si lo resolviste por otro lado, avisame y no te molesto más. Si sigue en pie, lo retomamos cuando quieras y te actualizo el presupuesto si hace falta.' end;
    insert into agente_propuestas (origen, agente, tipo, titulo, descripcion, prioridad, meta, estado, accion)
    values ('zebrano:embudo:' || r.ref_tipo || ':' || r.ref_id || ':d' || paso, 'cedro', 'contactar_lead',
      'Seguimiento día ' || paso || ' a ' || coalesce(r.cliente, 'cliente') || ' (' || case when r.estado = 'prospecto' then 'consulta' else 'cotización' end || ')',
      coalesce(r.trabajo, trab) || ' · ' || r.dias || ' días' || coalesce(' · $' || replace(to_char(round(r.monto), 'FM999G999G999'), ',', '.'), '') ||
        case when r.telefono is null then ' · sin teléfono cargado' else '' end || '. Borrador para tu dale: no se envía solo.',
      case when paso = 10 then 'alta' else 'media' end, 'Cerrar cotizaciones abiertas (embudo)', 'nueva',
      jsonb_build_object('canal', 'whatsapp', 'telefono', r.telefono, 'texto', txt, 'paso', paso, 'embudo', true,
        case when r.ref_tipo = 'proyecto' then 'proyecto_id' else 'prospecto_id' end, r.ref_id))
    on conflict (origen) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.embudo_programar() from public, anon, authenticated;

-- ── Plantillas y lista de precios ────────────────────────────────────────────
create table public.cotiz_plantillas (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique,
  nombre text not null,
  descripcion text,
  unidad text not null check (unidad in ('ml', 'm2', 'unidad')),
  precio_unidad numeric check (precio_unidad > 0),       -- sin IVA, cliente final; null = sin precio aprobado
  minimo numeric check (minimo >= 0),
  fuente text,
  precio_aprobado_at timestamptz,
  precio_aprobado_por uuid,
  orden int not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.cotiz_plantillas enable row level security;
create policy cotiz_plantillas_sel on public.cotiz_plantillas for select to authenticated using (es_empleado());
grant select on public.cotiz_plantillas to authenticated;

insert into public.cotiz_plantillas (clave, nombre, descripcion, unidad, orden) values
  ('cocina', 'Cocina (bajo mesada + alacena)', 'Melamina blanca 18 mm, bajo mesada con alacena. Se mide en metros de bajo mesada.', 'ml', 10),
  ('placard_interior', 'Interior de placard', 'Torres con cajones, colgado y estantes en melamina blanca, para nicho existente.', 'ml', 20),
  ('placard_frente_corredizo', 'Frente de placard corredizo', 'Puertas corredizas de melamina 18 mm, perfilería de aluminio, sin espejo.', 'ml', 30),
  ('vestidor', 'Vestidor', 'Interior completo (cajones, colgado, zapatero) en melamina blanca.', 'ml', 40),
  ('vanitory', 'Vanitory', 'Bajo mesada de baño en melamina blanca (laqueado aparte).', 'ml', 50),
  ('mueble_tv', 'Mueble de TV / rack', 'Bajo con puertas y torres de estantes en melamina.', 'ml', 60),
  ('biblioteca', 'Biblioteca', 'Biblioteca de piso a 2 m de alto en melamina.', 'ml', 70),
  ('estante_flotante', 'Estante flotante 36 mm', 'Estante regruesado con ménsulas invisibles.', 'ml', 80),
  ('escritorio', 'Escritorio', 'Escritorio en melamina.', 'unidad', 90),
  ('mesa', 'Mesa', 'Mesa de comedor o cocina.', 'unidad', 100);

-- Proponer cambios de precio (admin, gestión o ventas). Queda como propuesta de Nogal hasta el "dale".
-- p_cambios: [{ "clave": "cocina", "precio_unidad": 800000, "minimo": 500000, "fuente": "..." }]
create or replace function public.cotiz_proponer_precios(p_cambios jsonb, p_motivo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare c jsonb; pl record; norm jsonb := '[]'::jsonb; lineas text := ''; id uuid; fmt text := 'FM999G999G999';
begin
  if not es_empleado() or coalesce(get_mi_rol(), '') not in ('admin', 'gestion', 'ventas') then raise exception 'Solo admin, gestión o ventas'; end if;
  if jsonb_typeof(p_cambios) <> 'array' or jsonb_array_length(p_cambios) = 0 then raise exception 'Sin cambios'; end if;
  for c in select * from jsonb_array_elements(p_cambios) loop
    select * into pl from cotiz_plantillas where clave = c->>'clave';
    if pl.id is null then raise exception 'Plantilla % no existe', c->>'clave'; end if;
    if c ? 'precio_unidad' and coalesce((c->>'precio_unidad')::numeric, 0) <= 0 then raise exception 'Precio inválido para %', pl.nombre; end if;
    if c ? 'minimo' and (c->>'minimo')::numeric < 0 then raise exception 'Mínimo inválido para %', pl.nombre; end if;
    norm := norm || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('clave', pl.clave, 'nombre', pl.nombre, 'unidad', pl.unidad,
      'precio_de', pl.precio_unidad, 'precio_unidad', (c->>'precio_unidad')::numeric, 'minimo_de', pl.minimo, 'minimo', (c->>'minimo')::numeric, 'fuente', c->>'fuente')));
    lineas := lineas || E'\n• ' || pl.nombre || ': ' ||
      case when c ? 'precio_unidad' then coalesce('$' || replace(to_char(pl.precio_unidad, fmt), ',', '.'), 'sin precio') || ' → $' || replace(to_char((c->>'precio_unidad')::numeric, fmt), ',', '.') || ' por ' || pl.unidad else '' end ||
      case when c ? 'minimo' then case when c ? 'precio_unidad' then '; ' else '' end || 'mínimo ' || coalesce('$' || replace(to_char(pl.minimo, fmt), ',', '.'), '—') || ' → $' || replace(to_char((c->>'minimo')::numeric, fmt), ',', '.') else '' end;
  end loop;
  insert into agente_propuestas (origen, agente, tipo, titulo, descripcion, prioridad, meta, estado, accion)
  values ('zebrano:precio:' || gen_random_uuid(), 'nogal', 'cambio_precio',
    'Lista de precios: ' || jsonb_array_length(norm) || ' cambio' || case when jsonb_array_length(norm) > 1 then 's' else '' end,
    coalesce(nullif(btrim(p_motivo), '') || '.', 'Cambio de precios del cotizador por plantillas.') || ' Precios sin IVA, cliente final.' || lineas,
    'media', 'Cotizar rápido con precios aprobados', 'nueva',
    jsonb_build_object('cambios', norm, 'motivo', p_motivo, 'pedido_por', auth.uid()))
  returning agente_propuestas.id into id;
  return id;
end $$;
revoke execute on function public.cotiz_proponer_precios(jsonb, text) from public, anon;
grant execute on function public.cotiz_proponer_precios(jsonb, text) to authenticated;

-- Al aprobar (Oficina o Alfred) se aplica el cambio. Descartada: no pasa nada.
create or replace function public.tg_propuesta_precio()
returns trigger language plpgsql security definer set search_path = public as $$
declare c jsonb;
begin
  if new.tipo = 'cambio_precio' and new.estado = 'ejecutada' and old.estado is distinct from 'ejecutada' then
    for c in select * from jsonb_array_elements(coalesce(new.accion->'cambios', '[]'::jsonb)) loop
      update cotiz_plantillas set
        precio_unidad = coalesce((c->>'precio_unidad')::numeric, precio_unidad),
        minimo = case when c ? 'minimo' then (c->>'minimo')::numeric else minimo end,
        fuente = coalesce(c->>'fuente', fuente),
        precio_aprobado_at = now(), precio_aprobado_por = new.resuelta_por, updated_at = now()
      where clave = c->>'clave';
    end loop;
  end if;
  return null;
end $$;
revoke execute on function public.tg_propuesta_precio() from public, anon, authenticated;
create trigger propuesta_precio_au after update of estado on public.agente_propuestas for each row execute function tg_propuesta_precio();

-- Guardar una cotización hecha con plantillas: crea el cliente (si es nuevo) y el proyecto en Cotizado. Entra al embudo.
create or replace function public.cotiz_plantilla_guardar(p_cliente_id uuid, p_cliente_nombre text, p_telefono text, p_nombre text,
  p_tipo_trabajo text, p_monto numeric, p_detalle text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := p_cliente_id; pid uuid; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not es_empleado() or coalesce(get_mi_rol(), '') not in ('admin', 'gestion', 'ventas') then raise exception 'Solo admin, gestión o ventas'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'Monto inválido'; end if;
  if cid is null then
    if nullif(btrim(p_cliente_nombre), '') is null then raise exception 'Falta el cliente'; end if;
    insert into clientes (nombre, telefono, origen_lead) values (btrim(p_cliente_nombre), nullif(btrim(p_telefono), ''), 'otro') returning id into cid;
  end if;
  insert into proyectos (cliente_id, nombre, tipo_trabajo, estado, fecha_creacion, fecha_cotizado, valor_estimado, notas_internas, origen_cotizacion, validez_hasta)
  values (cid, left(coalesce(nullif(btrim(p_nombre), ''), 'Cotización por plantillas'), 200),
    case when p_tipo_trabajo in ('dormitorio','cocina','living','home_office','bano','vestidor','custom') then p_tipo_trabajo else 'custom' end,
    'cotizado', hoy, hoy, round(p_monto), left(p_detalle, 4000), 'plantillas',
    hoy + coalesce((select valor::int from cotiz_parametros where clave = 'validez_presupuesto_dias'), 14))
  returning id into pid;
  return pid;
end $$;
revoke execute on function public.cotiz_plantilla_guardar(uuid, text, text, text, text, numeric, text) from public, anon;
grant execute on function public.cotiz_plantilla_guardar(uuid, text, text, text, text, numeric, text) to authenticated;

-- ── Avisos de seña y cobro pendiente ─────────────────────────────────────────
-- Seña: proyecto Aprobado sin seña (anticipo 50 % según las condiciones del presupuesto), días desde la aprobación.
-- Cobro: proyecto entregado con saldo (días desde la entrega) o pago cargado como pendiente con vencimiento pasado.
-- Si el proyecto no tiene monto (o fecha) se avisa igual ("sin monto", "sin fecha"): no se inventa un saldo ni un atraso.
create or replace function public.avisos_cobro()
returns jsonb language sql stable security definer set search_path = public as $$
  with hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d),
  cob as (
    select proyecto_id, sum(monto) filter (where estado in ('recibido','verificado','pagado','acreditado','aprobado')) as cobrado
    from pagos where proyecto_id is not null group by 1
  ),
  p as (
    select p.id, p.nombre, p.estado, c.nombre as cliente, coalesce(p.valor_final, p.valor_estimado) as monto, coalesce(cob.cobrado, 0) as cobrado,
           p.fecha_aprobado, p.fecha_entrega_real
    from proyectos p left join clientes c on c.id = p.cliente_id left join cob on cob.proyecto_id = p.id
    where not p.historico
  ),
  av as (
    select 'sena' as tipo, id as proyecto_id, cliente, nombre,
           case when monto is null then null else greatest(round(monto * 0.5) - cobrado, 0) end as monto,
           (select d from hoy) - fecha_aprobado as dias_atraso
    from p where estado = 'aprobado' and (monto is null or cobrado < round(monto * 0.5))
    union all
    select 'cobro', id, cliente, nombre, case when monto is null then null else monto - cobrado end,
           (select d from hoy) - fecha_entrega_real
    from p where estado = 'entregado' and (monto is null or monto - cobrado > 0)
    union all
    select 'cobro', pg.proyecto_id, c.nombre, coalesce(pr.nombre, pg.concepto), pg.monto, (select d from hoy) - pg.fecha_vencimiento
    from pagos pg left join proyectos pr on pr.id = pg.proyecto_id left join clientes c on c.id = coalesce(pg.cliente_id, pr.cliente_id)
    where pg.estado = 'pendiente' and pg.fecha_vencimiento < (select d from hoy)
  )
  select case when es_empleado() and coalesce(get_mi_rol(), '') in ('admin', 'gestion', 'ventas')
    then coalesce((select jsonb_agg(to_jsonb(av) order by (av.monto is null), av.dias_atraso desc nulls last) from av), '[]'::jsonb) end;
$$;
revoke execute on function public.avisos_cobro() from public, anon;
grant execute on function public.avisos_cobro() to authenticated;

-- ── Negocio: facturado/cobrado solo con datos reales ─────────────────────────
-- Cobrado = pagos recibidos + Mercado Pago aprobados + ingresos de Finanzas (lo mismo que kpi_negocio_mensual.facturado).
-- Vendido = proyectos aprobados en el año con monto. Sin registros → null ("sin datos"), nunca $0 inventado.
create or replace function public.negocio_resumen(p_anio int default extract(year from now())::int)
returns jsonb language sql stable security definer set search_path = public as $$
  with cobros as (
    select monto * case when coalesce(moneda, 'ARS') = 'USD' then coalesce((select oficial_venta from tipos_cambio where oficial_venta is not null and fecha <= fecha_recibido order by fecha desc limit 1), 1) else 1 end as ars
    from pagos where estado in ('recibido','verificado','pagado','acreditado','aprobado') and extract(year from fecha_recibido) = p_anio
    union all select monto from pagos_online where estado in ('approved','aprobado','pagado','acreditado') and extract(year from confirmado_at) = p_anio
    union all select monto from finanzas_movimientos where tipo = 'ingreso' and estado <> 'rechazado' and extract(year from fecha) = p_anio
  ), vend as (
    select coalesce(valor_final, valor_estimado) as m from proyectos
    where not historico and extract(year from fecha_aprobado) = p_anio and estado in ('aprobado','sena_pagada','en_fabricacion','entregado')
  )
  select case when es_empleado() and coalesce(get_mi_rol(), '') in ('admin', 'gestion') then jsonb_build_object(
    'anio', p_anio,
    'cobrado_ars', (select round(sum(ars)) from cobros), 'cobros', (select count(*) from cobros),
    'vendido_ars', (select round(sum(m)) from vend where m is not null), 'ventas', (select count(*) from vend), 'ventas_sin_monto', (select count(*) from vend where m is null),
    'dolar', (select oficial_venta from tipos_cambio where oficial_venta is not null order by fecha desc limit 1)) end;
$$;
revoke execute on function public.negocio_resumen(int) from public, anon;
grant execute on function public.negocio_resumen(int) to authenticated;

-- REVERTIR (en este orden):
-- drop trigger propuesta_precio_au on agente_propuestas; drop function tg_propuesta_precio(), cotiz_proponer_precios(jsonb,text),
--   cotiz_plantilla_guardar(uuid,text,text,text,text,numeric,text), embudo_programar(), embudo_set_probabilidad(text,uuid,int), avisos_cobro(), negocio_resumen(int);
-- drop view embudo_cotizaciones; drop table embudo_probabilidad, cotiz_plantillas;
-- (las propuestas creadas quedan en agente_propuestas como historial; kpi_negocio_mensual: volver a 20261208_kpi_negocio_mensual.sql)

-- Carga inicial (se hizo por SQL en producción, no es parte de la migración): propuesta 'zebrano:precio:inicial-2026-12-21' de Nogal con
-- 8 precios por metro (mediana de presupuestos reales de conocimiento_cotizaciones, may–jul 2026). Se aplican solo si Martín la aprueba.
