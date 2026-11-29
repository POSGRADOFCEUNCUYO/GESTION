-- =====================================================================
-- 0010 · [SUPABASE: pg_cron] Tarea programada diaria de baja automática
--
-- Corre todos los días a las 00:05 hora de Argentina (03:05 UTC).
-- Si se migra a otro servidor sin pg_cron, se reemplaza por una tarea
-- del sistema operativo que ejecute:
--     psql -c "select public.aplicar_bajas_automaticas();"
-- =====================================================================

create extension if not exists pg_cron;

select cron.schedule(
  'posgrado-bajas-automaticas',
  '5 3 * * *',
  $$select public.aplicar_bajas_automaticas();$$
);

-- Para ver si la tarea corrió y qué resultado tuvo:
--   select * from cron.job_run_details order by start_time desc limit 10;
-- Para desactivarla:
--   select cron.unschedule('posgrado-bajas-automaticas');
