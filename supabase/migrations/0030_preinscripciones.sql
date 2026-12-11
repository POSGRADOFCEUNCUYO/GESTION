-- =====================================================================
-- 0030 · Preinscripciones en línea
-- Los interesados se postulan a una carrera desde un enlace NO público
-- (código largo imposible de adivinar). Pueden completar de a poco: al
-- guardar por primera vez reciben un enlace PERSONAL para volver.
--
-- Seguridad:
--  - Las tablas solo las ven y modifican los administradores (RLS).
--  - El público (anon) NO accede a las tablas: solo usa las funciones
--    preinsc_* (security definer), que exigen el código del enlace o el
--    código personal y solo tocan ESA postulación.
--  - Los archivos van a un espacio PRIVADO ("preinscripciones"). El
--    público solo puede SUBIR dentro de la carpeta de su código personal;
--    no puede ver, bajar ni borrar archivos. Solo administradores los ven.
-- =====================================================================

-- ---------- Enlaces de inscripción (uno por carrera / cohorte) ----------
create table public.preinscripcion_enlaces (
  id              bigint generated always as identity primary key,
  programa_id     bigint not null references public.programas(id),
  cohorte_id      bigint references public.cohortes(id),
  titulo          text,                       -- lo que ve el interesado, ej. "Cohorte 2027-2029"
  token           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  activo          boolean not null default true,
  vence           date,                       -- último día para postularse (vacío = sin fecha)
  creado_por      uuid default public.usuario_actual(),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

-- ---------- Postulaciones ----------
create table public.preinscripciones (
  id                  bigint generated always as identity primary key,
  enlace_id           bigint not null references public.preinscripcion_enlaces(id),
  programa_id         bigint not null references public.programas(id),
  cohorte_id          bigint references public.cohortes(id),
  token               text not null unique
                        default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  apellido            text,
  nombre              text,
  tipo_documento      text check (tipo_documento in ('DNI', 'Pasaporte')),
  nro_documento       text,
  fecha_nacimiento    date,
  nacionalidad        text,
  email               text,
  telefono            text,
  domicilio           text,
  titulo_grado        text,
  universidad_egreso  text,
  anio_egreso         integer,
  consentimiento      boolean not null default false,   -- Ley 25.326
  consentimiento_en   timestamptz,
  -- {"dni":[{ruta,nombre,tipo,tam,subido_en}], "partida":[…], "titulo":[…], "analitico":[…]}
  archivos            jsonb not null default '{}'::jsonb,
  -- Lo que falta para que la postulación esté completa (vacío = completa)
  faltantes           text[] not null default '{}',   -- lo que falta (vacío = completa); lo calcula el disparador
  revision            text not null default 'pendiente' check (revision in ('pendiente', 'aceptada', 'rechazada')),
  revision_obs        text,
  revisada_en         timestamptz,
  estudiante_id       bigint references public.estudiantes(id) on delete set null,
  inscripcion_id      bigint references public.inscripciones(id) on delete set null,
  correo_enviado_en   timestamptz,
  completada_en       timestamptz,
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now()
);
create index on public.preinscripciones (programa_id, revision);
create index on public.preinscripciones (enlace_id, creado_en);
create index on public.preinscripciones (nro_documento);

create trigger set_actualizado_en before update on public.preinscripcion_enlaces
  for each row execute function public.tg_set_actualizado_en();
create trigger set_actualizado_en before update on public.preinscripciones
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.preinscripcion_enlaces
  for each row execute function public.tg_auditar();
create trigger auditar after insert or update or delete on public.preinscripciones
  for each row execute function public.tg_auditar();

-- Lo que falta para que la postulación esté completa
create function public.preinsc_calcular_faltantes(p public.preinscripciones) returns text[]
language sql immutable as $$
  select array_remove(array[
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
  ], null)
$$;

-- Calcula lo que falta y la fecha en que quedó completa (se vacía si deja de estarlo)
create function public.tg_preinsc_completada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.faltantes := public.preinsc_calcular_faltantes(new);
  if cardinality(new.faltantes) = 0 then
    new.completada_en := coalesce(new.completada_en, now());
  else
    new.completada_en := null;
  end if;
  return new;
end $$;
create trigger completada before insert or update on public.preinscripciones
  for each row execute function public.tg_preinsc_completada();

alter table public.preinscripcion_enlaces enable row level security;
alter table public.preinscripciones enable row level security;
create policy admin_gestiona on public.preinscripcion_enlaces
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy admin_gestiona on public.preinscripciones
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.preinscripcion_enlaces, public.preinscripciones from anon;
grant select, insert, update, delete on public.preinscripcion_enlaces, public.preinscripciones to authenticated;

-- =====================================================================
-- Funciones para el público (solo con el código del enlace o el personal)
-- =====================================================================

-- Texto limpio y acotado (vacío → null)
create function public.preinsc_txt(p jsonb, k text, largo int default 200) returns text
language sql immutable as $$ select nullif(left(btrim(p ->> k), largo), '') $$;

-- Datos de la postulación que puede ver su dueño (sin datos internos)
create function public.preinsc_json(p public.preinscripciones) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'convocatoria', e.titulo,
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
  from public.preinscripcion_enlaces e join public.programas pr on pr.id = e.programa_id
  where e.id = p.enlace_id
$$;

-- Copia los datos del formulario a la fila (solo los campos permitidos)
create function public.preinsc_asignar(p_id bigint, d jsonb) returns void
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
    consentimiento     = case when d ? 'consentimiento' then coalesce((d ->> 'consentimiento')::boolean, false) else consentimiento end,
    consentimiento_en  = case when d ? 'consentimiento' and coalesce((d ->> 'consentimiento')::boolean, false)
                              then coalesce(consentimiento_en, now())
                              when d ? 'consentimiento' then null else consentimiento_en end
  where id = p_id;
end $$;

-- Información de un enlace de inscripción (para mostrar la carrera)
create function public.preinsc_enlace(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('carrera', pr.nombre, 'carrera_codigo', pr.codigo, 'convocatoria', e.titulo,
                            'abierta', e.activo and (e.vence is null or e.vence >= current_date), 'vence', e.vence)
  from public.preinscripcion_enlaces e join public.programas pr on pr.id = e.programa_id
  where e.token = p_token
$$;

-- Primera vez: crea la postulación y devuelve el código personal
create function public.preinsc_crear(p_enlace text, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.preinscripcion_enlaces; v_id bigint; v_token text; v_doc text;
begin
  select * into e from public.preinscripcion_enlaces where token = p_enlace;
  if not found then raise exception 'El enlace de inscripción no es válido.'; end if;
  if not e.activo or (e.vence is not null and e.vence < current_date) then
    raise exception 'La inscripción para esta carrera está cerrada.';
  end if;
  -- Límite contra envíos automáticos: 30 postulaciones nuevas cada 10 minutos por enlace
  if (select count(*) from public.preinscripciones where enlace_id = e.id and creado_en > now() - interval '10 minutes') >= 30 then
    raise exception 'Hay demasiadas postulaciones en este momento. Probá de nuevo en unos minutos.';
  end if;
  v_doc := regexp_replace(coalesce(p_datos ->> 'nro_documento', ''), '[^0-9A-Za-z]', '', 'g');
  if v_doc <> '' and exists (select 1 from public.preinscripciones
                             where enlace_id = e.id and regexp_replace(coalesce(nro_documento, ''), '[^0-9A-Za-z]', '', 'g') = v_doc) then
    raise exception 'Ya hay una postulación con ese número de documento. Entrá con tu enlace personal o pedilo a la Dirección de Posgrado.';
  end if;
  insert into public.preinscripciones (enlace_id, programa_id, cohorte_id)
  values (e.id, e.programa_id, e.cohorte_id) returning id, token into v_id, v_token;
  perform public.preinsc_asignar(v_id, p_datos);
  return jsonb_build_object('token', v_token);
end $$;

-- Ver la propia postulación
create function public.preinsc_ver(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.preinsc_json(p) from public.preinscripciones p where p.token = p_token
$$;

-- Guardar cambios en los datos (solo mientras está pendiente de revisión)
create function public.preinsc_guardar(p_token text, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  select id into v_id from public.preinscripciones where token = p_token and revision = 'pendiente';
  if v_id is null then raise exception 'La postulación no existe o ya fue revisada.'; end if;
  perform public.preinsc_asignar(v_id, p_datos);
  return (select public.preinsc_json(p) from public.preinscripciones p where p.id = v_id);
end $$;

-- ¿El código personal admite subir archivos? (lo usa la política del espacio de archivos)
create function public.preinsc_token_abierto(p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.preinscripciones p join public.preinscripcion_enlaces e on e.id = p.enlace_id
                 where p.token = p_token and p.revision = 'pendiente')
$$;

-- Registrar (o quitar de la lista) un archivo ya subido
create function public.preinsc_archivo(p_token text, p_tipo text, p_accion text, p_archivo jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.preinscripciones; v_lista jsonb; v_ruta text;
begin
  select * into v from public.preinscripciones where token = p_token and revision = 'pendiente';
  if not found then raise exception 'La postulación no existe o ya fue revisada.'; end if;
  if p_tipo not in ('dni', 'partida', 'titulo', 'analitico') then raise exception 'Tipo de documento no válido.'; end if;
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
    -- se identifica por "id" (md5 de la ruta), que es lo único que ve el público
    select coalesce(jsonb_agg(a), '[]'::jsonb) into v_lista
      from jsonb_array_elements(v_lista) a where md5(a ->> 'ruta') <> (p_archivo ->> 'id');
  else
    raise exception 'Acción no válida.';
  end if;
  update public.preinscripciones set archivos = jsonb_set(archivos, array[p_tipo], v_lista) where id = v.id;
  return (select public.preinsc_json(p) from public.preinscripciones p where p.id = v.id);
end $$;

-- Datos para el correo con el enlace personal (lo usa el Google Apps Script).
-- Solo devuelve el correo YA registrado en esa postulación, y como máximo una vez cada 5 minutos.
create function public.preinsc_para_correo(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select p.id, p.email, p.nombre, p.apellido, p.correo_enviado_en, pr.nombre as carrera, e.titulo
    into v
    from public.preinscripciones p join public.preinscripcion_enlaces e on e.id = p.enlace_id
    join public.programas pr on pr.id = e.programa_id
   where p.token = p_token;
  if not found or v.email is null then return null; end if;
  if v.correo_enviado_en is not null and v.correo_enviado_en > now() - interval '5 minutes' then return null; end if;
  update public.preinscripciones set correo_enviado_en = now() where id = v.id;
  return jsonb_build_object('email', v.email, 'nombre', v.nombre, 'apellido', v.apellido,
                            'carrera', v.carrera, 'convocatoria', v.titulo);
end $$;

revoke all on function public.preinsc_txt(jsonb, text, int), public.preinsc_json(public.preinscripciones),
  public.preinsc_asignar(bigint, jsonb), public.preinsc_calcular_faltantes(public.preinscripciones)
  from public, anon, authenticated;
revoke all on function public.preinsc_enlace(text), public.preinsc_crear(text, jsonb), public.preinsc_ver(text),
  public.preinsc_guardar(text, jsonb), public.preinsc_token_abierto(text), public.preinsc_archivo(text, text, text, jsonb),
  public.preinsc_para_correo(text) from public;
grant execute on function public.preinsc_enlace(text), public.preinsc_crear(text, jsonb), public.preinsc_ver(text),
  public.preinsc_guardar(text, jsonb), public.preinsc_token_abierto(text), public.preinsc_archivo(text, text, text, jsonb),
  public.preinsc_para_correo(text) to anon, authenticated;

-- =====================================================================
-- [SUPABASE: Storage] Espacio privado para la documentación
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('preinscripciones', 'preinscripciones', false, 10485760,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- El público solo puede SUBIR, y solo dentro de la carpeta de su código personal abierto
create policy "preinsc_publico_sube" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'preinscripciones' and public.preinsc_token_abierto((storage.foldername(name))[1]));
create policy "preinsc_admin_lee" on storage.objects
  for select to authenticated using (bucket_id = 'preinscripciones' and public.es_admin());
create policy "preinsc_admin_borra" on storage.objects
  for delete to authenticated using (bucket_id = 'preinscripciones' and public.es_admin());

-- Revisión del asesor de seguridad: ruta de búsqueda fija y sin ejecución directa del disparador
alter function public.preinsc_txt(jsonb, text, int) set search_path = public;
alter function public.preinsc_calcular_faltantes(public.preinscripciones) set search_path = public;
revoke all on function public.tg_preinsc_completada() from public, anon, authenticated;
