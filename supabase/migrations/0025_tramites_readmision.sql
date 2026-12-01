-- =====================================================================
-- 0025 · Trámite de readmisión (maestrías y especialización)
-- Un trámite por estudiante; el acta del Comité puede incluir a otros
-- estudiantes tratados en la misma reunión (acta_orden). Los archivos
-- van al espacio privado "tramites" (ver 0021) y se borran al finalizar.
-- =====================================================================

create table public.tramites_readmision (
  id                   bigint generated always as identity primary key,
  estado               text not null default 'borrador' check (estado in ('borrador','generado')),
  programa_id          bigint references public.programas(id),
  estudiante_id        bigint references public.estudiantes(id) on delete set null,
  estudiante_nombre    text,          -- "GUZMÁN, María Laura"
  estudiante_dni       text,
  tratamiento          text default 'la estudiante' check (tratamiento in ('la estudiante','el estudiante')),
  cohorte              text,
  nro_registro         text,          -- desde 2020 es el DNI
  fecha_nota           date,
  fecha_acta           date,
  hora_inicio          text,
  hora_fin             text,
  comite_academico     text,
  coordinador          text,
  coordinador_cargo    text,
  acta_orden           jsonb not null default '[0]'::jsonb,  -- 0 = este trámite; otros = id de tramites_readmision
  archivos             jsonb not null default '{}'::jsonb,
  nombre_archivo       text,
  resolucion           text,          -- resolución de Decanato (seguimiento)
  fecha_resolucion     date,
  observaciones        text,
  generado_en          timestamptz,
  creado_por           uuid default public.usuario_actual(),
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now()
);
create index on public.tramites_readmision (estado, actualizado_en desc);
create index on public.tramites_readmision (programa_id);
create index on public.tramites_readmision (estudiante_id);

create trigger set_actualizado_en before update on public.tramites_readmision
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.tramites_readmision
  for each row execute function public.tg_auditar();

alter table public.tramites_readmision enable row level security;
create policy admin_gestiona on public.tramites_readmision
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.tramites_readmision from anon;
grant select, insert, update, delete on public.tramites_readmision to authenticated;
