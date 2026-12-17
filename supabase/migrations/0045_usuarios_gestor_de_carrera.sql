-- =====================================================================
-- 0045 · Usuarios (fase 1): tipo "Gestor de carrera" y carreras asignadas.
-- Las cuentas se crean en Supabase (Authentication → invitar por correo);
-- en el sistema, la pantalla "Usuarios" asigna el tipo y las carreras.
-- En esta fase el gestor todavía NO puede entrar (solo administradores).
-- =====================================================================

insert into public.roles (codigo, nombre, descripcion)
values ('gestor_carrera', 'Gestor de carrera', 'Gestiona solo las carreras que tiene asignadas')
on conflict (codigo) do nothing;

create table public.perfil_programas (
  usuario_id  uuid   not null references public.perfiles(usuario_id) on delete cascade,
  programa_id bigint not null references public.programas(id) on delete cascade,
  primary key (usuario_id, programa_id)
);
create index perfil_programas_programa_idx on public.perfil_programas (programa_id);
alter table public.perfil_programas enable row level security;
create policy admin_gestiona on public.perfil_programas for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy ve_las_suyas on public.perfil_programas for select to authenticated
  using (usuario_id = (select public.usuario_actual()));

-- Listado para la pantalla "Usuarios" (solo administradores): todas las cuentas de acceso.
create function public.usuarios_listar() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'No autorizado.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'usuario_id', u.id, 'email', u.email, 'creado_en', u.created_at, 'ultimo_ingreso', u.last_sign_in_at,
      'confirmado', u.email_confirmed_at is not null,
      'nombre', p.nombre, 'rol', p.rol_codigo, 'activo', coalesce(p.activo, false),
      'programas', coalesce((select jsonb_agg(pp.programa_id order by pp.programa_id) from public.perfil_programas pp where pp.usuario_id = u.id), '[]'::jsonb),
      'soy_yo', u.id = public.usuario_actual()
    ) order by lower(u.email))
    from auth.users u left join public.perfiles p on p.usuario_id = u.id), '[]'::jsonb);
end $$;

-- Guarda tipo de usuario, carreras y si está activo. Protege que siempre quede un administrador activo.
create function public.usuarios_guardar(p_usuario uuid, p_nombre text, p_rol text, p_activo boolean, p_programas bigint[])
returns void language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if not public.es_admin() then raise exception 'No autorizado.'; end if;
  select email into v_email from auth.users where id = p_usuario;
  if not found then raise exception 'La cuenta no existe.'; end if;
  if p_rol is not null and not exists (select 1 from public.roles where codigo = p_rol) then raise exception 'Tipo de usuario no válido.'; end if;
  if p_rol = 'gestor_carrera' and coalesce(cardinality(p_programas), 0) = 0 and p_activo then
    raise exception 'Asigná al menos una carrera al gestor.';
  end if;
  if p_rol is null then
    delete from public.perfiles where usuario_id = p_usuario;
  else
    insert into public.perfiles (usuario_id, nombre, email, rol_codigo, activo)
    values (p_usuario, nullif(btrim(p_nombre), ''), v_email, p_rol, coalesce(p_activo, true))
    on conflict (usuario_id) do update set nombre = excluded.nombre, email = excluded.email,
      rol_codigo = excluded.rol_codigo, activo = excluded.activo;
    delete from public.perfil_programas where usuario_id = p_usuario;
    if p_rol = 'gestor_carrera' then
      insert into public.perfil_programas (usuario_id, programa_id)
      select p_usuario, x from unnest(p_programas) x where exists (select 1 from public.programas where id = x)
      on conflict do nothing;
    end if;
  end if;
  if not exists (select 1 from public.perfiles where rol_codigo = 'administrador' and activo) then
    raise exception 'Tiene que quedar al menos un administrador activo.';
  end if;
end $$;

revoke all on function public.usuarios_listar(), public.usuarios_guardar(uuid, text, text, boolean, bigint[]) from public, anon;
grant execute on function public.usuarios_listar(), public.usuarios_guardar(uuid, text, text, boolean, bigint[]) to authenticated;
