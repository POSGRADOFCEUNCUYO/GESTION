-- =====================================================================
-- 0009 · [SUPABASE] Login y permisos (Row Level Security)
--
-- Partes específicas de Supabase/PostgREST (reemplazables si se migra):
--   · auth.users            -> tabla de usuarios del login de Supabase
--   · roles "anon" y "authenticated" -> roles que usa la API de Supabase
-- Las políticas en sí (USING / WITH CHECK) son Postgres estándar.
-- =====================================================================

-- [SUPABASE] Cada perfil corresponde a un usuario del login.
alter table public.perfiles
  add constraint perfiles_usuario_fk
  foreign key (usuario_id) references auth.users(id) on delete cascade;

-- ---------------------------------------------------------------------
-- 1) RLS activado en TODAS las tablas.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 2) Tablas de gestión: el administrador puede ver, crear, editar y borrar.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'normativas','escalas_calificacion','escala_tramos','programas',
    'planes_estudio','micromaestrias','obligaciones_curriculares',
    'reglas_reconocimiento','cohortes','estudiantes','documentacion',
    'inscripciones','inscripcion_micromaestrias','periodos_inscripcion',
    'cambios_plan','intentos_examen','regularidades','reconocimientos',
    'elecciones_optativas','certificados_micro','trabajos_finales','tf_instancias'
  ] loop
    execute format(
      'create policy admin_gestiona on public.%I
         for all to authenticated
         using (public.es_admin())
         with check (public.es_admin())', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 3) Tablas de SOLO LECTURA para el administrador (nadie las edita
--    desde el sitio: las escriben los triggers del sistema).
-- ---------------------------------------------------------------------
create policy admin_lee on public.estados             for select to authenticated using (public.es_admin());
create policy admin_lee on public.tipos_documentacion for select to authenticated using (public.es_admin());
create policy admin_lee on public.roles               for select to authenticated using (public.es_admin());
create policy admin_lee on public.historial_estados   for select to authenticated using (public.es_admin());
create policy admin_lee on public.auditoria           for select to authenticated using (public.es_admin());

-- ---------------------------------------------------------------------
-- 4) Perfiles: cada usuario ve el suyo; el administrador ve todos.
--    Altas y cambios de perfiles se hacen desde el SQL Editor (por ahora).
-- ---------------------------------------------------------------------
create policy ve_su_perfil on public.perfiles
  for select to authenticated
  using (usuario_id = public.usuario_actual() or public.es_admin());

-- ---------------------------------------------------------------------
-- 5) Sin sesión no se ve nada: se le quitan TODOS los permisos al rol
--    anónimo (defensa extra, además de RLS).
-- ---------------------------------------------------------------------
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- La baja automática solo la ejecuta la tarea programada (no el sitio).
revoke execute on function public.aplicar_bajas_automaticas() from authenticated;
