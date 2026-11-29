-- =====================================================================
-- 0004 · Estudiantes, inscripciones, períodos e historial de estados
-- Postgres estándar (portable).
-- =====================================================================

create table public.estudiantes (
  id                   bigint generated always as identity primary key,
  apellido             text not null,
  nombre               text,
  tipo_documento       text check (tipo_documento in ('DNI','Pasaporte','Otro')),
  nro_documento        text,
  fecha_nacimiento     date,
  nacionalidad         text,
  email                text,
  telefono             text,
  domicilio            text,
  titulo_grado         text,
  universidad_egreso   text,
  anio_egreso          int check (anio_egreso between 1900 and 2100),
  pais_titulo          text,
  legajo               text,
  resolucion_admision  text,
  expediente_admision  text,
  observaciones        text,
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now()
);

-- Evita duplicados (útil al importar desde Excel). Ignora puntos y espacios:
-- "30.123.456" y "30123456" se consideran el mismo documento.
create unique index estudiantes_documento_unico
  on public.estudiantes (coalesce(tipo_documento,''), upper(regexp_replace(nro_documento, '[^0-9A-Za-z]', '', 'g')))
  where nro_documento is not null;
create unique index estudiantes_legajo_unico
  on public.estudiantes (legajo) where legajo is not null;
create index estudiantes_apellido_idx
  on public.estudiantes (public.normalizar_texto(apellido));

-- Documentación entregada.
create table public.documentacion (
  id             bigint generated always as identity primary key,
  estudiante_id  bigint not null references public.estudiantes(id) on delete cascade,
  tipo_codigo    text not null references public.tipos_documentacion(codigo),
  entregado      boolean not null default false,
  fecha_entrega  date,
  observaciones  text,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (estudiante_id, tipo_codigo)
);

-- Inscripciones: una por estudiante y cohorte/edición.
-- es_vigente: solo UNA vigente por estudiante y programa (es la que cuenta).
create table public.inscripciones (
  id                      bigint generated always as identity primary key,
  estudiante_id           bigint not null references public.estudiantes(id),
  cohorte_id              bigint not null,
  programa_id             bigint not null,      -- se completa solo desde la cohorte
  plan_id                 bigint not null,      -- por defecto, el de la cohorte
  alcance                 text not null default 'carrera' check (alcance in ('carrera','micromaestrias')),
  fecha_inscripcion       date not null default current_date,
  estado                  text not null default 'activo' references public.estados(codigo),
  es_vigente              boolean not null default true,
  tipo_ingreso            text not null default 'inscripcion' check (tipo_ingreso in ('inscripcion','readmision')),
  inscripcion_anterior_id bigint references public.inscripciones(id),
  resolucion              text,
  fecha_egreso            date,
  resolucion_egreso       text,
  observaciones           text,
  creado_en               timestamptz not null default now(),
  actualizado_en          timestamptz not null default now(),
  foreign key (programa_id, cohorte_id) references public.cohortes (programa_id, id),
  foreign key (programa_id, plan_id)    references public.planes_estudio (programa_id, id)
);
create unique index inscripciones_una_vigente
  on public.inscripciones (estudiante_id, programa_id) where es_vigente;
create index on public.inscripciones (cohorte_id);
create index on public.inscripciones (estudiante_id);

-- Micromaestrías en las que se inscribió (y desde cuándo).
create table public.inscripcion_micromaestrias (
  inscripcion_id    bigint not null references public.inscripciones(id) on delete cascade,
  micromaestria_id  bigint not null references public.micromaestrias(id),
  fecha_inscripcion date,
  primary key (inscripcion_id, micromaestria_id)
);

-- Período de cada inscripción: desde cuándo y hasta cuándo tiene plazo.
-- Uno por inscripción (no existen prórrogas). Una readmisión crea una
-- inscripción nueva y, por lo tanto, un período nuevo.
create table public.periodos_inscripcion (
  id                       bigint generated always as identity primary key,
  inscripcion_id           bigint not null unique references public.inscripciones(id) on delete cascade,
  fecha_inicio             date not null,
  fecha_vencimiento        date not null,
  motivo                   text not null check (motivo in ('inicial','readmision')),
  resolucion               text,
  baja_automatica_aplicada boolean not null default false,
  fecha_baja_automatica    date,
  creado_en                timestamptz not null default now(),
  check (fecha_vencimiento > fecha_inicio)
);

-- Historial de estados (se completa solo, con un trigger).
create table public.historial_estados (
  id              bigint generated always as identity primary key,
  inscripcion_id  bigint not null references public.inscripciones(id) on delete cascade,
  estado_anterior text references public.estados(codigo),
  estado_nuevo    text not null references public.estados(codigo),
  fecha           timestamptz not null default now(),
  origen          text not null check (origen in ('alta','manual','automatico','readmision','egreso')),
  motivo          text,
  resolucion      text,
  usuario_id      uuid
);
create index on public.historial_estados (inscripcion_id);

