-- =====================================================================
-- 0046 · Usuarios (fase 2): el GESTOR DE CARRERA ve y gestiona solo sus carreras.
-- Las reglas de administrador (admin_gestiona / admin_lee) quedan igual; se SUMAN
-- reglas "gestor_*" que filtran por las carreras asignadas en perfil_programas.
-- Lo que es solo de administración (usuarios, enlaces y correo de preinscripción,
-- historial de cambios, crear carreras) no tiene regla de gestor.
-- =====================================================================

-- ---------- Funciones de permiso (se evalúan una vez por consulta) ----------

-- Carreras del gestor activo que está usando el sistema (vacío si no es gestor)
create function public.mis_programas() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pp.programa_id), '{}')
    from public.perfil_programas pp join public.perfiles p on p.usuario_id = pp.usuario_id
   where p.usuario_id = public.usuario_actual() and p.activo and p.rol_codigo = 'gestor_carrera'
$$;

-- ¿Puede usar el sistema? (administrador o gestor de carrera activos)
create function public.es_usuario() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles p
                  where p.usuario_id = public.usuario_actual() and p.activo
                    and p.rol_codigo in ('administrador', 'gestor_carrera'))
$$;

create function public.puede_programa(p_programa bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.es_admin() or (p_programa is not null and p_programa = any (public.mis_programas()))
$$;

-- ¿Es gestor de carrera activo?
create function public.es_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select cardinality(public.mis_programas()) > 0
$$;

-- Estudiantes que un gestor NO ve: los que tienen inscripciones, pero ninguna en sus carreras.
-- (Ve los inscriptos en sus carreras y los recién cargados que todavía no tienen inscripción.)
create function public.estudiantes_ajenos() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct i.estudiante_id), '{}') from public.inscripciones i
   where not exists (select 1 from public.inscripciones j
                      where j.estudiante_id = i.estudiante_id and j.programa_id = any (public.mis_programas()))
$$;

-- Para no duplicar estudiantes: devuelve solo el id (sin datos) del estudiante con ese documento.
create function public.estudiante_id_por_documento(p_documento text) returns bigint
language sql stable security definer set search_path = public as $$
  select e.id from public.estudiantes e
   where public.es_usuario()
     and nullif(regexp_replace(coalesce(p_documento, ''), '\D', '', 'g'), '') is not null
     and regexp_replace(coalesce(e.nro_documento, ''), '\D', '', 'g') = regexp_replace(p_documento, '\D', '', 'g')
   order by e.id limit 1
$$;

-- Funciones del sistema que antes exigían administrador: ahora alcanza con ser usuario;
-- las reglas por carrera de cada tabla deciden sobre qué datos puede actuar.
create function public.exigir_usuario() returns void
language plpgsql stable set search_path = public as $$
begin
  if not public.es_usuario() then
    raise exception 'Acceso denegado: tu usuario no tiene permisos para usar el sistema.' using errcode = '42501';
  end if;
end $$;

revoke all on function public.mis_programas(), public.es_usuario(), public.puede_programa(bigint),
  public.es_gestor(), public.estudiantes_ajenos(), public.estudiante_id_por_documento(text), public.exigir_usuario() from public, anon;
grant execute on function public.mis_programas(), public.es_usuario(), public.puede_programa(bigint),
  public.es_gestor(), public.estudiantes_ajenos(), public.estudiante_id_por_documento(text), public.exigir_usuario() to authenticated;

