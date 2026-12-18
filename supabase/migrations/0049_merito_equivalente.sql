-- =====================================================================
-- 0049 · Mérito equivalente del director/a y co-director/a en los trámites de
-- proyecto y de jurado. (En el jurado se guarda dentro de cada miembro: jurado[].merito.)
-- En la nota y el acta se agrega "– (Mérito equivalente)" y la resolución va al final del expediente.
-- =====================================================================
alter table public.tramites_jurado
  add column director_merito boolean not null default false,
  add column codirector_merito boolean not null default false;
alter table public.tramites_proyecto
  add column director_merito boolean not null default false,
  add column codirector_merito boolean not null default false;
