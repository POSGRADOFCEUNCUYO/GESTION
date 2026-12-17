-- =====================================================================
-- 0038 · Correos automáticos: un Google Apps Script por carrera
-- Cada carrera envía sus correos desde su propia cuenta. En cada programa
-- se guarda la dirección (URL) de su Script; el formulario llama al de la
-- carrera elegida. Las funciones que entregan datos para los correos
-- reciben el código de la carrera del Script y solo responden (y marcan
-- como enviado) si la solicitud es de esa carrera.
-- =====================================================================

alter table public.programas add column url_correo text;

-- Carreras para elegir: ahora también la dirección de su Script de correos (no es secreta)
create or replace function public.preinsc_carreras() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'nombre', nombre,
                                               'coordinador', coordinador, 'coordinador_cargo', coordinador_cargo,
                                               'entrevista_requerida', entrevista_requerida, 'url_correo', url_correo) order by nombre), '[]'::jsonb)
  from public.programas where tipo in ('maestria', 'especializacion', 'doctorado')
$$;

create or replace function public.preinsc_json(p public.preinscripciones) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tipo', p.tipo,
    'carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'programa_id', p.programa_id, 'convocatoria', e.titulo,
    'coordinador', pr.coordinador, 'coordinador_cargo', pr.coordinador_cargo, 'url_correo', pr.url_correo,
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

-- ---------- Funciones para los Scripts (con la carrera del Script) ----------
drop function public.preinsc_para_correo(text);
drop function public.preinsc_recordar(text, text);
drop function public.preinsc_entrevista_para_correo(text, text);
drop function public.preinsc_arancel_para_correo(text, text);
drop function public.preinsc_completa_para_correo(text, text);

