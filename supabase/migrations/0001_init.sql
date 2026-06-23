-- =====================================================================
--  MVP STOCK MULTI-TENANT  ·  Esquema + RLS + Funciones transaccionales
--  Pega este archivo completo en el SQL Editor de Supabase y ejecútalo.
-- =====================================================================

create extension if not exists "pgcrypto";

-- =====================================================================
-- 1. TABLAS
-- =====================================================================

create table public.negocios (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null,
  creado_en timestamptz not null default now()
);

-- El id de usuario ES el id de auth.users (relación 1:1 con Supabase Auth).
create table public.usuarios (
  id         uuid primary key references auth.users(id) on delete cascade,
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  email      text not null,
  rol        text not null default 'cajero' check (rol in ('admin','cajero')),
  creado_en  timestamptz not null default now()
);

create table public.productos (
  id           uuid primary key default gen_random_uuid(),
  negocio_id   uuid not null references public.negocios(id) on delete cascade,
  codigo_barras text not null,
  nombre       text not null,
  precio       numeric(12,2) not null default 0,
  stock        integer not null default 0,
  stock_minimo integer not null default 0,
  creado_en    timestamptz not null default now(),
  -- El código de barras es único POR negocio, no globalmente.
  unique (negocio_id, codigo_barras)
);
create index productos_negocio_idx on public.productos (negocio_id);

create table public.ventas (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  usuario_id uuid references public.usuarios(id),
  total      numeric(12,2) not null default 0,
  creado_en  timestamptz not null default now()
);
create index ventas_negocio_idx on public.ventas (negocio_id);

create table public.detalles_venta (
  id              uuid primary key default gen_random_uuid(),
  venta_id        uuid not null references public.ventas(id) on delete cascade,
  producto_id     uuid not null references public.productos(id),
  cantidad        integer not null check (cantidad > 0),
  precio_unitario numeric(12,2) not null
);
create index detalles_venta_idx on public.detalles_venta (venta_id);


-- =====================================================================
-- 2. HELPER DE AISLAMIENTO  (la pieza central del multi-tenant)
--    Devuelve el negocio_id del usuario autenticado.
--    SECURITY DEFINER => salta RLS y evita recursión infinita al
--    consultar la propia tabla 'usuarios' dentro de sus políticas.
-- =====================================================================

create or replace function public.auth_negocio_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select negocio_id from public.usuarios where id = auth.uid();
$$;


-- =====================================================================
-- 3. ROW LEVEL SECURITY
--    Nadie puede ver/tocar filas de otro negocio. Punto.
-- =====================================================================

alter table public.negocios       enable row level security;
alter table public.usuarios       enable row level security;
alter table public.productos      enable row level security;
alter table public.ventas         enable row level security;
alter table public.detalles_venta enable row level security;

-- negocios: solo tu propio negocio
create policy "negocios_select" on public.negocios
  for select using (id = public.auth_negocio_id());

-- usuarios: solo compañeros de tu mismo negocio
create policy "usuarios_select" on public.usuarios
  for select using (negocio_id = public.auth_negocio_id());

-- productos: CRUD completo, siempre acotado al negocio
create policy "productos_all" on public.productos
  for all
  using      (negocio_id = public.auth_negocio_id())
  with check (negocio_id = public.auth_negocio_id());

-- ventas
create policy "ventas_all" on public.ventas
  for all
  using      (negocio_id = public.auth_negocio_id())
  with check (negocio_id = public.auth_negocio_id());

-- detalles_venta: heredan el aislamiento de su venta padre
create policy "detalles_all" on public.detalles_venta
  for all
  using (exists (
    select 1 from public.ventas v
    where v.id = venta_id and v.negocio_id = public.auth_negocio_id()))
  with check (exists (
    select 1 from public.ventas v
    where v.id = venta_id and v.negocio_id = public.auth_negocio_id()));


-- =====================================================================
-- 4. REGISTRO: crea negocio + usuario admin en un solo paso.
--    Se llama desde el cliente JUSTO después del signUp de Supabase.
-- =====================================================================

create or replace function public.crear_negocio_y_admin(p_nombre_negocio text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_negocio_id uuid;
  v_uid   uuid := auth.uid();
  v_email text := auth.jwt() ->> 'email';
begin
  if v_uid is null then
    raise exception 'No autenticado';
  end if;
  if exists (select 1 from public.usuarios where id = v_uid) then
    raise exception 'El usuario ya pertenece a un negocio';
  end if;

  insert into public.negocios (nombre) values (p_nombre_negocio)
  returning id into v_negocio_id;

  insert into public.usuarios (id, negocio_id, email, rol)
  values (v_uid, v_negocio_id, v_email, 'admin');

  return v_negocio_id;
end;
$$;


-- =====================================================================
-- 5. FINALIZAR VENTA  ·  EL NÚCLEO TRANSACCIONAL
--    Toda la función corre en UNA sola transacción atómica:
--    si un solo producto falla (sin stock), se revierte TODO.
--    'FOR UPDATE' bloquea las filas para evitar condiciones de carrera
--    cuando dos cajeros venden el mismo producto a la vez.
-- =====================================================================

create or replace function public.finalizar_venta(p_items jsonb)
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
begin
  if v_negocio_id is null then
    raise exception 'Usuario sin negocio asignado';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'El carrito está vacío';
  end if;

  -- Cabecera (total se actualiza al final)
  insert into public.ventas (negocio_id, usuario_id, total)
  values (v_negocio_id, v_uid, 0)
  returning id into v_venta_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_cantidad := (v_item ->> 'cantidad')::int;

    -- Bloqueo de fila + validación de pertenencia al negocio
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

    update public.productos
    set stock = stock - v_cantidad
    where id = v_producto.id;

    insert into public.detalles_venta (venta_id, producto_id, cantidad, precio_unitario)
    values (v_venta_id, v_producto.id, v_cantidad, v_producto.precio);

    v_total := v_total + (v_cantidad * v_producto.precio);
  end loop;

  update public.ventas set total = v_total where id = v_venta_id;
  return v_venta_id;
end;
$$;


-- =====================================================================
-- 6. PERMISOS + TIEMPO REAL
-- =====================================================================

grant execute on function public.auth_negocio_id()              to authenticated;
grant execute on function public.crear_negocio_y_admin(text)    to authenticated;
grant execute on function public.finalizar_venta(jsonb)         to authenticated;

-- Habilita Supabase Realtime sobre productos (Pantalla B se auto-actualiza)
alter publication supabase_realtime add table public.productos;
