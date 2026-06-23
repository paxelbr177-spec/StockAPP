-- =====================================================================
--  0002 · Gestión de CAJEROS por el admin (username + password)
--  El admin crea cajeros con un usuario/clave que él elige.
--  Flujo seguro SIN service_role:
--    1) el front crea el auth user con un cliente temporal (signUp)
--    2) esta función (SECURITY DEFINER) valida que quien llama es admin
--       y vincula al cajero a SU negocio.
--  Ejecuta este archivo en el SQL Editor después del 0001.
-- =====================================================================

-- Username para login de cajeros (los admin entran por email; username = null)
alter table public.usuarios add column if not exists username text unique;

-- --------------------------------------------------------------
-- Vincula un auth user recién creado como cajero del negocio del admin.
-- --------------------------------------------------------------
create or replace function public.crear_cajero(
  p_uid uuid, p_username text, p_email text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_negocio_id uuid;
begin
  -- Quien llama DEBE ser admin
  select negocio_id into v_negocio_id
  from public.usuarios
  where id = auth.uid() and rol = 'admin';

  if v_negocio_id is null then
    raise exception 'Solo un administrador puede crear cajeros';
  end if;
  if exists (select 1 from public.usuarios where id = p_uid) then
    raise exception 'Ese usuario ya está registrado';
  end if;
  if exists (select 1 from public.usuarios where username = lower(p_username)) then
    raise exception 'El nombre de usuario "%" ya existe', p_username;
  end if;

  insert into public.usuarios (id, negocio_id, email, username, rol)
  values (p_uid, v_negocio_id, p_email, lower(p_username), 'cajero');
end;
$$;

-- --------------------------------------------------------------
-- Quita un cajero del negocio (solo admin). No borra el auth user
-- (eso requiere service_role); queda inactivo sin fila en usuarios.
-- --------------------------------------------------------------
create or replace function public.eliminar_cajero(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_negocio_id uuid;
begin
  select negocio_id into v_negocio_id
  from public.usuarios
  where id = auth.uid() and rol = 'admin';

  if v_negocio_id is null then
    raise exception 'Solo un administrador puede eliminar cajeros';
  end if;

  delete from public.usuarios
  where id = p_uid and negocio_id = v_negocio_id and rol = 'cajero';
end;
$$;

grant execute on function public.crear_cajero(uuid, text, text) to authenticated;
grant execute on function public.eliminar_cajero(uuid)           to authenticated;
