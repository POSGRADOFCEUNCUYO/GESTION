-- =====================================================================
-- 0047 · El gestor de carrera puede modificar los datos de SUS programas,
-- y crear/editar sus planes de estudio, módulos y micromaestrías (necesarios
-- para crear cohortes). No puede crear ni eliminar programas, ni cambiar el
-- nombre corto (lo usan los correos automáticos) ni la configuración de la preinscripción.
-- =====================================================================

create policy gestor_modifica on public.programas for update to authenticated
  using (id = any ((select public.mis_programas())::bigint[])) with check (id = any ((select public.mis_programas())::bigint[]));

create function public.tg_programa_protegido() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.es_admin() and (
       new.codigo is distinct from old.codigo
    or new.url_correo is distinct from old.url_correo
    or new.correo_carrera is distinct from old.correo_carrera
    or new.correos_entrevista is distinct from old.correos_entrevista
    or new.entrevista_requerida is distinct from old.entrevista_requerida) then
    raise exception 'El nombre corto y la configuración de la preinscripción solo los cambia la administración.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger programa_protegido before update on public.programas
  for each row execute function public.tg_programa_protegido();

drop policy gestor_lee on public.planes_estudio;
create policy gestor_gestiona on public.planes_estudio for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));

drop policy gestor_lee on public.micromaestrias;
create policy gestor_gestiona on public.micromaestrias for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));

drop policy gestor_lee on public.obligaciones_curriculares;
create policy gestor_gestiona on public.obligaciones_curriculares for all to authenticated
  using (plan_id in (select id from public.planes_estudio where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (plan_id in (select id from public.planes_estudio where programa_id = any ((select public.mis_programas())::bigint[])));