do $$
declare f text; def text;
begin
  foreach f in array array['aplicar_equivalencias', 'cambiar_estado', 'confirmar_egreso', 'cambiar_plan_inscripcion',
                           'cambiar_plan_lote', 'cambiar_plan_cohorte', 'readmitir', 'aplicar_reconocimiento_micro'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = f and p.prokind = 'f';
    if def is null then raise exception 'No existe la función %', f; end if;
    if position('public.exigir_admin()' in def) = 0 then raise exception 'La función % no usa exigir_admin', f; end if;
    execute replace(def, 'public.exigir_admin()', 'public.exigir_usuario()');
  end loop;
end $$;

-- ---------- Órdenes de pago: carrera ----------
alter table public.ordenes_pago add column programa_id bigint references public.programas(id);
create index ordenes_pago_programa_idx on public.ordenes_pago (programa_id);

-- La carrera se deduce del texto "Posgrado" (MRS, MAGNAGRO 2026-2028, Esp. en Costos…). "Secretaría" queda sin carrera.
create function public.tg_orden_pago_programa() returns trigger
language plpgsql set search_path = public as $$
begin
  select pr.id into new.programa_id from public.programas pr
   where lower(public.normalizar_texto(coalesce(new.posgrado, ''))) like lower(public.normalizar_texto(pr.codigo)) || '%'
   order by length(pr.codigo) desc limit 1;
  if not found then new.programa_id := null; end if;
  return new;
end $$;
create trigger orden_pago_programa before insert or update of posgrado on public.ordenes_pago
  for each row execute function public.tg_orden_pago_programa();
-- Completar las órdenes ya cargadas (sin tocar su fecha de modificación ni el historial)
alter table public.ordenes_pago disable trigger user;
update public.ordenes_pago o set programa_id = (
  select pr.id from public.programas pr
   where lower(public.normalizar_texto(coalesce(o.posgrado, ''))) like lower(public.normalizar_texto(pr.codigo)) || '%'
   order by length(pr.codigo) desc limit 1);
alter table public.ordenes_pago enable trigger user;

-- ---------- Reglas por tabla ----------
-- Abreviatura: "carrera mía" = programa_id = any ((select public.mis_programas())::bigint[])

-- Datos de referencia (lectura)
create policy gestor_lee on public.estados               for select to authenticated using ((select public.es_usuario()));
create policy gestor_lee on public.tipos_documentacion   for select to authenticated using ((select public.es_usuario()));
create policy gestor_lee on public.escalas_calificacion  for select to authenticated using ((select public.es_usuario()));
create policy gestor_lee on public.escala_tramos         for select to authenticated using ((select public.es_usuario()));
create policy gestor_lee on public.normativas            for select to authenticated using ((select public.es_usuario()));
create policy gestor_lee on public.reglas_reconocimiento for select to authenticated using ((select public.es_usuario()));
create policy gestor_lee on public.roles                 for select to authenticated using ((select public.es_usuario()));

-- Estructura de sus carreras (lectura)
create policy gestor_lee on public.programas      for select to authenticated using (id = any ((select public.mis_programas())::bigint[]));
create policy gestor_lee on public.planes_estudio for select to authenticated using (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_lee on public.micromaestrias for select to authenticated using (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_lee on public.obligaciones_curriculares for select to authenticated
  using (plan_id in (select id from public.planes_estudio where programa_id = any ((select public.mis_programas())::bigint[])));

-- Cohortes e inscripciones de sus carreras
create policy gestor_gestiona on public.cohortes for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.inscripciones for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));

-- Tablas que cuelgan de una inscripción
create policy gestor_gestiona on public.periodos_inscripcion for all to authenticated
  using (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_gestiona on public.cambios_plan for all to authenticated
  using (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_gestiona on public.inscripcion_micromaestrias for all to authenticated
  using (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_lee on public.historial_estados for select to authenticated
  using (inscripcion_id in (select id from public.inscripciones where programa_id = any ((select public.mis_programas())::bigint[])));

-- Notas, regularidades y reconocimientos: por la obligación (que pertenece al plan de la carrera)
create policy gestor_gestiona on public.intentos_examen for all to authenticated
  using (obligacion_id in (select o.id from public.obligaciones_curriculares o join public.planes_estudio pl on pl.id = o.plan_id where pl.programa_id = any ((select public.mis_programas())::bigint[])))
  with check (obligacion_id in (select o.id from public.obligaciones_curriculares o join public.planes_estudio pl on pl.id = o.plan_id where pl.programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_gestiona on public.regularidades for all to authenticated
  using (obligacion_id in (select o.id from public.obligaciones_curriculares o join public.planes_estudio pl on pl.id = o.plan_id where pl.programa_id = any ((select public.mis_programas())::bigint[])))
  with check (obligacion_id in (select o.id from public.obligaciones_curriculares o join public.planes_estudio pl on pl.id = o.plan_id where pl.programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_gestiona on public.reconocimientos for all to authenticated
  using (obligacion_id in (select o.id from public.obligaciones_curriculares o join public.planes_estudio pl on pl.id = o.plan_id where pl.programa_id = any ((select public.mis_programas())::bigint[])))
  with check (obligacion_id in (select o.id from public.obligaciones_curriculares o join public.planes_estudio pl on pl.id = o.plan_id where pl.programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_gestiona on public.elecciones_optativas for all to authenticated
  using (plan_id in (select id from public.planes_estudio where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (plan_id in (select id from public.planes_estudio where programa_id = any ((select public.mis_programas())::bigint[])));
create policy gestor_gestiona on public.certificados_micro for all to authenticated
  using (micromaestria_id in (select id from public.micromaestrias where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (micromaestria_id in (select id from public.micromaestrias where programa_id = any ((select public.mis_programas())::bigint[])));

-- Estudiantes y su documentación
create policy gestor_lee on public.estudiantes for select to authenticated using ((select public.es_gestor()) and not (id = any ((select public.estudiantes_ajenos())::bigint[])));
create policy gestor_carga on public.estudiantes for insert to authenticated with check ((select public.es_gestor()));
create policy gestor_modifica on public.estudiantes for update to authenticated
  using ((select public.es_gestor()) and not (id = any ((select public.estudiantes_ajenos())::bigint[]))) with check ((select public.es_gestor()) and not (id = any ((select public.estudiantes_ajenos())::bigint[])));
create policy gestor_gestiona on public.documentacion for all to authenticated
  using ((select public.es_gestor()) and not (estudiante_id = any ((select public.estudiantes_ajenos())::bigint[]))) with check ((select public.es_gestor()) and not (estudiante_id = any ((select public.estudiantes_ajenos())::bigint[])));

-- Trabajo final
create policy gestor_gestiona on public.trabajos_finales for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.tf_instancias for all to authenticated
  using (trabajo_final_id in (select id from public.trabajos_finales where programa_id = any ((select public.mis_programas())::bigint[])))
  with check (trabajo_final_id in (select id from public.trabajos_finales where programa_id = any ((select public.mis_programas())::bigint[])));

-- Constancias, trámites, banco de CV, órdenes de pago y preinscripciones
create policy gestor_gestiona on public.constancias for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.tramites_jurado for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.tramites_proyecto for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.tramites_readmision for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.cvs_jurado for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.ordenes_pago for all to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_gestiona on public.preinscripciones for select to authenticated using (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_modifica on public.preinscripciones for update to authenticated
  using (programa_id = any ((select public.mis_programas())::bigint[])) with check (programa_id = any ((select public.mis_programas())::bigint[]));
create policy gestor_borra on public.preinscripciones for delete to authenticated using (programa_id = any ((select public.mis_programas())::bigint[]));

-- ---------- Archivos guardados ----------
-- ¿A qué carrera pertenece un archivo? (según la carpeta donde se guardó)
create function public.archivo_programa(p_bucket text, p_nombre text) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare c text := split_part(p_nombre, '/', 1); m text[]; v bigint;
begin
  if p_bucket = 'ordenes-pago' then
    m := regexp_match(c, '^orden-(\d+)$');
    if m is not null then select programa_id into v from public.ordenes_pago where id = m[1]::bigint; end if;
  elsif p_bucket = 'preinscripciones' then
    select programa_id into v from public.preinscripciones where token = c;
  elsif p_bucket = 'tramites' then
    if c = 'expedientes' then
      m := regexp_match(split_part(p_nombre, '/', 2), '^(tramites_jurado|tramites_proyecto|tramites_readmision)-(\d+)$');
      if m is not null then execute format('select programa_id from public.%I where id = $1', m[1]) into v using m[2]::bigint; end if;
    elsif c ~ '^tramite-\d+$'    then select programa_id into v from public.tramites_jurado     where id = substr(c, 9)::bigint;
    elsif c ~ '^proyecto-\d+$'   then select programa_id into v from public.tramites_proyecto   where id = substr(c, 10)::bigint;
    elsif c ~ '^readmision-\d+$' then select programa_id into v from public.tramites_readmision where id = substr(c, 12)::bigint;
    elsif c = 'constancias' then
      m := regexp_match(split_part(p_nombre, '/', 2), '^(\d+)$');
      if m is not null then select programa_id into v from public.constancias where id = m[1]::bigint; end if;
    elsif c = 'cvs' then
      select programa_id into v from public.cvs_jurado where archivo_ruta = p_nombre and programa_id is not null limit 1;
    end if;
  end if;
  return v;
end $$;
revoke all on function public.archivo_programa(text, text) from public, anon;
grant execute on function public.archivo_programa(text, text) to authenticated;

create policy gestor_lee_archivos on storage.objects for select to authenticated
  using (bucket_id in ('tramites', 'ordenes-pago', 'preinscripciones')
         and public.archivo_programa(bucket_id, name) = any ((select public.mis_programas())::bigint[]));
create policy gestor_borra_archivos on storage.objects for delete to authenticated
  using (bucket_id in ('tramites', 'ordenes-pago', 'preinscripciones')
         and public.archivo_programa(bucket_id, name) = any ((select public.mis_programas())::bigint[]));
create policy gestor_modifica_archivos on storage.objects for update to authenticated
  using (bucket_id in ('tramites', 'ordenes-pago') and public.archivo_programa(bucket_id, name) = any ((select public.mis_programas())::bigint[]))
  with check (bucket_id in ('tramites', 'ordenes-pago') and public.archivo_programa(bucket_id, name) = any ((select public.mis_programas())::bigint[]));
-- Subir: a la carpeta de un trámite/orden/constancia de su carrera, o un CV nuevo al banco de CV.
create policy gestor_sube_archivos on storage.objects for insert to authenticated
  with check ((bucket_id in ('tramites', 'ordenes-pago') and public.archivo_programa(bucket_id, name) = any ((select public.mis_programas())::bigint[]))
              or (bucket_id = 'tramites' and split_part(name, '/', 1) = 'cvs' and (select public.es_usuario())));
