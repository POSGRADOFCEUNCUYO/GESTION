-- =====================================================================
-- 0001 · Utilidades generales
-- Postgres estándar (portable).
-- =====================================================================

-- Normaliza un texto: sin tildes, en minúsculas y sin espacios sobrantes.
-- "  APROBADO " -> "aprobado"     "Aprobádo" -> "aprobado"
create or replace function public.normalizar_texto(t text)
returns text
language sql immutable parallel safe
as $$
  select nullif(
    lower(btrim(regexp_replace(
      translate(t,
        'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑáàäâéèëêíìïîóòöôúùüûñ',
        'AAAAEEEEIIIIOOOOUUUUNaaaaeeeeiiiioooouuuun'),
      '\s+', ' ', 'g'))),
    '')
$$;

-- Convierte la calificación escrita en un resultado válido o NULL (= "sin nota").
--   aprobado | desaprobado | ausente  -> se toman como calificación
--   cualquier otra palabra            -> NULL: no cuenta
create or replace function public.normalizar_calificacion(t text)
returns text
language sql immutable parallel safe
as $$
  select case public.normalizar_texto(t)
           when 'aprobado'    then 'aprobado'
           when 'desaprobado' then 'desaprobado'
           when 'ausente'     then 'ausente'
           else null
         end
$$;

-- Mantiene actualizada la columna actualizado_en.
create or replace function public.tg_set_actualizado_en()
returns trigger
language plpgsql
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;
