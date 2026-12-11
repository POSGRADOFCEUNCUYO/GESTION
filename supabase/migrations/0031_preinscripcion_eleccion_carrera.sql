-- =====================================================================
-- 0031 · Preinscripción: el interesado elige la carrera
-- Un enlace sin carrera fija ("general") muestra una lista desplegable con
-- las carreras; la elegida queda en la postulación y se puede cambiar
-- mientras está pendiente. Los textos dicen "Secretaría de Posgrado".
-- =====================================================================

alter table public.preinscripcion_enlaces alter column programa_id drop not null;   -- vacío = el interesado elige

-- Carreras que se ofrecen para elegir
create function public.preinsc_carreras() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'nombre', nombre) order by nombre), '[]'::jsonb)
  from public.programas where tipo in ('maestria', 'especializacion', 'doctorado')
$$;

create or replace function public.preinsc_json(p public.preinscripciones) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'programa_id', p.programa_id, 'convocatoria', e.titulo,
    'elige_carrera', e.programa_id is null,
    'carreras', case when e.programa_id is null then public.preinsc_carreras() end,
    'abierta', e.activo and (e.vence is null or e.vence >= current_date) and p.revision = 'pendiente',
    'revision', p.revision,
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

create or replace function public.preinsc_enlace(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'convocatoria', e.titulo,
                            'elige_carrera', e.programa_id is null,
                            'carreras', case when e.programa_id is null then public.preinsc_carreras() end,
                            'abierta', e.activo and (e.vence is null or e.vence >= current_date), 'vence', e.vence)
  from public.preinscripcion_enlaces e left join public.programas pr on pr.id = e.programa_id
  where e.token = p_token
$$;

-- Carrera elegida válida (o null)
create function public.preinsc_programa_valido(d jsonb) returns bigint
language sql stable security definer set search_path = public as $$
  select id from public.programas
  where tipo in ('maestria', 'especializacion', 'doctorado')
    and id::text = btrim(coalesce(d ->> 'programa_id', ''))
$$;

create or replace function public.preinsc_crear(p_enlace text, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.preinscripcion_enlaces; v_id bigint; v_token text; v_doc text; v_prog bigint;
begin
  select * into e from public.preinscripcion_enlaces where token = p_enlace;
  if not found then raise exception 'El enlace de inscripción no es válido.'; end if;
  if not e.activo or (e.vence is not null and e.vence < current_date) then
    raise exception 'La preinscripción está cerrada.';
  end if;
  v_prog := coalesce(e.programa_id, public.preinsc_programa_valido(p_datos));
  if v_prog is null then raise exception 'Elegí la carrera a la que te postulás.'; end if;
  if (select count(*) from public.preinscripciones where enlace_id = e.id and creado_en > now() - interval '10 minutes') >= 30 then
    raise exception 'Hay demasiadas postulaciones en este momento. Probá de nuevo en unos minutos.';
  end if;
  v_doc := regexp_replace(coalesce(p_datos ->> 'nro_documento', ''), '[^0-9A-Za-z]', '', 'g');
  if v_doc <> '' and exists (select 1 from public.preinscripciones
                             where enlace_id = e.id and programa_id = v_prog
                               and regexp_replace(coalesce(nro_documento, ''), '[^0-9A-Za-z]', '', 'g') = v_doc) then
    raise exception 'Ya hay una postulación a esta carrera con ese número de documento. Entrá con tu enlace personal o pedilo a la Secretaría de Posgrado.';
  end if;
  insert into public.preinscripciones (enlace_id, programa_id, cohorte_id)
  values (e.id, v_prog, e.cohorte_id) returning id, token into v_id, v_token;
  perform public.preinsc_asignar(v_id, p_datos);
  return jsonb_build_object('token', v_token);
end $$;

-- Guardar: además de los datos, permite cambiar de carrera si el enlace es general
create or replace function public.preinsc_guardar(p_token text, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_general boolean; v_prog bigint;
begin
  select p.id, e.programa_id is null into v_id, v_general
    from public.preinscripciones p join public.preinscripcion_enlaces e on e.id = p.enlace_id
   where p.token = p_token and p.revision = 'pendiente';
  if v_id is null then raise exception 'La postulación no existe o ya fue revisada.'; end if;
  if v_general and p_datos ? 'programa_id' then
    v_prog := public.preinsc_programa_valido(p_datos);
    if v_prog is null then raise exception 'Elegí la carrera a la que te postulás.'; end if;
    update public.preinscripciones set programa_id = v_prog where id = v_id;
  end if;
  perform public.preinsc_asignar(v_id, p_datos);
  return (select public.preinsc_json(p) from public.preinscripciones p where p.id = v_id);
end $$;

create or replace function public.preinsc_para_correo(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select p.id, p.email, p.nombre, p.apellido, p.correo_enviado_en, pr.nombre as carrera, e.titulo
    into v
    from public.preinscripciones p join public.preinscripcion_enlaces e on e.id = p.enlace_id
    join public.programas pr on pr.id = p.programa_id
   where p.token = p_token;
  if not found or v.email is null then return null; end if;
  if v.correo_enviado_en is not null and v.correo_enviado_en > now() - interval '5 minutes' then return null; end if;
  update public.preinscripciones set correo_enviado_en = now() where id = v.id;
  return jsonb_build_object('email', v.email, 'nombre', v.nombre, 'apellido', v.apellido,
                            'carrera', v.carrera, 'convocatoria', v.titulo);
end $$;

revoke all on function public.preinsc_carreras(), public.preinsc_programa_valido(jsonb) from public, anon, authenticated;
revoke all on function public.preinsc_json(public.preinscripciones) from public, anon, authenticated;
revoke all on function public.preinsc_enlace(text), public.preinsc_crear(text, jsonb), public.preinsc_guardar(text, jsonb),
  public.preinsc_para_correo(text) from public;
grant execute on function public.preinsc_enlace(text), public.preinsc_crear(text, jsonb), public.preinsc_guardar(text, jsonb),
  public.preinsc_para_correo(text) to anon, authenticated;
