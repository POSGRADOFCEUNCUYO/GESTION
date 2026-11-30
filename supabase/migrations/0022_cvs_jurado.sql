-- =====================================================================
-- 0022 · Banco de CV del jurado
-- Los CV que se usan en los trámites de designación de jurado se conservan
-- (el resto de los documentos se borra al finalizar el trámite).
-- El archivo está en el espacio privado "tramites" (ver 0021); acá queda
-- su ubicación. Se pueden eliminar cuando ya no sirven (CV viejos).
-- =====================================================================

create table public.cvs_jurado (
  id              bigint generated always as identity primary key,
  persona         text not null,          -- "Roby, Héctor Osvaldo"
  titulo          text,                   -- "Mgter."
  dni             text,
  archivo_ruta    text not null unique,
  archivo_nombre  text,
  archivo_tipo    text,
  tramite_id      bigint references public.tramites_jurado(id) on delete set null,
  programa_id     bigint references public.programas(id) on delete set null,
  observaciones   text,
  creado_por      uuid default public.usuario_actual(),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);
create index on public.cvs_jurado (dni);
create index on public.cvs_jurado (creado_en);

create trigger set_actualizado_en before update on public.cvs_jurado
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.cvs_jurado
  for each row execute function public.tg_auditar();

-- [SUPABASE] permisos: solo administradores
alter table public.cvs_jurado enable row level security;
create policy admin_gestiona on public.cvs_jurado
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.cvs_jurado from anon;
grant select, insert, update, delete on public.cvs_jurado to authenticated;
