-- =====================================================================
--  0003 · Método de pago + Control de Caja (reportes) + Invitaciones
--  Ejecutar en el SQL Editor después del 0002.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) MÉTODO DE PAGO en cada venta (efectivo / tarjeta)
-- ---------------------------------------------------------------------
alter table public.ventas
  add column if not exists metodo_pago text not null default 'efectivo'
  check (metodo_pago in ('efectivo','tarjeta'));

-- Reemplazamos finalizar_venta para recibir el método de pago.
drop function if exists public.finalizar_venta(jsonb);

create or replace function public.finalizar_venta(
  p_items jsonb,
  p_metodo_pago text default 'efectivo'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_negocio_id uuid := public.auth_negocio_id();
  v_uid        uuid := auth.uid();
  v_venta_id   uuid;
  v_total      numeric(12,2) := 0;
  v_item       jsonb;
  v_producto   public.productos%rowtype;
  v_cantidad   int;
  v_metodo     text := lower(coalesce(p_metodo_pago, 'efectivo'));
begin
  if v_negocio_id is null then
    raise exception 'Usuario sin negocio asignado';
  end if;
  if v_metodo not in ('efectivo','tarjeta') then
    v_metodo := 'efectivo';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'El carrito está vacío';
  end if;

  insert into public.ventas (negocio_id, usuario_id, total, metodo_pago)
  values (v_negocio_id, v_uid, 0, v_metodo)
  returning id into v_venta_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_cantidad := (v_item ->> 'cantidad')::int;

    select * into v_producto
    from public.productos
    where id = (v_item ->> 'producto_id')::uuid
      and negocio_id = v_negocio_id
    for update;

    if not found then
      raise exception 'Producto inexistente o de otro negocio';
    end if;
    if v_producto.stock < v_cantidad then
      raise exception 'Stock insuficiente para "%": disponible %, requerido %',
        v_producto.nombre, v_producto.stock, v_cantidad;
    end if;

    update public.productos set stock = stock - v_cantidad where id = v_producto.id;

    insert into public.detalles_venta (venta_id, producto_id, cantidad, precio_unitario)
    values (v_venta_id, v_producto.id, v_cantidad, v_producto.precio);

    v_total := v_total + (v_cantidad * v_producto.precio);
  end loop;

  update public.ventas set total = v_total where id = v_venta_id;
  return v_venta_id;
end;
$$;

grant execute on function public.finalizar_venta(jsonb, text) to authenticated;


-- ---------------------------------------------------------------------
-- 2) CONTROL DE CAJA · resumen agregado por período
--    Devuelve JSON con: efectivo, tarjeta, total, num_ventas,
--    movimientos por cajero y productos vendidos.
-- ---------------------------------------------------------------------
create or replace function public.caja_resumen(p_desde timestamptz, p_hasta timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_negocio uuid := public.auth_negocio_id();
  v_res     jsonb;
begin
  if v_negocio is null then raise exception 'Sin negocio'; end if;

  -- Totales por método de pago
  select jsonb_build_object(
    'efectivo',  coalesce(sum(total) filter (where metodo_pago = 'efectivo'), 0),
    'tarjeta',   coalesce(sum(total) filter (where metodo_pago = 'tarjeta'), 0),
    'total',     coalesce(sum(total), 0),
    'num_ventas', count(*)
  ) into v_res
  from public.ventas
  where negocio_id = v_negocio and creado_en >= p_desde and creado_en < p_hasta;

  -- Movimientos por cajero
  v_res := v_res || jsonb_build_object('por_cajero', coalesce((
    select jsonb_agg(r) from (
      select jsonb_build_object(
        'cajero',    coalesce(u.nombre, u.username, u.email, '—'),
        'num_ventas', count(v.id),
        'efectivo',  coalesce(sum(v.total) filter (where v.metodo_pago = 'efectivo'), 0),
        'tarjeta',   coalesce(sum(v.total) filter (where v.metodo_pago = 'tarjeta'), 0),
        'total',     coalesce(sum(v.total), 0)
      ) r
      from public.ventas v
      left join public.usuarios u on u.id = v.usuario_id
      where v.negocio_id = v_negocio and v.creado_en >= p_desde and v.creado_en < p_hasta
      group by u.nombre, u.username, u.email
      order by sum(v.total) desc
    ) t
  ), '[]'::jsonb));

  -- Productos vendidos
  v_res := v_res || jsonb_build_object('productos', coalesce((
    select jsonb_agg(r) from (
      select jsonb_build_object(
        'producto', coalesce(p.nombre, 'Producto eliminado'),
        'cantidad', sum(d.cantidad),
        'monto',    sum(d.cantidad * d.precio_unitario)
      ) r
      from public.detalles_venta d
      join public.ventas v on v.id = d.venta_id
      left join public.productos p on p.id = d.producto_id
      where v.negocio_id = v_negocio and v.creado_en >= p_desde and v.creado_en < p_hasta
      group by p.nombre
      order by sum(d.cantidad) desc
    ) t
  ), '[]'::jsonb));

  return v_res;
end;
$$;

grant execute on function public.caja_resumen(timestamptz, timestamptz) to authenticated;


-- ---------------------------------------------------------------------
-- 3) INVITACIONES de cajeros (onboarding seguro, sin colisión)
--    El admin genera un token; el cajero lo acepta creando SU cuenta.
--    Acceso SOLO vía funciones definer (RLS sin políticas => deny directo).
-- ---------------------------------------------------------------------

