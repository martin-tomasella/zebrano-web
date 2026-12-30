-- 30/12/2026: aviso visible si el respaldo horario se atrasa, y limpieza del log de cron.
-- Antes hacía fallar el cron, que nadie mira: ahora marca a Zebrano (jefe) en la Oficina y limpia su propio aviso.
create or replace function public.respaldo_verificar() returns text
language plpgsql set search_path to 'public' as $$
declare
  h timestamptz := (select max(coalesce(updated_at, created_at)) from storage.objects where bucket_id = 'respaldos' and name like 'horario/%');
  aviso text := case when h is null or h < now() - interval '2 hours'
    then 'Respaldo: sin copia horaria desde ' || coalesce(to_char(h at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'), 'nunca') || '.' end;
begin
  update agentes set updated_at = now(), bloqueo = aviso
   where slug = 'zebrano' and (bloqueo is null or bloqueo like 'Respaldo:%') and bloqueo is distinct from aviso;
  return coalesce(aviso, 'respaldo al día');
end $$;
revoke all on function public.respaldo_verificar() from public, anon, authenticated;

select cron.schedule('limpiar-log-cron', '50 3 * * *', $$ delete from cron.job_run_details where start_time < now() - interval '14 days' $$);
