-- =====================================================================
-- 0023 · Designación de jurado: DNI del director/a y co-director/a
-- (la nota y el acta de la Especialización los incluyen).
-- =====================================================================
alter table public.tramites_jurado
  add column director_dni   text,
  add column codirector_dni text;