-- Nombre visible del usuario (NO único; el username sí es único global).
alter table public.usuarios add column if not exists nombre text;
create table if not exists public.invitaciones (
  id           uuid primary key default gen_random_uuid(),
  negocio_id   uuid not null references public.negocios(id) on delete cascade,
  token        text not null unique,
  nombre       text,
  estado       text not null default 'pendiente' check (estado in ('pendiente','aceptada','cancelada')),
  creado_por   uuid references public.usuarios(id),
  creado_en    timestamptz not null default now(),
  expira_en    timestamptz not null default (now() + interval '7 days'),
  aceptada_por uuid references public.usuarios(id),
  aceptada_en  timestamptz
);
alter table public.invitaciones enable row level security; -- sin políticas: acceso solo por RPC

-- Admin genera invitación -> devuelve el token
create or replace function public.crear_invitacion(p_nombre text default null)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_negocio uuid;
  v_token   text := replace(gen_random_uuid()::text, '-', '');
begin
  select negocio_id into v_negocio from public.usuarios where id = auth.uid() and rol = 'admin';
  if v_negocio is null then raise exception 'Solo un administrador puede invitar'; end if;

  insert into public.invitaciones (negocio_id, token, nombre, creado_por)
  values (v_negocio, v_token, nullif(trim(p_nombre), ''), auth.uid());
  return v_token;
end;
$$;

-- Admin lista sus invitaciones pendientes
create or replace function public.listar_invitaciones()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_negocio uuid;
begin
  select negocio_id into v_negocio from public.usuarios where id = auth.uid() and rol = 'admin';
  if v_negocio is null then raise exception 'Solo administradores'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id, 'nombre', nombre, 'token', token,
      'estado', estado, 'expira_en', expira_en
    ) order by creado_en desc)
    from public.invitaciones
    where negocio_id = v_negocio and estado = 'pendiente' and expira_en > now()
  ), '[]'::jsonb);
end;
$$;

-- Cualquiera (anónimo) puede VER los datos públicos de una invitación por token
create or replace function public.ver_invitacion(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_inv public.invitaciones%rowtype;
  v_negocio_nombre text;
begin
  select * into v_inv from public.invitaciones where token = p_token;
  if not found then
    return jsonb_build_object('valida', false, 'motivo', 'Invitación inexistente');
  end if;
  if v_inv.estado <> 'pendiente' then
    return jsonb_build_object('valida', false, 'motivo', 'La invitación ya fue usada o cancelada');
  end if;
  if v_inv.expira_en <= now() then
    return jsonb_build_object('valida', false, 'motivo', 'La invitación expiró');
  end if;

  select nombre into v_negocio_nombre from public.negocios where id = v_inv.negocio_id;
  return jsonb_build_object(
    'valida', true,
    'negocio', v_negocio_nombre,
    'nombre', v_inv.nombre
  );
end;
$$;

-- El cajero (ya autenticado con SU cuenta recién creada) acepta la invitación
create or replace function public.aceptar_invitacion(p_token text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_inv   public.invitaciones%rowtype;
  v_uid   uuid := auth.uid();
  v_email text := auth.jwt() ->> 'email';
begin
  if v_uid is null then raise exception 'Debés iniciar sesión'; end if;

  select * into v_inv from public.invitaciones where token = p_token for update;
  if not found or v_inv.estado <> 'pendiente' or v_inv.expira_en <= now() then
    raise exception 'Invitación inválida o expirada';
  end if;
  if exists (select 1 from public.usuarios where id = v_uid) then
    raise exception 'Tu cuenta ya pertenece a un negocio';
  end if;

  -- username queda NULL (login por email); 'nombre' es la etiqueta visible.
  insert into public.usuarios (id, negocio_id, email, nombre, rol)
  values (v_uid, v_inv.negocio_id, v_email, v_inv.nombre, 'cajero');

  update public.invitaciones
  set estado = 'aceptada', aceptada_por = v_uid, aceptada_en = now()
  where id = v_inv.id;
end;
$$;

-- Admin cancela una invitación pendiente
create or replace function public.cancelar_invitacion(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_negocio uuid;
begin
  select negocio_id into v_negocio from public.usuarios where id = auth.uid() and rol = 'admin';
  if v_negocio is null then raise exception 'Solo administradores'; end if;
  update public.invitaciones set estado = 'cancelada'
  where id = p_id and negocio_id = v_negocio and estado = 'pendiente';
end;
$$;

-- Nota: 'username' en usuarios ahora puede repetir nombre entre negocios solo si
-- viene de una invitación (lo guardamos como etiqueta). El login de cajeros
-- invitados es por EMAIL (único). El alta rápida por username sigue siendo única global.

grant execute on function public.crear_invitacion(text)     to authenticated;
grant execute on function public.listar_invitaciones()      to authenticated;
grant execute on function public.ver_invitacion(text)       to anon, authenticated;
grant execute on function public.aceptar_invitacion(text)   to authenticated;
grant execute on function public.cancelar_invitacion(uuid)  to authenticated;
