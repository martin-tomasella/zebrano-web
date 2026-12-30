-- 30/12/2026: copia diaria fuera de Supabase (aprobada por Martín), sin claves internas.
create or replace function public.respaldo_objetos() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'ruta', name, 'bytes', (metadata->>'size')::bigint,
           'reciente', coalesce(updated_at, created_at) > now() - interval '26 hours') order by created_at), '[]')
  from storage.objects where metadata ? 'size' and bucket_id <> 'respaldos';
$$;
revoke all on function public.respaldo_objetos() from public, anon, authenticated;
grant execute on function public.respaldo_objetos() to service_role;

create or replace function public.respaldo_verificar() returns text
language plpgsql set search_path to 'public' as $$
declare
  h timestamptz := (select max(coalesce(updated_at, created_at)) from storage.objects where bucket_id = 'respaldos' and name like 'horario/%');
  e jsonb := (select valor from zebrano_contexto where clave = 'respaldo_externo');
  aviso text := nullif(concat_ws(' ',
    case when h is null or h < now() - interval '2 hours' then 'Respaldo: sin copia horaria desde ' || coalesce(to_char(h at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'), 'nunca') || '.' end,
    case when e is null or (e->>'at')::timestamptz < now() - interval '26 hours' then 'Respaldo: sin copia externa desde ' || coalesce(to_char((e->>'at')::timestamptz at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'), 'nunca') || '.' end,
    case when (e->>'pendientes')::int > 0 then 'Respaldo: faltan copiar ' || (e->>'pendientes') || ' archivos afuera.' end), '');
begin
  update agentes set updated_at = now(), bloqueo = aviso
   where slug = 'zebrano' and (bloqueo is null or bloqueo like 'Respaldo:%') and bloqueo is distinct from aviso;
  return coalesce(aviso, 'respaldos al día');
end $$;
revoke all on function public.respaldo_verificar() from public, anon, authenticated;

select cron.schedule('respaldo-externo', '37 3 * * *', $$
  select net.http_post(url := 'https://xsciujuvkbubnhhnpcix.supabase.co/functions/v1/respaldo-datos',
    headers := jsonb_build_object('Content-Type','application/json','x-kb-secret', public.kb_sync_secret()),
    body := '{"externo":true}'::jsonb, timeout_milliseconds := 300000) $$);