-- Registro de cambios de plan (de un estudiante o de toda una cohorte).
create table public.cambios_plan (
  id             bigint generated always as identity primary key,
  inscripcion_id bigint not null references public.inscripciones(id) on delete cascade,
  plan_origen_id bigint not null references public.planes_estudio(id),
  plan_destino_id bigint not null references public.planes_estudio(id),
  fecha          date not null,
  resolucion     text,
  usuario_id     uuid default public.usuario_actual(),
  creado_en      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Contexto de un cambio de estado (motivo, origen, resolución).
-- Las funciones lo fijan antes de cambiar el estado y el trigger del
-- historial lo lee. Vale solo dentro de la transacción en curso.
-- ---------------------------------------------------------------------
create or replace function public.fijar_contexto_cambio(p_origen text, p_motivo text, p_resolucion text)
returns void
language sql
as $$
  select set_config('app.origen_cambio',     coalesce(p_origen, ''),     true),
         set_config('app.motivo_cambio',     coalesce(p_motivo, ''),     true),
         set_config('app.resolucion_cambio', coalesce(p_resolucion, ''), true);
$$;

-- Completa programa y plan desde la cohorte.
create or replace function public.tg_completar_inscripcion()
returns trigger
language plpgsql
as $$
declare
  v_coh public.cohortes%rowtype;
begin
  select * into v_coh from public.cohortes where id = new.cohorte_id;
  if not found then
    raise exception 'La cohorte o edición % no existe.', new.cohorte_id;
  end if;
  new.programa_id := v_coh.programa_id;
  if new.plan_id is null then
    new.plan_id := v_coh.plan_id;
  end if;
  return new;
end;
$$;
create trigger completar_inscripcion before insert or update of cohorte_id on public.inscripciones
  for each row execute function public.tg_completar_inscripcion();

-- Crea el período automáticamente: inicio = fecha de inscripción,
-- vencimiento = inicio + plazo del programa (36 meses por defecto).
create or replace function public.tg_crear_periodo()
returns trigger
language plpgsql
as $$
declare
  v_plazo int;
begin
  select plazo_meses into v_plazo from public.programas where id = new.programa_id;
  insert into public.periodos_inscripcion (inscripcion_id, fecha_inicio, fecha_vencimiento, motivo, resolucion)
  values (new.id,
          new.fecha_inscripcion,
          (new.fecha_inscripcion + make_interval(months => v_plazo))::date,
          case new.tipo_ingreso when 'readmision' then 'readmision' else 'inicial' end,
          new.resolucion);
  return new;
end;
$$;
create trigger crear_periodo after insert on public.inscripciones
  for each row execute function public.tg_crear_periodo();

-- Si se corrige la fecha de inscripción, se corrige el período
-- (salvo que ya se haya aplicado la baja automática).
create or replace function public.tg_actualizar_periodo()
returns trigger
language plpgsql
as $$
declare
  v_plazo int;
begin
  select plazo_meses into v_plazo from public.programas where id = new.programa_id;
  update public.periodos_inscripcion
     set fecha_inicio      = new.fecha_inscripcion,
         fecha_vencimiento = (new.fecha_inscripcion + make_interval(months => v_plazo))::date
   where inscripcion_id = new.id
     and not baja_automatica_aplicada;
  return new;
end;
$$;
create trigger actualizar_periodo after update of fecha_inscripcion on public.inscripciones
  for each row when (old.fecha_inscripcion is distinct from new.fecha_inscripcion)
  execute function public.tg_actualizar_periodo();

-- Registra cada cambio de estado en el historial.
-- SECURITY DEFINER: escribe aunque el usuario no tenga permiso directo
-- sobre la tabla del historial (nadie puede editarlo a mano).
create or replace function public.tg_registrar_historial_estado()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_origen text := nullif(current_setting('app.origen_cambio', true), '');
begin
  if tg_op = 'UPDATE' and old.estado is not distinct from new.estado then
    return new;
  end if;

  if v_origen is null then
    v_origen := case
                  when tg_op = 'INSERT' and new.tipo_ingreso = 'readmision' then 'readmision'
                  when tg_op = 'INSERT' then 'alta'
                  else 'manual'
                end;
  end if;

  insert into public.historial_estados
    (inscripcion_id, estado_anterior, estado_nuevo, origen, motivo, resolucion, usuario_id)
  values
    (new.id,
     case when tg_op = 'UPDATE' then old.estado end,
     new.estado,
     v_origen,
     nullif(current_setting('app.motivo_cambio', true), ''),
     nullif(current_setting('app.resolucion_cambio', true), ''),
     public.usuario_actual());
  return new;
end;
$$;
create trigger registrar_historial_estado after insert or update of estado on public.inscripciones
  for each row execute function public.tg_registrar_historial_estado();
