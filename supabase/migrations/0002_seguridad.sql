-- =====================================================================
-- 0002 · Usuarios, roles y permisos
-- =====================================================================

-- Roles posibles. Hoy solo existe "administrador"; se pueden sumar otros.
create table public.roles (
  codigo      text primary key,
  nombre      text not null,
  descripcion text
);

insert into public.roles (codigo, nombre, descripcion) values
  ('administrador', 'Administrador', 'Acceso total a la gestión de posgrado');

-- Un perfil por cada usuario que puede entrar al sistema.
-- usuario_id es el identificador que entrega el sistema de login.
-- [SUPABASE] La relación con auth.users se agrega en 0009.
create table public.perfiles (
  usuario_id  uuid primary key,
  nombre      text,
  email       text,
  rol_codigo  text not null references public.roles(codigo),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- [SUPABASE / PostgREST] Único punto que lee quién es el usuario actual.
-- Lee el "sub" del token de sesión que PostgREST deja en la conexión
-- (es lo mismo que hace auth.uid() de Supabase).
-- Si se migra a otro servidor, solo hay que reescribir esta función.
-- ---------------------------------------------------------------------
create or replace function public.usuario_actual()
returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

-- ¿El usuario actual es administrador activo?
-- SECURITY DEFINER: puede leer perfiles aunque RLS lo impida (evita bucles).
create or replace function public.es_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.perfiles p
    where p.usuario_id = public.usuario_actual()
      and p.rol_codigo = 'administrador'
      and p.activo
  )
$$;

-- Corta la operación si quien la pide no es administrador.
create or replace function public.exigir_admin()
returns void
language plpgsql stable
as $$
begin
  if not public.es_admin() then
    raise exception 'Acceso denegado: esta acción requiere el rol administrador.'
      using errcode = '42501';
  end if;
end;
$$;
