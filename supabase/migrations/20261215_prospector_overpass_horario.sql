-- Orden #8, punto 3: el descubrimiento (Overpass) daba HTTP 502 todos los lunes desde el 09/11.
-- Causa: overpass-api.de responde "502 ... server is currently at capacity" a las 11:00 UTC (mediodía europeo,
-- su hora pico). Probado el 15/12 a las 02:00 UTC: la misma consulta responde 200 con 825 resultados en 26 s.
-- 1) El pedido semanal pasa a las 04:00 UTC (01:00 en Argentina), hora de poca carga.
-- 2) La consulta declara menos recursos ([timeout:60][maxsize:64 MB] en vez de timeout 90 y 512 MB por defecto),
--    lo que facilita que Overpass la acepte; las respuestas reales pesan ~250 KB.
-- 3) Reintento a las 06:00 UTC solo si el pedido de esa semana falló (mismo segmento: la rotación es por semana).
-- No se tocó nada de envío: la etapa "escribir" solo genera borradores que esperan aprobación.

create or replace function public.prosp_descubrir_pedir(p_segmento text DEFAULT NULL::text, p_limite integer DEFAULT 2000)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c record; s jsonb; bbox text; filtros text := ''; f text; rid bigint;
begin
  if auth.uid() is not null and not public.es_empleado() then raise exception 'no autorizado'; end if;
  select * into c from prosp_config where id = 1;
  if p_segmento is not null then
    select x into s from jsonb_array_elements(c.segmentos) x where x->>'codigo' = p_segmento;
  else
    s := c.segmentos -> ((extract(epoch from now()) / 604800)::int % jsonb_array_length(c.segmentos));
  end if;
  if s is null then raise exception 'Segmento inexistente: %', p_segmento; end if;
  select substr(z, 6) into bbox from unnest(c.zonas) z where z like 'bbox:%' limit 1;
  if bbox is null then raise exception 'Falta una zona "bbox:sur,oeste,norte,este" en prosp_config.zonas'; end if;
  for f in select jsonb_array_elements_text(s->'osm') loop
    filtros := filtros || format('nwr["%s"="%s"](%s);', split_part(f, '=', 1), split_part(f, '=', 2), bbox);
  end loop;
  rid := net.http_get(url := 'https://overpass-api.de/api/interpreter',
    params := jsonb_build_object('data', format('[out:json][timeout:60][maxsize:67108864];(%s);out center tags %s;', filtros, p_limite)),
    headers := '{"User-Agent":"zebrano-prospector/1.0"}'::jsonb, timeout_milliseconds := 120000);
  insert into prosp_pedidos (request_id, segmento) values (rid, s->>'codigo');
  return jsonb_build_object('pedido', rid, 'segmento', s->>'codigo');
end $function$;

select cron.alter_job((select jobid from cron.job where jobname = 'prospector-descubrir'), schedule := '0 4 * * 1');
select cron.schedule('prospector-descubrir-reintento', '0 6 * * 1', $$
  select prosp_descubrir_pedir()
  where (select error from prosp_pedidos where created_at > now() - interval '3 hours' order by created_at desc limit 1) is not null
$$);
