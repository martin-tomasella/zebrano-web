-- Auditoría 30/12/2026: respaldo horario de los datos y aviso visible cuando falla la copia de facturas a Drive.

-- Una sola consulta = una foto consistente. Quedan afuera los tokens de acceso (se vuelven a obtener reconectando).
-- ponytail: exporta todo en memoria; con la base en ~8 MB sobra. Pasar a pg_dump externo si supera ~50 MB.
create or replace function public.respaldo_exportar() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare t text; filas jsonb; r jsonb := '{}';
begin
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('google_oauth_tokens','tiktok_oauth_tokens','ml_oauth_tokens','oauth_estados','_policies_backup_20261104') loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x', t) into filas;
    r := r || jsonb_build_object(t, filas);
  end loop;
  return r;
end $$;
revoke all on function public.respaldo_exportar() from public, anon, authenticated;
grant execute on function public.respaldo_exportar() to service_role;

-- Sin políticas de Storage: solo lo lee service role.
insert into storage.buckets (id, name, public) values ('respaldos', 'respaldos', false) on conflict (id) do nothing;

-- El cron de pg_net siempre figura 'succeeded'. Estos chequeos corren después y fallan con el motivo si no hubo resultado.
create or replace function public.respaldo_verificar() returns text
language plpgsql set search_path to 'public' as $$
declare u timestamptz := (select max(coalesce(updated_at, created_at)) from storage.objects where bucket_id = 'respaldos' and name like 'horario/%');
begin
  if u is null or u < now() - interval '2 hours' then raise exception 'Sin respaldo horario desde %', coalesce(u::text, 'nunca'); end if;
  return 'último respaldo ' || u;
end $$;

-- Marca a Guatambú (compras) en la Oficina y limpia su propio aviso cuando se resuelve.
create or replace function public.facturas_drive_verificar() returns text
language plpgsql set search_path to 'public' as $$
declare n int := (select count(*) from facturas_compra where drive_file_id is null and estado <> 'descartada' and created_at < now() - interval '1 day');
begin
  update agentes set updated_at = now(), bloqueo = case when n > 0 then 'Copia a Drive: ' || n || ' factura(s) sin subir. Reconectá Google Drive desde Compras.' end
   where slug = 'guatambu' and (bloqueo is null or bloqueo like 'Copia a Drive:%')
     and bloqueo is distinct from case when n > 0 then 'Copia a Drive: ' || n || ' factura(s) sin subir. Reconectá Google Drive desde Compras.' end;
  return n || ' facturas sin copia';
end $$;
revoke all on function public.respaldo_verificar(), public.facturas_drive_verificar() from public, anon, authenticated;

select cron.schedule('respaldo-horario', '7 * * * *', $$
  select net.http_post(url := 'https://xsciujuvkbubnhhnpcix.supabase.co/functions/v1/respaldo-datos',
    headers := jsonb_build_object('Content-Type','application/json','x-kb-secret', public.kb_sync_secret()),
    body := '{}'::jsonb, timeout_milliseconds := 60000) $$);
select cron.schedule('respaldo-verificar', '20 * * * *', $$ select public.respaldo_verificar() $$);
select cron.schedule('facturas-drive-verificar', '25 22 * * *', $$ select public.facturas_drive_verificar() $$);
