-- =====================================================================
-- 0026 · Se guarda el expediente final (el PDF que se sube a SUDOCU)
-- de cada trámite de Trabajo Final y de readmisión. Los documentos
-- sueltos se siguen borrando al finalizar; el expediente queda.
-- El archivo va al espacio privado "tramites" (ver 0021).
-- =====================================================================

alter table public.tramites_jurado
  add column expediente_ruta   text,
  add column expediente_nombre text;
alter table public.tramites_proyecto
  add column expediente_ruta   text,
  add column expediente_nombre text;
alter table public.tramites_readmision
  add column expediente_ruta   text,
  add column expediente_nombre text;

-- [SUPABASE: Storage] los expedientes pueden ser grandes: límite de 50 MB por archivo
update storage.buckets set file_size_limit = 52428800 where id = 'tramites';
