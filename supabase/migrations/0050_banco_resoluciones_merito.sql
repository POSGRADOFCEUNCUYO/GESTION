-- =====================================================================
-- 0050 · Banco de resoluciones de mérito equivalente: se guardan junto al banco
-- de CV (misma tabla), con tipo 'merito' y el DNI de la persona.
-- =====================================================================
alter table public.cvs_jurado add column tipo text not null default 'cv' check (tipo in ('cv', 'merito'));
create index cvs_jurado_tipo_dni_idx on public.cvs_jurado (tipo, dni);
