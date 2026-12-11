-- =====================================================================
-- 0033 · Preinscripción: solicitud de entrevista de ingreso
-- El postulante toca "Solicitar entrevista de ingreso"; queda registrado y
-- el Google Apps Script avisa por correo al director/a o coordinador/a de
-- la carrera (direcciones guardadas en cada programa).
-- =====================================================================

alter table public.programas add column correos_entrevista text[] not null default '{}';

update public.programas set correos_entrevista = array['aleceresaar@gmail.com'] where codigo = 'MRS';
update public.programas set correos_entrevista = array['jpottgodoy@gmail.com', 'infomagnagro@fce.uncu.edu.ar'] where codigo = 'MAGNAGRO';
update public.programas set correos_entrevista = array['ana.gutierrez@fce.uncu.edu.ar'] where codigo = 'Esp. en Costos';

alter table public.preinscripciones
  add column entrevista_solicitada_en timestamptz,
  add column entrevista_notificada_en timestamptz;   -- cuándo salió el correo al director/coordinador

create or replace function public.preinsc_json(p public.preinscripciones) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'programa_id', p.programa_id, 'convocatoria', e.titulo,
    'elige_carrera', e.programa_id is null,
    'carreras', case when e.programa_id is null then public.preinsc_carreras() end,
    'abierta', e.activo and (e.vence is null or e.vence >= current_date) and p.revision = 'pendiente',
    'revision', p.revision, 'codigo_acceso', p.codigo_acceso, 'entrevista_solicitada_en', p.entrevista_solicitada_en,
    'apellido', p.apellido, 'nombre', p.nombre, 'tipo_documento', p.tipo_documento, 'nro_documento', p.nro_documento,
    'fecha_nacimiento', p.fecha_nacimiento, 'nacionalidad', p.nacionalidad, 'email', p.email, 'telefono', p.telefono,
    'domicilio', p.domicilio, 'titulo_grado', p.titulo_grado, 'universidad_egreso', p.universidad_egreso,
    'anio_egreso', p.anio_egreso, 'consentimiento', p.consentimiento,
    'archivos', (select coalesce(jsonb_object_agg(k, (select coalesce(jsonb_agg(a - 'ruta' || jsonb_build_object('id', md5(a ->> 'ruta'))), '[]'::jsonb)
                                                    from jsonb_array_elements(v) a)), '{}'::jsonb)
                 from jsonb_each(p.archivos) as x(k, v)),
    'faltantes', to_jsonb(p.faltantes),
    'completada_en', p.completada_en)
  from public.preinscripcion_enlaces e join public.programas pr on pr.id = p.programa_id
  where e.id = p.enlace_id
$$;

-- El postulante solicita la entrevista (una vez; puede volver a pedirla pasados 7 días)
create function public.preinsc_solicitar_entrevista(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.preinscripciones;
begin
  select * into v from public.preinscripciones where token = p_token and revision = 'pendiente';
  if not found then raise exception 'La postulación no existe o ya fue revisada.'; end if;
  if coalesce(btrim(v.apellido), '') = '' or coalesce(btrim(v.nombre), '') = '' or v.email is null or coalesce(btrim(v.telefono), '') = '' then
    raise exception 'Para solicitar la entrevista, completá y guardá tu apellido, nombre, correo y teléfono.';
  end if;
  if v.entrevista_solicitada_en is null or v.entrevista_solicitada_en < now() - interval '7 days' then
    update public.preinscripciones set entrevista_solicitada_en = now(), entrevista_notificada_en = null where id = v.id;
  end if;
  return (select public.preinsc_json(p) from public.preinscripciones p where p.id = v.id);
end $$;

-- Datos para el correo al director/coordinador (lo usa el Google Apps Script con la clave secreta).
-- Devuelve datos solo una vez por solicitud.
create function public.preinsc_entrevista_para_correo(p_token text, p_secreto text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if p_secreto is null or p_secreto <> (select valor from public.preinsc_config where clave = 'secreto_correo') then
    raise exception 'No autorizado.';
  end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.titulo_grado,
         p.universidad_egreso, p.anio_egreso, p.entrevista_solicitada_en, p.faltantes,
         pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correos_entrevista
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and p.entrevista_solicitada_en is not null and p.entrevista_notificada_en is null;
  if not found or cardinality(v.correos_entrevista) = 0 then return null; end if;
  update public.preinscripciones set entrevista_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', to_jsonb(v.correos_entrevista), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'titulo_grado', v.titulo_grado, 'universidad_egreso', v.universidad_egreso,
    'anio_egreso', v.anio_egreso, 'solicitada_en', to_char(v.entrevista_solicitada_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'),
    'faltantes', to_jsonb(v.faltantes));
end $$;

revoke all on function public.preinsc_json(public.preinscripciones) from public, anon, authenticated;
revoke all on function public.preinsc_solicitar_entrevista(text), public.preinsc_entrevista_para_correo(text, text) from public;
grant execute on function public.preinsc_solicitar_entrevista(text) to anon, authenticated;
grant execute on function public.preinsc_entrevista_para_correo(text, text) to anon;
