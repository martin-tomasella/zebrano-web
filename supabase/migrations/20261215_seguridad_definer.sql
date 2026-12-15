-- Orden #8, punto 1: vista SECURITY DEFINER y funciones SECURITY DEFINER ejecutables por authenticated.
--
-- A) personal_nombres: la vista corría con permisos del dueño para que cualquier empleado viera
--    nombre/puesto del personal sin ver sueldos ni datos personales (personal solo es legible por admin/rrhh).
--    Ahora la vista es security_invoker y lee de personal_nombres_lista(), una función SECURITY DEFINER
--    chica, con search_path fijo, que devuelve solo esas 5 columnas y solo a empleados (o service_role).
--    HorasTrabajo.jsx sigue usando from('personal_nombres') igual que antes.
--
-- B) Las 23 funciones SECURITY DEFINER (todas ya tenían search_path=public fijo):
--    QUEDAN ejecutables por authenticated (necesario):
--      es_admin, es_empleado, es_rrhh, es_taller, es_ventas, get_mi_rol -> se usan en ~300 políticas RLS;
--        las políticas se evalúan con el rol del usuario, sin EXECUTE se rompe todo el ERP. Solo devuelven
--        un booleano/rol del propio usuario.
--      ot_avance, ot_entregar, ot_iniciar, ot_reordenar -> los llama Produccion/Proyectos; validan
--        puede_gestionar_produccion() adentro.
--      prospector_correr, prosp_descubrir_pedir, relevar_mercado_ahora -> botones de Prospeccion/Mercado;
--        validan es_empleado() adentro.
--      v_tiempos_ciclo_promedio, v_tiempos_ciclo_proyectos -> Metricas.jsx; validan admin/ventas.
--    SE LES SACA EXECUTE a anon/authenticated/PUBLIC (nadie logueado las llama; service_role y postgres siguen):
--      puede_gestionar_produccion -> solo la llaman las ot_* (que corren como dueño).
--      prosp_descubrir_procesar -> solo la llama el cron (postgres).
--      v_dashboard_financiero, v_margen_proyectos, v_pnl_mensual -> sin uso en el front ni en edge functions.
--      v_ot_activas, v_pipeline_resumen, v_resumen_operacional -> solo zebrano-leader (service_role).

create or replace function public.personal_nombres_lista()
returns table (id uuid, nombre text, puesto text, es_operario boolean, activo boolean)
language sql stable security definer set search_path = public
as $$
  select p.id, p.nombre, p.puesto, p.es_operario, p.activo
  from public.personal p
  where public.es_empleado() or auth.role() = 'service_role';
$$;
revoke all on function public.personal_nombres_lista() from public, anon;
grant execute on function public.personal_nombres_lista() to authenticated, service_role;

create or replace view public.personal_nombres with (security_invoker = true) as
  select id, nombre, puesto, es_operario, activo from public.personal_nombres_lista();
revoke all on public.personal_nombres from anon;
grant select on public.personal_nombres to authenticated, service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'public.puede_gestionar_produccion()',
    'public.prosp_descubrir_procesar()',
    'public.v_dashboard_financiero()',
    'public.v_margen_proyectos()',
    'public.v_pnl_mensual()',
    'public.v_ot_activas()',
    'public.v_pipeline_resumen()',
    'public.v_resumen_operacional()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
