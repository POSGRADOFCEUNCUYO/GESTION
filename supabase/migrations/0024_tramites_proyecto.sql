-- =====================================================================
-- 0024 · Trámite de Trabajo Final: aprobación de proyecto y director/a
-- (maestrías). Un trámite por estudiante; el acta del Comité puede
-- incluir a otros estudiantes tratados en la misma reunión (acta_orden).
-- Los archivos van al espacio privado "tramites" (ver 0021); los CV del
-- director/a y co-director/a pasan al banco de CV (cvs_jurado).
-- =====================================================================

create table public.tramites_proyecto (
  id                   bigint generated always as identity primary key,
  estado               text not null default 'borrador' check (estado in ('borrador','generado')),
  programa_id          bigint references public.programas(id),
  estudiante_id        bigint references public.estudiantes(id) on delete set null,
  estudiante_nombre    text,          -- "GUZMÁN, María Laura"
  estudiante_dni       text,
  nro_registro         text,          -- N° de Reg. (si corresponde)
  tratamiento          text default 'la maestranda' check (tratamiento in ('la maestranda','el maestrando')),
  cohorte              text,
  titulo_tf            text,
  director             text,
  director_cargo       text default 'Director' check (director_cargo in ('Director','Directora')),
  director_dni         text,
  codirector           text,
  codirector_cargo     text default 'Codirector' check (codirector_cargo in ('Codirector','Codirectora')),
  codirector_dni       text,
  fecha_nota           date,
  fecha_acta           date,
  hora_inicio          text,
  hora_fin             text,
  comite_academico     text,
  coordinador          text,
  coordinador_cargo    text,
  acta_orden           jsonb not null default '[0]'::jsonb,  -- estudiantes del acta: 0 = este trámite; otros = id de tramites_proyecto
  archivos             jsonb not null default '{}'::jsonb,
  nombre_archivo       text,
  resolucion_cd        text,
  fecha_resolucion_cd  date,
  observaciones        text,
  generado_en          timestamptz,
  creado_por           uuid default public.usuario_actual(),
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now()
);
create index on public.tramites_proyecto (estado, actualizado_en desc);
create index on public.tramites_proyecto (programa_id);
create index on public.tramites_proyecto (estudiante_id);

create trigger set_actualizado_en before update on public.tramites_proyecto
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.tramites_proyecto
  for each row execute function public.tg_auditar();

alter table public.tramites_proyecto enable row level security;
create policy admin_gestiona on public.tramites_proyecto
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.tramites_proyecto from anon;
grant select, insert, update, delete on public.tramites_proyecto to authenticated;

-- Banco de CV: también recibe los CV de los trámites de proyecto
alter table public.cvs_jurado
  add column tramite_proyecto_id bigint references public.tramites_proyecto(id) on delete set null;
