-- =====================================================================
-- 0020 · Trámites de Trabajo Final: designación de jurado (maestrías)
-- Postgres estándar (portable). Los archivos (nota firmada, certificado,
-- formulario 4, avales, CV) se guardan aparte (ver 0021); acá solo queda
-- su ubicación en la columna "archivos".
-- =====================================================================

-- Datos fijos de cada carrera que usan la nota de elevación y el acta.
alter table public.programas
  add column comite_academico  text,   -- un miembro por línea, ej. "Mgter. Alejandro Mario Ceresa"
  add column coordinador        text,   -- ej. "Mgter. Juan Pott Godoy"
  add column coordinador_cargo  text default 'Coordinador',
  add column resolucion_comite  text;   -- ej. "resolución 0140 del año 2018 del Consejo Directivo"

create table public.tramites_jurado (
  id                   bigint generated always as identity primary key,
  estado               text not null default 'borrador' check (estado in ('borrador','generado')),
  programa_id          bigint references public.programas(id),
  estudiante_id        bigint references public.estudiantes(id) on delete set null,
  estudiante_nombre    text,          -- como figura en la nota: "GUZMÁN, María Laura"
  estudiante_dni       text,
  tratamiento          text default 'la maestranda' check (tratamiento in ('la maestranda','el maestrando')),
  cohorte              text,          -- como figura en la nota: "2020/2022"
  titulo_tf            text,
  director             text,          -- ej. "Mgter. Pott Godoy Juan Eduardo"
  director_cargo       text default 'Director' check (director_cargo in ('Director','Directora')),
  codirector           text,
  codirector_cargo     text default 'Codirector' check (codirector_cargo in ('Codirector','Codirectora')),
  fecha_nota           date,
  fecha_acta           date,
  hora_inicio          text,          -- "16:00"
  hora_fin             text,          -- "18:00"
  comite_academico     text,          -- copia de la carrera (se puede corregir en el trámite)
  coordinador          text,
  coordinador_cargo    text,
  resolucion_comite    text,
  jurado               jsonb not null default '[]'::jsonb,  -- [{rol, titulo, nombre, dni}]
  archivos             jsonb not null default '{}'::jsonb,  -- {nota:[{ruta,nombre,tipo}], certificado:[…], formulario:[…], avales:[…], cvs:[…]}
  nombre_archivo       text,
  -- Seguimiento posterior (opcional)
  resolucion_cd        text,
  fecha_resolucion_cd  date,
  fecha_defensa        date,
  observaciones        text,
  generado_en          timestamptz,
  creado_por           uuid default public.usuario_actual(),
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now()
);
create index on public.tramites_jurado (estado, actualizado_en desc);
create index on public.tramites_jurado (estudiante_id);
create index on public.tramites_jurado (programa_id);

create trigger set_actualizado_en before update on public.tramites_jurado
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.tramites_jurado
  for each row execute function public.tg_auditar();

-- [SUPABASE] permisos: solo administradores (igual que el resto del sistema)
alter table public.tramites_jurado enable row level security;
create policy admin_gestiona on public.tramites_jurado
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.tramites_jurado from anon;
grant select, insert, update, delete on public.tramites_jurado to authenticated;
