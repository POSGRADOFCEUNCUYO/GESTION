-- =====================================================================
-- 0034 · Solicitud de readmisión desde el enlace de preinscripción
-- Mismo circuito que la postulación (código de acceso, archivos, estado
-- verde/amarillo) pero con otros requisitos:
--   datos + cohorte en la que cursó + nota (con texto editable, se descarga en Word)
--   documentos: nota firmada, comprobante del arancel, DNI, diploma y certificado de Guaraní.
-- =====================================================================

alter table public.preinscripciones
  add column tipo text not null default 'postulacion' check (tipo in ('postulacion', 'readmision')),
  add column cohorte_cursada text,
  add column texto_nota text;

-- Lo que falta, según el tipo de solicitud
create or replace function public.preinsc_calcular_faltantes(p public.preinscripciones) returns text[]
language sql immutable set search_path = public as $$
  select case when p.tipo = 'readmision' then array_remove(array[
      case when coalesce(btrim(p.apellido), '') = '' then 'Apellido' end,
      case when coalesce(btrim(p.nombre), '') = '' then 'Nombre' end,
      case when p.tipo_documento is null then 'Tipo de documento' end,
      case when coalesce(btrim(p.nro_documento), '') = '' then 'Número de documento' end,
      case when coalesce(btrim(p.email), '') = '' then 'Correo electrónico' end,
      case when coalesce(btrim(p.telefono), '') = '' then 'Teléfono' end,
      case when coalesce(btrim(p.cohorte_cursada), '') = '' then 'Cohorte en la que cursaste' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'nota_estudiante', '[]'::jsonb)) = 0 then 'Nota firmada solicitando la readmisión' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'arancel', '[]'::jsonb)) = 0 then 'Comprobante de pago del arancel' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'dni', '[]'::jsonb)) = 0 then 'DNI o pasaporte' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'diploma', '[]'::jsonb)) = 0 then 'Diploma del título de grado' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'certificado', '[]'::jsonb)) = 0 then 'Certificado de Guaraní' end,
      case when not p.consentimiento then 'Aceptar el uso de los datos personales' end
    ], null)
  else array_remove(array[
      case when coalesce(btrim(p.apellido), '') = '' then 'Apellido' end,
      case when coalesce(btrim(p.nombre), '') = '' then 'Nombre' end,
      case when p.tipo_documento is null then 'Tipo de documento' end,
      case when coalesce(btrim(p.nro_documento), '') = '' then 'Número de documento' end,
      case when p.fecha_nacimiento is null then 'Fecha de nacimiento' end,
      case when coalesce(btrim(p.nacionalidad), '') = '' then 'Nacionalidad' end,
      case when coalesce(btrim(p.email), '') = '' then 'Correo electrónico' end,
      case when coalesce(btrim(p.telefono), '') = '' then 'Teléfono' end,
      case when coalesce(btrim(p.domicilio), '') = '' then 'Domicilio' end,
      case when coalesce(btrim(p.titulo_grado), '') = '' then 'Título de grado' end,
      case when coalesce(btrim(p.universidad_egreso), '') = '' then 'Universidad de egreso' end,
      case when p.anio_egreso is null then 'Año de egreso' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'dni', '[]'::jsonb)) = 0 then 'DNI o pasaporte' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'partida', '[]'::jsonb)) = 0 then 'Partida de nacimiento' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'titulo', '[]'::jsonb)) = 0 then 'Diploma del título de grado' end,
      case when jsonb_array_length(coalesce(p.archivos -> 'analitico', '[]'::jsonb)) = 0 then 'Analítico de egreso de grado' end,
      case when not p.consentimiento then 'Aceptar el uso de los datos personales' end
    ], null) end
$$;

-- Carreras para elegir, con quién firma (para armar la nota dirigida al director/coordinador)
create or replace function public.preinsc_carreras() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'nombre', nombre,
                                               'coordinador', coordinador, 'coordinador_cargo', coordinador_cargo) order by nombre), '[]'::jsonb)
  from public.programas where tipo in ('maestria', 'especializacion', 'doctorado')
