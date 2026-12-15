-- Orden #8, punto 2: el cron mercado-relevamiento solo dispara un net.http_post asincrónico, así que
-- pg_cron siempre lo marcaba 'succeeded' aunque la edge function fallara (desde el 21/10 no hay precios:
-- faltan ML_CLIENT_ID/ML_CLIENT_SECRET y no hay token en ml_oauth_tokens).
-- mercado_verificar() corre 20 minutos después y tira excepción si el relevamiento no dejó precios de hoy:
-- en cron.job_run_details queda status='failed' con el motivo.
create or replace function public.mercado_verificar()
returns text language plpgsql set search_path = public
as $$
declare e jsonb := (select valor from zebrano_contexto where clave = 'mercado_relevamiento');
        n int := (select count(*) from mercado_precios where created_at > now() - interval '1 hour');
begin
  if n = 0 then
    raise exception 'Relevamiento de mercado sin precios nuevos: %', coalesce(e->>'error', e::text, 'sin estado');
  end if;
  return n || ' precios nuevos';
end $$;
revoke all on function public.mercado_verificar() from public, anon, authenticated;

select cron.schedule('mercado-verificar', '20 5 * * 1', $$ select mercado_verificar() $$);
