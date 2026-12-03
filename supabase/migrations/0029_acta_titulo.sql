-- =====================================================================
-- 0029 · Título del acta editable en cada trámite (por ejemplo, para
-- agregar el número de acta: "Acta comité académico N° 25").
-- Vacío = "Acta comité académico".
-- =====================================================================
alter table public.tramites_jurado     add column acta_titulo text;
alter table public.tramites_proyecto   add column acta_titulo text;
alter table public.tramites_readmision add column acta_titulo text;
