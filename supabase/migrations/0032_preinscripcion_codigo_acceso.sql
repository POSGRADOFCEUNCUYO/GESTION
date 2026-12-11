-- =====================================================================
-- 0032 · Preinscripción: un solo enlace (el de la web) y código de acceso
-- Para volver a su postulación, el interesado entra por el MISMO enlace y
-- pone su número de documento + un código de acceso de 6 números que
-- recibe al guardar por primera vez. Después de 5 intentos fallidos con
-- un mismo documento se bloquea 15 minutos.
-- =====================================================================

alter table public.preinscripciones
  add column codigo_acceso text not null default lpad((floor(random() * 1000000))::int::text, 6, '0');

-- Intentos fallidos de ingreso (para bloquear a quien prueba códigos al azar)
create table public.preinsc_intentos_fallidos (
  id         bigint generated always as identity primary key,
  documento  text not null,
  creado_en  timestamptz not null default now()
);
create index on public.preinsc_intentos_fallidos (documento, creado_en);
alter table public.preinsc_intentos_fallidos enable row level security;
create policy admin_lee on public.preinsc_intentos_fallidos for select to authenticated using (public.es_admin());
revoke all on public.preinsc_intentos_fallidos from anon;
grant select on public.preinsc_intentos_fallidos to authenticated;

create function public.preinsc_doc_normal(t text) returns text
language sql immutable set search_path = public as $$ select upper(regexp_replace(coalesce(t, ''), '[^0-9A-Za-z]', '', 'g')) $$;

-- El dueño ve su código de acceso dentro de su postulación
create or replace function public.preinsc_json(p public.preinscripciones) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'programa_id', p.programa_id, 'convocatoria', e.titulo,
    'elige_carrera', e.programa_id is null,
    'carreras', case when e.programa_id is null then public.preinsc_carreras() end,
    'abierta', e.activo and (e.vence is null or e.vence >= current_date) and p.revision = 'pendiente',
    'revision', p.revision, 'codigo_acceso', p.codigo_acceso,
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

