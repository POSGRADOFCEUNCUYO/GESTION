-- =====================================================================
-- 0028 · Constancias y certificados
-- - Acreditación CONEAU vigente de cada carrera (la usan las constancias).
-- - Registro de constancias emitidas: estudiante regular, examen
--   programado y calificaciones. El texto es editable; el PDF emitido se
--   guarda en el espacio privado "tramites" (ver 0021).
-- =====================================================================

alter table public.programas add column acreditacion text;   -- ej. "RESFC-2025-479-APN-CONEAU#MCH"

create table public.constancias (
  id                  bigint generated always as identity primary key,
  estado              text not null default 'borrador' check (estado in ('borrador','emitida')),
  tipo                text not null check (tipo in ('regular','examen','calificaciones')),
  programa_id         bigint references public.programas(id),
  estudiante_id       bigint references public.estudiantes(id) on delete set null,
  estudiante_nombre   text,          -- "PÉREZ, Ana María"
  estudiante_dni      text,
  tratamiento         text,          -- "el Ing.", "la Lic.", "la Profesional"…
  cohorte             text,
  fecha_emision       date,
  examen_fecha        date,          -- constancia de examen programado
  examen_detalle      text,          -- ej. "la Micromaestría 3"
  con_horas           boolean not null default false,
  materias            jsonb not null default '[]'::jsonb,   -- [{nombre, horas, nota, titulo(bool)}]
  texto               text,          -- texto editado (vacío = automático)
  coordinador         text,
  coordinador_cargo   text,
  archivo_ruta        text,          -- PDF emitido
  archivo_nombre      text,
  observaciones       text,
  emitida_en          timestamptz,
  creado_por          uuid default public.usuario_actual(),
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now()
);
create index on public.constancias (estado, actualizado_en desc);
create index on public.constancias (estudiante_id);
create index on public.constancias (programa_id);

create trigger set_actualizado_en before update on public.constancias
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.constancias
  for each row execute function public.tg_auditar();

alter table public.constancias enable row level security;
create policy admin_gestiona on public.constancias
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.constancias from anon;
grant select, insert, update, delete on public.constancias to authenticated;
