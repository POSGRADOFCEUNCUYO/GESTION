-- =====================================================================
-- 0035 · Readmisión: consulta del valor de la cuota vigente (arancel)
-- El estudiante toca "Consultar a la carrera el valor de la cuota vigente";
-- queda registrado y el Google Apps Script le escribe a la carrera
-- (mismas direcciones que los avisos de entrevista) para que le responda.
-- =====================================================================

alter table public.preinscripciones
  add column consulta_arancel_en timestamptz,
  add column consulta_arancel_notificada_en timestamptz;

create or replace function public.preinsc_json(p public.preinscripciones) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tipo', p.tipo,
    'carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'programa_id', p.programa_id, 'convocatoria', e.titulo,
    'coordinador', pr.coordinador, 'coordinador_cargo', pr.coordinador_cargo,
    'elige_carrera', e.programa_id is null,
    'carreras', case when e.programa_id is null then public.preinsc_carreras() end,
    'abierta', e.activo and (e.vence is null or e.vence >= current_date) and p.revision = 'pendiente',
    'revision', p.revision, 'codigo_acceso', p.codigo_acceso, 'entrevista_solicitada_en', p.entrevista_solicitada_en,
    'consulta_arancel_en', p.consulta_arancel_en,
    'apellido', p.apellido, 'nombre', p.nombre, 'tipo_documento', p.tipo_documento, 'nro_documento', p.nro_documento,
    'fecha_nacimiento', p.fecha_nacimiento, 'nacionalidad', p.nacionalidad, 'email', p.email, 'telefono', p.telefono,
    'domicilio', p.domicilio, 'titulo_grado', p.titulo_grado, 'universidad_egreso', p.universidad_egreso,
    'anio_egreso', p.anio_egreso, 'cohorte_cursada', p.cohorte_cursada, 'texto_nota', p.texto_nota,
    'consentimiento', p.consentimiento,
    'archivos', (select coalesce(jsonb_object_agg(k, (select coalesce(jsonb_agg(a - 'ruta' || jsonb_build_object('id', md5(a ->> 'ruta'))), '[]'::jsonb)
                                                    from jsonb_array_elements(v) a)), '{}'::jsonb)
                 from jsonb_each(p.archivos) as x(k, v)),
    'faltantes', to_jsonb(p.faltantes),
    'completada_en', p.completada_en)
  from public.preinscripcion_enlaces e join public.programas pr on pr.id = p.programa_id
  where e.id = p.enlace_id
$$;

-- El estudiante pide el valor de la cuota vigente (se puede repetir pasado 1 día)
create function public.preinsc_consultar_arancel(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.preinscripciones;
begin
  select * into v from public.preinscripciones where token = p_token and revision = 'pendiente';
  if not found then raise exception 'La solicitud no existe o ya fue revisada.'; end if;
  if coalesce(btrim(v.apellido), '') = '' or coalesce(btrim(v.nombre), '') = '' or v.email is null then
    raise exception 'Para consultar, completá y guardá tu apellido, nombre y correo.';
  end if;
  if v.consulta_arancel_en is null or v.consulta_arancel_en < now() - interval '1 day' then
    update public.preinscripciones set consulta_arancel_en = now(), consulta_arancel_notificada_en = null where id = v.id;
  end if;
  return (select public.preinsc_json(p) from public.preinscripciones p where p.id = v.id);
end $$;

-- Datos para el correo a la carrera (Google Apps Script, con la clave secreta). Una vez por consulta.
create function public.preinsc_arancel_para_correo(p_token text, p_secreto text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if p_secreto is null or p_secreto <> (select valor from public.preinsc_config where clave = 'secreto_correo') then
    raise exception 'No autorizado.';
  end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.cohorte_cursada, p.tipo,
         p.consulta_arancel_en, pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correos_entrevista
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and p.consulta_arancel_en is not null and p.consulta_arancel_notificada_en is null;
  if not found or cardinality(v.correos_entrevista) = 0 then return null; end if;
  update public.preinscripciones set consulta_arancel_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', to_jsonb(v.correos_entrevista), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'cohorte_cursada', v.cohorte_cursada, 'readmision', v.tipo = 'readmision',
    'consultada_en', to_char(v.consulta_arancel_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'));
end $$;

revoke all on function public.preinsc_json(public.preinscripciones) from public, anon, authenticated;
revoke all on function public.preinsc_consultar_arancel(text), public.preinsc_arancel_para_correo(text, text) from public;
grant execute on function public.preinsc_consultar_arancel(text) to anon, authenticated;
grant execute on function public.preinsc_arancel_para_correo(text, text) to anon;
