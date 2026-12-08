-- Números del mes para el tablero "Negocio" de Alfred.
-- Una fila por mes desde enero 2026. Todo en ARS sin IVA y en USD al oficial BCRA promedio del mes.

-- Permite cargar comisiones como gasto (Finanzas → Gasto → Comisión). Solo agrega un valor permitido.
alter table public.finanzas_movimientos drop constraint finanzas_movimientos_categoria_check;
alter table public.finanzas_movimientos add constraint finanzas_movimientos_categoria_check check (categoria = any (array['nomina','servicio','insumo','eventual','facturacion','sena','otro','seguro','herramienta','impuesto','flete','colocacion','herraje','comision']));

create or replace view public.kpi_negocio_mensual with (security_invoker = true) as
with meses as (
  select m::date as mes, (m + interval '1 month')::date as fin
  from generate_series(date '2026-01-01', date_trunc('month', current_date)::date, interval '1 month') m
), tc as (
  select date_trunc('month', fecha)::date as mes, round(avg(oficial_venta), 2) as dolar
  from tipos_cambio where oficial_venta is not null group by 1
), tc_ult as (
  select oficial_venta as dolar from tipos_cambio where oficial_venta is not null order by fecha desc limit 1
), mt as (
  select ms.mes, ms.fin, coalesce(tc.dolar, (select dolar from tc_ult)) as dolar
  from meses ms left join tc using (mes)
), cobros as (           -- cobros registrados (Proyectos → Registrar cobro) + Mercado Pago aprobados
  select date_trunc('month', fecha_recibido)::date as mes, monto, coalesce(moneda, 'ARS') as moneda
  from pagos where estado in ('recibido','verificado','pagado','acreditado','aprobado') and fecha_recibido is not null
  union all
  select date_trunc('month', confirmado_at)::date, monto, coalesce(moneda, 'ARS')
  from pagos_online where estado in ('approved','aprobado','pagado','acreditado') and confirmado_at is not null
  union all
  select date_trunc('month', fecha)::date, monto, 'ARS'
  from finanzas_movimientos where tipo = 'ingreso' and estado <> 'rechazado'
), fact as (
  select c.mes, sum(case when c.moneda = 'USD' then c.monto * mt.dolar else c.monto end) as ars
  from cobros c join mt using (mes) group by 1
), compras as (          -- facturas de compra confirmadas: neto sin IVA = material; percepciones/otros = impuestos
  select date_trunc('month', fecha)::date as mes,
         sum(case when moneda = 'USD' then neto_gravado * coalesce(tc_usd, 1) else neto_gravado end) as material,
         sum(coalesce(percepciones, 0) + coalesce(otros_impuestos, 0)) as impuestos
  from facturas_compra where estado = 'confirmada' group by 1
), manual as (           -- Finanzas → Gasto y caja chica
  select date_trunc('month', fecha)::date as mes, categoria, monto from finanzas_movimientos
  where coalesce(tipo, 'egreso') = 'egreso' and estado <> 'rechazado'
  union all
  select date_trunc('month', fecha)::date, 'insumo', abs(monto) from caja_chica where estado <> 'rechazado'
), man as (
  select mes,
    sum(monto) filter (where categoria in ('insumo','herramienta','flete','herraje')) as material,
    sum(monto) filter (where categoria in ('nomina','colocacion')) as sueldos,
    sum(monto) filter (where categoria = 'comision') as comisiones,
    sum(monto) filter (where categoria = 'impuesto') as impuestos,
    sum(monto) filter (where categoria not in ('insumo','herramienta','flete','herraje','nomina','colocacion','comision','impuesto')) as otros_fijos
  from manual group by 1
), nom as (
  select make_date(periodo_anio, periodo_mes, 1) as mes, sum(total_bruto) as ars from nomina group by 1
), personal_est as (     -- sueldos actuales de Personal ×52/12; solo desde que existe el legajo (oct-2026)
  select date_trunc('month', min(created_at))::date as desde,
         round(sum(sueldo_semanal) filter (where activo) * 52 / 12.0) as ars
  from personal
), fijos as (            -- gastos fijos vigentes, prorrateados por días de vigencia en el mes
  select mt.mes, round(sum(
    (case when g.moneda = 'USD' then g.monto_mensual * mt.dolar else g.monto_mensual end)
    * (least(coalesce(g.hasta + 1, mt.fin), mt.fin) - greatest(coalesce(g.desde, mt.mes), mt.mes))::numeric
    / (mt.fin - mt.mes))) as ars
  from mt join gastos_fijos g
    on coalesce(g.desde, mt.mes) < mt.fin and coalesce(g.hasta + 1, mt.fin) > mt.mes
  group by 1
), t as (
  select mt.mes, mt.dolar,
    round(coalesce(fact.ars, 0)) as facturado_ars,
    round(coalesce(compras.material, 0) + coalesce(man.material, 0)) as materiales_ars,
    round(coalesce(nom.ars, man.sueldos, case when mt.mes >= pe.desde then pe.ars end, 0)) as mano_obra_ars,
    round(coalesce(fijos.ars, 0) + coalesce(man.otros_fijos, 0)) as fijos_ars,
    round(coalesce(man.comisiones, 0)) as comisiones_ars,
    round(coalesce(compras.impuestos, 0) + coalesce(man.impuestos, 0)) as impuestos_ars,
    case when nom.ars is not null then 'nomina'
         when man.sueldos is not null then 'finanzas_movimientos(categoria=nomina/colocacion)'
         when mt.mes >= pe.desde then 'personal.sueldo_semanal×52/12 (estimado, plantel actual)'
         else 'sin dato' end as fuente_mo
  from mt cross join personal_est pe
  left join fact using (mes) left join compras using (mes) left join man using (mes)
  left join nom using (mes) left join fijos using (mes)
)
select mes,
  facturado_ars,
  materiales_ars + mano_obra_ars + fijos_ars + comisiones_ars as costos_ars,
  impuestos_ars,
  dolar as dolar_oficial,
  round(facturado_ars / dolar, 2) as facturado_usd,
  round((materiales_ars + mano_obra_ars + fijos_ars + comisiones_ars) / dolar, 2) as costos_usd,
  round(impuestos_ars / dolar, 2) as impuestos_usd,
  jsonb_build_object(
    'facturado', 'pagos (estado recibido/verificado/pagado, por fecha_recibido) + pagos_online aprobados + finanzas_movimientos tipo=ingreso; USD×dólar del mes',
    'materiales', 'facturas_compra confirmadas (neto_gravado, sin IVA) + finanzas_movimientos/caja_chica categoría insumo/herramienta/flete/herraje',
    'mano_obra', fuente_mo,
    'fijos', 'gastos_fijos vigentes prorrateados por días (USD×dólar del mes) + finanzas_movimientos otras categorías (servicio, seguro, eventual, otro)',
    'comisiones', 'finanzas_movimientos categoria=comision',
    'impuestos', 'facturas_compra percepciones+otros_impuestos + finanzas_movimientos categoria=impuesto (IVA no se cuenta)',
    'dolar', 'tipos_cambio.oficial_venta (BCRA) promedio del mes',
    'detalle_ars', jsonb_build_object('materiales', materiales_ars, 'mano_obra', mano_obra_ars, 'fijos', fijos_ars, 'comisiones', comisiones_ars)
  ) as fuente
from t
order by mes;

revoke all on public.kpi_negocio_mensual from anon, authenticated, public;
grant select on public.kpi_negocio_mensual to service_role;
