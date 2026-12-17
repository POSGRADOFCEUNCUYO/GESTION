-- =====================================================================
-- 0043 · Readmisión: el "Certificado de Guaraní" ya no lo sube el estudiante
-- (lo carga la Secretaría tomándolo del SIU Guaraní).
-- =====================================================================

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

create or replace function public.preinsc_archivo(p_token text, p_tipo text, p_accion text, p_archivo jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.preinscripciones; v_lista jsonb; v_ruta text;
begin
  select * into v from public.preinscripciones where token = p_token and revision = 'pendiente';
  if not found then raise exception 'La postulación no existe o ya fue revisada.'; end if;
  if (v.tipo = 'readmision' and p_tipo not in ('nota_estudiante', 'arancel', 'dni', 'diploma'))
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

-- Recalcular lo que les falta a las readmisiones ya cargadas.
update public.preinscripciones set tipo = tipo where tipo = 'readmision';
