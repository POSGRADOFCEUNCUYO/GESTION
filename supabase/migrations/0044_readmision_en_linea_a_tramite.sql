-- =====================================================================
-- 0044 · Una solicitud de readmisión en línea se puede "pasar a trámite":
-- queda vinculada al borrador de Trámites → Readmisión que se armó con ella.
-- Si se elimina el trámite, el vínculo se borra y la solicitud vuelve a aparecer.
-- =====================================================================

alter table public.preinscripciones
  add column tramite_readmision_id bigint references public.tramites_readmision(id) on delete set null;
create index preinscripciones_tramite_readmision_idx on public.preinscripciones (tramite_readmision_id);
