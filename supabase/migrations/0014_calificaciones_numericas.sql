-- =====================================================================
-- 0014 · Calificaciones numéricas de módulos
-- Escala (FCE):  0 a 5 -> No aprobado (desaprobado)   6 a 10 -> Aprobado
-- Se acepta el número solo o con la palabra: "8", "8 (ocho)", " 10 (diez) ".
-- Se toma el NÚMERO (si la palabra no coincide, manda el número).
-- Las palabras Aprobado / Desaprobado / Ausente siguen valiendo igual.
-- Cualquier otro texto sigue siendo "sin nota".
-- Postgres estándar (portable).
-- =====================================================================

create or replace function public.normalizar_calificacion(t text)
returns text
language sql immutable parallel safe
set search_path = public
as $$
  select case
           when public.normalizar_texto(t) in ('aprobado')    then 'aprobado'
           when public.normalizar_texto(t) in ('desaprobado') then 'desaprobado'
           when public.normalizar_texto(t) in ('ausente')     then 'ausente'
           when public.normalizar_texto(t) ~ '^\d{1,2}( ?\(.*\))?$'
                and substring(public.normalizar_texto(t) from '^\d{1,2}')::int between 0 and 10 then
             case when substring(public.normalizar_texto(t) from '^\d{1,2}')::int >= 6
                  then 'aprobado' else 'desaprobado' end
           else null
         end
$$;

-- Nota numérica (si la hay), para mostrarla o promediar.
create or replace function public.nota_numerica(t text)
returns int
language sql immutable parallel safe
set search_path = public
as $$
  select case
           when public.normalizar_texto(t) ~ '^\d{1,2}( ?\(.*\))?$'
                and substring(public.normalizar_texto(t) from '^\d{1,2}')::int between 0 and 10
           then substring(public.normalizar_texto(t) from '^\d{1,2}')::int
         end
$$;

grant execute on function public.nota_numerica(text) to authenticated;

-- Recalcula el resultado de los intentos ya cargados con la regla nueva.
update public.intentos_examen set calificacion_texto = calificacion_texto;
