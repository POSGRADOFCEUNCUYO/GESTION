-- =====================================================================
-- 0003 · Estructura académica: normativas, programas, planes, módulos,
--        micromaestrías, reglas de reconocimiento y cohortes
-- Postgres estándar (portable).
-- =====================================================================

-- Estados posibles de un estudiante en una inscripción.
create table public.estados (
  codigo text primary key,
  nombre text not null,
  color  text not null,
  orden  int  not null
);

insert into public.estados (codigo, nombre, color, orden) values
  ('activo',     'Activo',     '#1f8a4c', 1),
  ('readmitido', 'Readmitido', '#2563eb', 2),
  ('abandono',   'Abandonó',   '#b45309', 3),
  ('baja',       'Baja',       '#b91c1c', 4),
  ('egresado',   'Egresado',   '#6d28d9', 5);

-- Tipos de documentación que entrega el estudiante.
create table public.tipos_documentacion (
  codigo text primary key,
  nombre text not null,
  orden  int  not null
);

insert into public.tipos_documentacion (codigo, nombre, orden) values
  ('dni',       'DNI',                   1),
  ('partida',   'Partida de nacimiento', 2),
  ('titulo',    'Copia de título',       3),
  ('analitico', 'Copia de analítico',    4);

-- Documentos normativos (ordenanzas, resoluciones, actas).
create table public.normativas (
  id              bigint generated always as identity primary key,
  codigo          text not null unique,          -- ej. RES-0793-2026
  tipo            text not null check (tipo in ('ordenanza','resolucion','acta','otra')),
  numero          text not null,
  organo          text,                          -- CS, CD, etc.
  fecha           date,
  titulo          text,
  aviso_pendiente text,                          -- inconsistencias a confirmar
  observaciones   text,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

-- Escalas de calificación (para el trabajo final), configurables.
create table public.escalas_calificacion (
  id          bigint generated always as identity primary key,
  nombre      text not null unique,
  descripcion text
);

create table public.escala_tramos (
  id          bigint generated always as identity primary key,
  escala_id   bigint not null references public.escalas_calificacion(id) on delete cascade,
  nota_min    int not null,
  nota_max    int not null,
  concepto    text not null,
  pct_desde   numeric(5,2),
  pct_hasta   numeric(5,2),
  aprueba     boolean not null,
  check (nota_min <= nota_max)
);
create index on public.escala_tramos (escala_id);

-- Programas y cursos. Si tipo = 'curso', se divide en "ediciones";
-- si no, en "cohortes". Es la misma tabla.
create table public.programas (
  id                 bigint generated always as identity primary key,
  codigo             text not null unique,       -- ej. MRS
  nombre             text not null,
  tipo               text not null check (tipo in ('maestria','especializacion','doctorado','curso','otro')),
  plazo_meses        int  not null default 36 check (plazo_meses > 0),
  max_recuperatorios int  check (max_recuperatorios >= 0),   -- NULL = sin límite
  escala_tf_id       bigint references public.escalas_calificacion(id),
  activo             boolean not null default true,
  observaciones      text,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);

-- Planes de estudio (con versiones).
create table public.planes_estudio (
  id                  bigint generated always as identity primary key,
  programa_id         bigint not null references public.programas(id),
  nombre              text not null,             -- ej. "Plan 2023"
  normativa_id        bigint references public.normativas(id),
  tiene_trabajo_final boolean not null default false,
  horas_totales       int,
  creditos            int,
  duracion_meses      int,
  meses_trabajo_final int,
  vigente_desde       date,
  vigente_hasta       date,                      -- último día para egresar con este plan
  plan_sucesor_id     bigint references public.planes_estudio(id),
  aviso_pendiente     text,
  observaciones       text,
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now(),
  unique (programa_id, nombre),
  unique (programa_id, id)                       -- para validar plan ↔ programa
);

-- Micromaestrías de un programa.
create table public.micromaestrias (
  id                bigint generated always as identity primary key,
  programa_id       bigint not null references public.programas(id),
  numero            int  not null,
  nombre            text not null,
  horas_dictadas    int,
  horas_reconocidas int,
  duracion          text,
  normativa_id      bigint references public.normativas(id),
  aviso_pendiente   text,
  observaciones     text,
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now(),
  unique (programa_id, numero)
);

-- Módulos y obligaciones curriculares de un plan (jerárquicos:
-- un módulo puede contener asignaturas).
-- es_calificable = se le cargan notas. Un módulo con asignaturas NO es
-- calificable: se aprueba cuando están aprobadas todas sus asignaturas.
create table public.obligaciones_curriculares (
  id               bigint generated always as identity primary key,
  plan_id          bigint not null references public.planes_estudio(id),
  padre_id         bigint,
  codigo           text not null,                -- ej. M1, M1.3, TALLER-MET
  nombre           text not null,
  tipo             text not null check (tipo in ('modulo','asignatura','seminario','taller','otro')),
  horas            int,
  creditos         int,
  orden            int not null default 0,
  es_calificable   boolean not null default true,
  grupo_optativo   text,                         -- opciones del mismo grupo: se elige una
  micromaestria_id bigint references public.micromaestrias(id),
  aviso_pendiente  text,
  observaciones    text,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  unique (plan_id, codigo),
  unique (plan_id, id),
  -- el módulo "padre" tiene que ser del mismo plan
  foreign key (plan_id, padre_id) references public.obligaciones_curriculares (plan_id, id)
);
create index on public.obligaciones_curriculares (padre_id);

-- Reglas de reconocimiento: "si aprobó ORIGEN, se le reconoce DESTINO".
--  tipo 'micromaestria': origen = una micromaestría  (Acta 55)
--  tipo 'cambio_plan'  : origen = una obligación de otro plan (Res. 0793/2026)
create table public.reglas_reconocimiento (
  id                      bigint generated always as identity primary key,
  tipo                    text not null check (tipo in ('micromaestria','cambio_plan')),
  normativa_id            bigint references public.normativas(id),
  origen_micromaestria_id bigint references public.micromaestrias(id),
  origen_obligacion_id    bigint references public.obligaciones_curriculares(id),
  destino_obligacion_id   bigint not null references public.obligaciones_curriculares(id),
  aviso_pendiente         text,
  observaciones           text,
  creado_en               timestamptz not null default now(),
  check (
    (tipo = 'micromaestria' and origen_micromaestria_id is not null and origen_obligacion_id is null) or
    (tipo = 'cambio_plan'   and origen_obligacion_id    is not null and origen_micromaestria_id is null)
  )
);
create unique index reglas_micro_unica  on public.reglas_reconocimiento (origen_micromaestria_id, destino_obligacion_id) where tipo = 'micromaestria';
create unique index reglas_plan_unica   on public.reglas_reconocimiento (origen_obligacion_id, destino_obligacion_id)    where tipo = 'cambio_plan';

-- El destino de una regla tiene que ser algo calificable (una asignatura,
-- no un módulo que agrupa asignaturas).
create or replace function public.tg_validar_regla()
returns trigger
language plpgsql
as $$
begin
  if not (select es_calificable from public.obligaciones_curriculares where id = new.destino_obligacion_id) then
    raise exception 'El destino de una regla debe ser una obligación calificable (no un módulo que agrupa asignaturas).';
  end if;
  return new;
end;
$$;
create trigger validar_regla before insert or update on public.reglas_reconocimiento
  for each row execute function public.tg_validar_regla();

-- Cohortes (programas) y ediciones (cursos).
create table public.cohortes (
  id                   bigint generated always as identity primary key,
  programa_id          bigint not null references public.programas(id),
  plan_id              bigint not null,
  nombre               text not null,
  fecha_inicio         date,
  fecha_fin            date,
  abierta_a_readmision boolean not null default false,
  observaciones        text,
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now(),
  unique (programa_id, nombre),
  unique (programa_id, id),
  foreign key (programa_id, plan_id) references public.planes_estudio (programa_id, id)
);