$$;

-- Campos nuevos que puede cargar el interesado
create or replace function public.preinsc_asignar(p_id bigint, d jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_anio int; v_fnac date;
begin
  if d ? 'anio_egreso' then
    v_anio := case when (d ->> 'anio_egreso') ~ '^\s*(19|20)\d{2}\s*$' then btrim(d ->> 'anio_egreso')::int end;
  end if;
  if d ? 'fecha_nacimiento' then
    begin v_fnac := nullif(btrim(d ->> 'fecha_nacimiento'), '')::date;
    exception when others then v_fnac := null; end;
  end if;
  update public.preinscripciones set
    apellido           = case when d ? 'apellido' then preinsc_txt(d, 'apellido', 100) else apellido end,
    nombre             = case when d ? 'nombre' then preinsc_txt(d, 'nombre', 100) else nombre end,
    tipo_documento     = case when d ? 'tipo_documento' then
                           case when d ->> 'tipo_documento' in ('DNI', 'Pasaporte') then d ->> 'tipo_documento' end
                         else tipo_documento end,
    nro_documento      = case when d ? 'nro_documento' then preinsc_txt(d, 'nro_documento', 20) else nro_documento end,
    fecha_nacimiento   = case when d ? 'fecha_nacimiento' then v_fnac else fecha_nacimiento end,
    nacionalidad       = case when d ? 'nacionalidad' then preinsc_txt(d, 'nacionalidad', 60) else nacionalidad end,
    email              = case when d ? 'email' then
                           case when btrim(d ->> 'email') ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then lower(btrim(d ->> 'email')) end
                         else email end,
    telefono           = case when d ? 'telefono' then preinsc_txt(d, 'telefono', 40) else telefono end,
    domicilio          = case when d ? 'domicilio' then preinsc_txt(d, 'domicilio', 200) else domicilio end,
    titulo_grado       = case when d ? 'titulo_grado' then preinsc_txt(d, 'titulo_grado', 200) else titulo_grado end,
    universidad_egreso = case when d ? 'universidad_egreso' then preinsc_txt(d, 'universidad_egreso', 200) else universidad_egreso end,
    anio_egreso        = case when d ? 'anio_egreso' then v_anio else anio_egreso end,
    cohorte_cursada    = case when d ? 'cohorte_cursada' then preinsc_txt(d, 'cohorte_cursada', 40) else cohorte_cursada end,
    texto_nota         = case when d ? 'texto_nota' then preinsc_txt(d, 'texto_nota', 6000) else texto_nota end,
    consentimiento     = case when d ? 'consentimiento' then coalesce((d ->> 'consentimiento')::boolean, false) else consentimiento end,
    consentimiento_en  = case when d ? 'consentimiento' and coalesce((d ->> 'consentimiento')::boolean, false)
                              then coalesce(consentimiento_en, now())
                              when d ? 'consentimiento' then null else consentimiento_en end
  where id = p_id;
end $$;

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

-- Crear: admite tipo "readmision"
create or replace function public.preinsc_crear(p_enlace text, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.preinscripcion_enlaces; v_id bigint; v_token text; v_codigo text; v_doc text; v_prog bigint;
        v_tipo text := case when p_datos ->> 'tipo' = 'readmision' then 'readmision' else 'postulacion' end;
begin
  select * into e from public.preinscripcion_enlaces where token = p_enlace;
  if not found then raise exception 'El enlace de inscripción no es válido.'; end if;
  if not e.activo or (e.vence is not null and e.vence < current_date) then
    raise exception 'La preinscripción está cerrada.';
  end if;
  v_prog := coalesce(e.programa_id, public.preinsc_programa_valido(p_datos));
  if v_prog is null then raise exception 'Elegí la carrera.'; end if;
  if (select count(*) from public.preinscripciones where enlace_id = e.id and creado_en > now() - interval '10 minutes') >= 30 then
    raise exception 'Hay demasiadas solicitudes en este momento. Probá de nuevo en unos minutos.';
  end if;
  v_doc := public.preinsc_doc_normal(p_datos ->> 'nro_documento');
  if v_doc <> '' and exists (select 1 from public.preinscripciones
                             where programa_id = v_prog and tipo = v_tipo and revision = 'pendiente'
                               and public.preinsc_doc_normal(nro_documento) = v_doc) then
    raise exception 'Ya hay una solicitud pendiente a esta carrera con ese número de documento. Tocá “Continuar mi postulación” y entrá con tu documento y tu código de acceso.';
  end if;
  insert into public.preinscripciones (enlace_id, programa_id, cohorte_id, tipo)
  values (e.id, v_prog, e.cohorte_id, v_tipo) returning id, token, codigo_acceso into v_id, v_token, v_codigo;
  perform public.preinsc_asignar(v_id, p_datos);
  return jsonb_build_object('token', v_token, 'codigo_acceso', v_codigo);
end $$;

-- Archivos: tipos de documento según la solicitud
create or replace function public.preinsc_archivo(p_token text, p_tipo text, p_accion text, p_archivo jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.preinscripciones; v_lista jsonb; v_ruta text;
begin
  select * into v from public.preinscripciones where token = p_token and revision = 'pendiente';
  if not found then raise exception 'La postulación no existe o ya fue revisada.'; end if;
  if (v.tipo = 'readmision' and p_tipo not in ('nota_estudiante', 'arancel', 'dni', 'diploma', 'certificado'))
     or (v.tipo = 'postulacion' and p_tipo not in ('dni', 'partida', 'titulo', 'analitico')) then
    raise exception 'Tipo de documento no válido.';
  end if;
  v_lista := coalesce(v.archivos -> p_tipo, '[]'::jsonb);
  if p_accion = 'agregar' then
    v_ruta := p_archivo ->> 'ruta';
    if v_ruta is null or v_ruta not like p_token || '/' || p_tipo || '/%' then raise exception 'Archivo no válido.'; end if;
    if not exists (select 1 from storage.objects where bucket_id = 'preinscripciones' and name = v_ruta) then
      raise exception 'El archivo no se terminó de subir. Probá de nuevo.';
    end if;
    if jsonb_array_length(v_lista) >= 5 then raise exception 'Se pueden subir hasta 5 archivos por documento.'; end if;
    v_lista := v_lista || jsonb_build_array(jsonb_build_object(
      'ruta', v_ruta, 'nombre', left(coalesce(p_archivo ->> 'nombre', 'archivo'), 150),
      'tipo', left(coalesce(p_archivo ->> 'tipo', ''), 60),
      'tam', (select (metadata ->> 'size')::bigint from storage.objects where bucket_id = 'preinscripciones' and name = v_ruta),
      'subido_en', now()));
  elsif p_accion = 'quitar' then
    select coalesce(jsonb_agg(a), '[]'::jsonb) into v_lista
      from jsonb_array_elements(v_lista) a where md5(a ->> 'ruta') <> (p_archivo ->> 'id');
  else
    raise exception 'Acción no válida.';
  end if;
  update public.preinscripciones set archivos = jsonb_set(archivos, array[p_tipo], v_lista) where id = v.id;
  return (select public.preinsc_json(p) from public.preinscripciones p where p.id = v.id);
end $$;

revoke all on function public.preinsc_calcular_faltantes(public.preinscripciones), public.preinsc_carreras(),
  public.preinsc_asignar(bigint, jsonb), public.preinsc_json(public.preinscripciones) from public, anon, authenticated;
revoke all on function public.preinsc_crear(text, jsonb), public.preinsc_archivo(text, text, text, jsonb) from public;
grant execute on function public.preinsc_crear(text, jsonb), public.preinsc_archivo(text, text, text, jsonb) to anon, authenticated;