-- ¿La clave secreta es la correcta?
create function public.preinsc_secreto_ok(p_secreto text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_secreto is not null and p_secreto = (select valor from public.preinsc_config where clave = 'secreto_correo')
$$;

-- Código de acceso al postulante (al guardar por primera vez o si lo pide). Máximo una vez cada 5 minutos.
create function public.preinsc_para_correo(p_token text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  select p.id, p.email, p.nombre, p.apellido, p.codigo_acceso, p.nro_documento, p.correo_enviado_en, p.tipo,
         pr.nombre as carrera, pr.codigo as carrera_codigo, e.titulo
    into v
    from public.preinscripciones p join public.preinscripcion_enlaces e on e.id = p.enlace_id
    join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and pr.codigo = p_carrera;
  if not found or v.email is null then return null; end if;
  if v.correo_enviado_en is not null and v.correo_enviado_en > now() - interval '5 minutes' then return null; end if;
  update public.preinscripciones set correo_enviado_en = now() where id = v.id;
  return jsonb_build_object('email', v.email, 'nombre', v.nombre, 'apellido', v.apellido, 'documento', v.nro_documento,
                            'codigo_acceso', v.codigo_acceso, 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
                            'convocatoria', v.titulo, 'readmision', v.tipo = 'readmision');
end $$;

-- "Olvidé mi código": solicitudes pendientes de ese documento EN LA CARRERA del Script.
create function public.preinsc_recordar(p_documento text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_doc text := public.preinsc_doc_normal(p_documento); r jsonb;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  if v_doc = '' then return '[]'::jsonb; end if;
  with sel as (
    select p.id, p.email, p.nombre, p.apellido, p.nro_documento, p.codigo_acceso, p.tipo, pr.nombre as carrera, pr.codigo as carrera_codigo
      from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
     where public.preinsc_doc_normal(p.nro_documento) = v_doc and pr.codigo = p_carrera
       and p.email is not null and p.revision = 'pendiente'
       and (p.correo_enviado_en is null or p.correo_enviado_en < now() - interval '5 minutes')
  ), marca as (
    update public.preinscripciones set correo_enviado_en = now() where id in (select id from sel)
  )
  select coalesce(jsonb_agg(jsonb_build_object('email', email, 'nombre', nombre, 'apellido', apellido, 'documento', nro_documento,
                                               'codigo_acceso', codigo_acceso, 'carrera', carrera, 'carrera_codigo', carrera_codigo,
                                               'readmision', tipo = 'readmision')), '[]'::jsonb)
    into r from sel;
  return r;
end $$;

create function public.preinsc_entrevista_para_correo(p_token text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.titulo_grado,
         p.universidad_egreso, p.anio_egreso, p.entrevista_solicitada_en, p.faltantes,
         pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correos_entrevista
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and pr.codigo = p_carrera
     and p.entrevista_solicitada_en is not null and p.entrevista_notificada_en is null;
  if not found or cardinality(v.correos_entrevista) = 0 then return null; end if;
  update public.preinscripciones set entrevista_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', to_jsonb(v.correos_entrevista), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'titulo_grado', v.titulo_grado, 'universidad_egreso', v.universidad_egreso,
    'anio_egreso', v.anio_egreso, 'solicitada_en', to_char(v.entrevista_solicitada_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'),
    'faltantes', to_jsonb(v.faltantes));
end $$;

create function public.preinsc_arancel_para_correo(p_token text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.cohorte_cursada, p.tipo,
         p.consulta_arancel_en, pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correos_entrevista
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and pr.codigo = p_carrera
     and p.consulta_arancel_en is not null and p.consulta_arancel_notificada_en is null;
  if not found or cardinality(v.correos_entrevista) = 0 then return null; end if;
  update public.preinscripciones set consulta_arancel_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', to_jsonb(v.correos_entrevista), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'cohorte_cursada', v.cohorte_cursada, 'readmision', v.tipo = 'readmision',
    'consultada_en', to_char(v.consulta_arancel_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'));
end $$;

create function public.preinsc_completa_para_correo(p_token text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.cohorte_cursada,
         p.texto_nota, p.completada_en, p.archivos, pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correos_entrevista
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and pr.codigo = p_carrera and p.tipo = 'readmision' and p.completada_en is not null
     and cardinality(p.faltantes) = 0 and p.completa_notificada_en is null;
  if not found then return null; end if;
  update public.preinscripciones set completa_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', to_jsonb(v.correos_entrevista), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'cohorte_cursada', v.cohorte_cursada, 'texto_nota', v.texto_nota,
    'completada_en', to_char(v.completada_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'),
    'archivos', (select coalesce(jsonb_agg(k || ': ' || jsonb_array_length(x.v) || ' archivo(s)'), '[]'::jsonb) from jsonb_each(v.archivos) as x(k, v)));
end $$;

-- Comprobación de la configuración desde cada Script ("probar")
create function public.preinsc_probar_script(p_secreto text, p_carrera text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('secreto_ok', public.preinsc_secreto_ok(p_secreto),
                            'carrera', (select nombre from public.programas where codigo = p_carrera))
$$;

revoke all on function public.preinsc_carreras(), public.preinsc_json(public.preinscripciones),
  public.preinsc_secreto_ok(text) from public, anon, authenticated;
revoke all on function public.preinsc_para_correo(text, text, text), public.preinsc_recordar(text, text, text),
  public.preinsc_entrevista_para_correo(text, text, text), public.preinsc_arancel_para_correo(text, text, text),
  public.preinsc_completa_para_correo(text, text, text), public.preinsc_probar_script(text, text) from public, authenticated;
-- Solo los Scripts los usan (con la clave secreta); se llaman con la clave pública
grant execute on function public.preinsc_para_correo(text, text, text), public.preinsc_recordar(text, text, text),
  public.preinsc_entrevista_para_correo(text, text, text), public.preinsc_arancel_para_correo(text, text, text),
  public.preinsc_completa_para_correo(text, text, text), public.preinsc_probar_script(text, text) to anon;