-- Primera vez: además del código interno, devuelve el código de acceso
create or replace function public.preinsc_crear(p_enlace text, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.preinscripcion_enlaces; v_id bigint; v_token text; v_codigo text; v_doc text; v_prog bigint;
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
  v_doc := public.preinsc_doc_normal(p_datos ->> 'nro_documento');
  if v_doc <> '' and exists (select 1 from public.preinscripciones
                             where programa_id = v_prog and revision <> 'rechazada'
                               and public.preinsc_doc_normal(nro_documento) = v_doc) then
    raise exception 'Ya hay una postulación a esta carrera con ese número de documento. Tocá “Continuar mi postulación” y entrá con tu documento y tu código de acceso.';
  end if;
  insert into public.preinscripciones (enlace_id, programa_id, cohorte_id)
  values (e.id, v_prog, e.cohorte_id) returning id, token, codigo_acceso into v_id, v_token, v_codigo;
  perform public.preinsc_asignar(v_id, p_datos);
  return jsonb_build_object('token', v_token, 'codigo_acceso', v_codigo);
end $$;

-- Volver a la postulación con documento + código de acceso
create function public.preinsc_entrar(p_documento text, p_codigo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_doc text := public.preinsc_doc_normal(p_documento); v_cod text := btrim(coalesce(p_codigo, '')); v_token text;
begin
  -- Los errores se devuelven como {"error": …} (sin excepción) para que el intento fallido quede registrado
  if v_doc = '' or v_cod !~ '^\d{6}$' then
    return jsonb_build_object('error', 'Escribí tu número de documento y tu código de acceso de 6 números.');
  end if;
  if (select count(*) from public.preinsc_intentos_fallidos where documento = v_doc and creado_en > now() - interval '15 minutes') >= 5
     or (select count(*) from public.preinsc_intentos_fallidos where creado_en > now() - interval '15 minutes') >= 300 then
    return jsonb_build_object('error', 'Demasiados intentos fallidos. Esperá 15 minutos y probá de nuevo, o pedí ayuda a la Secretaría de Posgrado.');
  end if;
  select token into v_token from public.preinscripciones
   where public.preinsc_doc_normal(nro_documento) = v_doc and codigo_acceso = v_cod
   order by creado_en desc limit 1;
  if v_token is null then
    insert into public.preinsc_intentos_fallidos (documento) values (v_doc);
    return jsonb_build_object('error', 'El documento o el código de acceso no coinciden.');
  end if;
  return jsonb_build_object('token', v_token);
end $$;

-- Para el correo (Google Apps Script): datos de la postulación, incluido el código de acceso
create or replace function public.preinsc_para_correo(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select p.id, p.email, p.nombre, p.apellido, p.codigo_acceso, p.nro_documento, p.correo_enviado_en, pr.nombre as carrera, e.titulo
    into v
    from public.preinscripciones p join public.preinscripcion_enlaces e on e.id = p.enlace_id
    join public.programas pr on pr.id = p.programa_id
   where p.token = p_token;
  if not found or v.email is null then return null; end if;
  if v.correo_enviado_en is not null and v.correo_enviado_en > now() - interval '5 minutes' then return null; end if;
  update public.preinscripciones set correo_enviado_en = now() where id = v.id;
  return jsonb_build_object('email', v.email, 'nombre', v.nombre, 'apellido', v.apellido, 'documento', v.nro_documento,
                            'codigo_acceso', v.codigo_acceso, 'carrera', v.carrera, 'convocatoria', v.titulo);
end $$;

-- Clave secreta que comparte la base con el Google Apps Script (solo la ven los administradores)
create table public.preinsc_config (
  clave  text primary key,
  valor  text not null
);
alter table public.preinsc_config enable row level security;
create policy admin_gestiona on public.preinsc_config for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.preinsc_config from anon;
grant select, insert, update on public.preinsc_config to authenticated;
insert into public.preinsc_config (clave, valor)
values ('secreto_correo', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));

-- "Olvidé mi código": postulaciones pendientes de ese documento, para reenviar el código
-- SOLO al correo registrado en cada una (como máximo una vez cada 5 minutos).
-- Exige la clave secreta: el navegador no la tiene, solo el Google Apps Script.
create function public.preinsc_recordar(p_documento text, p_secreto text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_doc text := public.preinsc_doc_normal(p_documento); r jsonb;
begin
  if p_secreto is null or p_secreto <> (select valor from public.preinsc_config where clave = 'secreto_correo') then
    raise exception 'No autorizado.';
  end if;
  if v_doc = '' then return '[]'::jsonb; end if;
  with sel as (
    select p.id, p.email, p.nombre, p.apellido, p.nro_documento, p.codigo_acceso, pr.nombre as carrera
      from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
     where public.preinsc_doc_normal(p.nro_documento) = v_doc and p.email is not null and p.revision = 'pendiente'
       and (p.correo_enviado_en is null or p.correo_enviado_en < now() - interval '5 minutes')
  ), marca as (
    update public.preinscripciones set correo_enviado_en = now() where id in (select id from sel)
  )
  select coalesce(jsonb_agg(jsonb_build_object('email', email, 'nombre', nombre, 'apellido', apellido, 'documento', nro_documento,
                                               'codigo_acceso', codigo_acceso, 'carrera', carrera)), '[]'::jsonb)
    into r from sel;
  return r;
end $$;

revoke all on function public.preinsc_doc_normal(text) from public, anon, authenticated;
revoke all on function public.preinsc_json(public.preinscripciones) from public, anon, authenticated;
revoke all on function public.preinsc_crear(text, jsonb), public.preinsc_entrar(text, text),
  public.preinsc_para_correo(text), public.preinsc_recordar(text, text) from public;
grant execute on function public.preinsc_crear(text, jsonb), public.preinsc_entrar(text, text),
  public.preinsc_para_correo(text) to anon, authenticated;
-- preinsc_recordar la usa el Google Apps Script (exige la clave secreta)
grant execute on function public.preinsc_recordar(text, text) to anon;
