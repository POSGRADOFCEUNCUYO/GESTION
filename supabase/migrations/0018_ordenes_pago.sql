-- =====================================================================
-- 0018 · Trámites: registro de órdenes de pago (borradores y generadas)
-- Postgres estándar (portable). El archivo de la factura se guarda aparte
-- (ver 0019, almacenamiento de Supabase); acá solo queda su ubicación.
-- =====================================================================

create table public.ordenes_pago (
  id                 bigint generated always as identity primary key,
  estado             text not null default 'borrador' check (estado in ('borrador','generada')),
  fecha_nota         date,
  beneficiario       text,
  cuit               text,
  posgrado           text,
  detalle            text,
  comprobante_tipo   text default 'FACTURA',
  comprobante_numero text,
  importe            numeric(14,2),
  cbu                text,
  observaciones      text,
  nombre_archivo     text,
  factura_ruta       text,          -- ubicación del archivo de la factura
  factura_nombre     text,          -- nombre original del archivo
  factura_tipo       text,          -- application/pdf, image/png, …
  generada_en        timestamptz,
  creado_por         uuid default public.usuario_actual(),
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);
create index on public.ordenes_pago (estado, actualizado_en desc);

create trigger set_actualizado_en before update on public.ordenes_pago
  for each row execute function public.tg_set_actualizado_en();
create trigger auditar after insert or update or delete on public.ordenes_pago
  for each row execute function public.tg_auditar();

-- [SUPABASE] permisos: solo administradores (igual que el resto del sistema)
alter table public.ordenes_pago enable row level security;
create policy admin_gestiona on public.ordenes_pago
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.ordenes_pago from anon;
grant select, insert, update, delete on public.ordenes_pago to authenticated;
