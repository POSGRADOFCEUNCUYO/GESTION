-- =====================================================================
-- 0027 · Texto del acta del Comité editable en cada trámite.
-- Si acta_texto tiene contenido, el acta se arma con ese texto (por
-- ejemplo, para agregar que se exime del pago del arancel). Vacío = texto
-- automático armado con los datos del trámite.
-- =====================================================================
alter table public.tramites_jurado     add column acta_texto text;
alter table public.tramites_proyecto   add column acta_texto text;
alter table public.tramites_readmision add column acta_texto text;
