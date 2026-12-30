-- Auditoría 23/11 y 30/12/2026: un empleado desactivado conservaba su rol en la base, y RRHH podía ascenderse a admin.

-- 1. Todos los chequeos de rol exigen empleado activo (igual que es_empleado()).
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.empleados where auth_user_id = auth.uid() and coalesce(activo, true) and rol = 'admin');
$$;
create or replace function public.es_ventas() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.empleados where auth_user_id = auth.uid() and coalesce(activo, true) and rol = 'ventas');
$$;
create or replace function public.es_rrhh() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.empleados where auth_user_id = auth.uid() and coalesce(activo, true) and rol = 'rrhh');
$$;
create or replace function public.es_taller() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.empleados where auth_user_id = auth.uid() and coalesce(activo, true)
    and rol = any(array['carpintero','carpintero_oficial','ayudante','taller']));
$$;
create or replace function public.get_mi_rol() returns text
language sql stable security definer set search_path to 'public' as $$
  select rol from public.empleados where auth_user_id = auth.uid() and coalesce(activo, true) limit 1;
$$;

-- 2. Solo un admin toca rol, cuenta de acceso o activo. Service role y SQL directo quedan afuera del control.
create or replace function public.empleados_proteger_acceso() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or es_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if new.auth_user_id is not null or new.rol = 'admin' then
      raise exception 'Solo un admin puede dar acceso o rol de admin' using errcode = '42501';
    end if;
  elsif (new.rol, new.auth_user_id, new.activo) is distinct from (old.rol, old.auth_user_id, old.activo) then
    raise exception 'Solo un admin puede cambiar rol, cuenta o estado de un empleado' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists empleados_proteger_acceso on public.empleados;
create trigger empleados_proteger_acceso before insert or update on public.empleados
  for each row execute function public.empleados_proteger_acceso();

-- 3. Desactivar bloquea la cuenta de Auth y cierra sus sesiones; reactivar la desbloquea.
create or replace function public.empleados_sincronizar_auth() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.auth_user_id is null or coalesce(new.activo, true) = coalesce(old.activo, true) then return null; end if;
  if coalesce(new.activo, true) then
    update auth.users set banned_until = null where id = new.auth_user_id;
  else
    update auth.users set banned_until = now() + interval '100 years' where id = new.auth_user_id;
    delete from auth.sessions where user_id = new.auth_user_id;
  end if;
  return null;
end $$;
drop trigger if exists empleados_sincronizar_auth on public.empleados;
create trigger empleados_sincronizar_auth after update of activo on public.empleados
  for each row execute function public.empleados_sincronizar_auth();
revoke all on function public.empleados_proteger_acceso(), public.empleados_sincronizar_auth() from public, anon, authenticated;

-- 4. Los que ya estaban desactivados.
update auth.users u set banned_until = now() + interval '100 years'
  from public.empleados e where e.auth_user_id = u.id and e.activo = false;
delete from auth.sessions s using public.empleados e where e.auth_user_id = s.user_id and e.activo = false;
