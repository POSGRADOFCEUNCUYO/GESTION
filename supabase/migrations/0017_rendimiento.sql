-- =====================================================================
-- 0017 · Rendimiento: v_estado_obligaciones sin cálculos cuadráticos
--
-- Antes: para cada fila (estudiante × obligación) se recorrían todas las
-- demás filas para calcular módulos y optativas (≈14 millones de
-- comparaciones con 3.750 filas) y no se podía filtrar por cohorte.
-- Ahora: funciones de ventana (una sola pasada) y la cohorte forma parte
-- de cada partición, así el filtro "cohorte_id = X" se aplica antes.
-- Mismas columnas, mismo orden y mismas reglas que la versión 0015.
-- Postgres estándar (portable).
-- =====================================================================

create or replace view public.v_estado_obligaciones
with (security_invoker = true) as
select x.inscripcion_id, x.estudiante_id, x.cohorte_id, x.plan_id,
       x.obligacion_id, x.padre_id, x.codigo, x.nombre, x.tipo, x.orden, x.horas,
       x.es_calificable, x.grupo_optativo, x.micromaestria_id,
       case
         when x.es_calificable then x.estado_hoja
         when x.n_total > 0 then
           case when x.n_aprob = x.n_total then 'aprobado'
                when x.n_aprob > 0 then 'parcial'
                else 'pendiente' end
         else x.estado_hoja
       end as estado,
       case
         when x.es_calificable then x.via
         when x.n_total > 0 and x.n_aprob = x.n_total then
           case when x.via_min = x.via_max then x.via_min else 'mixta' end
       end as via,
       case when x.es_calificable then x.fecha else x.fecha_max end as fecha,
       x.calificacion_texto, x.tipo_intento, x.nro_recuperatorio,
       coalesce(x.cantidad_intentos, 0) as cantidad_intentos,
       x.detalle_reconocimiento, x.fecha_regularidad,
       x.n_total as hijos_total, x.n_aprob as hijos_aprobados,
       case when x.via = 'cambio_plan' then x.calificacion_origen end as calificacion_equivalencia,
       case when x.via = 'cambio_plan' and x.origen_codigo is not null
            then x.origen_codigo || ' (' || x.origen_plan || ')' end as origen_equivalencia
from (
  -- Totales de cada módulo: el módulo y sus asignaturas comparten la partición
  -- (solo la fila del módulo recibe los totales; sus asignaturas quedan en 0, como antes)
  select c.*,
         case when c.padre_id is null then count(*) filter (where c.padre_id is not null and c.estado_hoja <> 'no_aplica') over g else 0 end as n_total,
         case when c.padre_id is null then count(*) filter (where c.padre_id is not null and c.estado_hoja = 'aprobado')   over g else 0 end as n_aprob,
         case when c.padre_id is null then min(c.via)  filter (where c.padre_id is not null and c.estado_hoja = 'aprobado') over g end as via_min,
         case when c.padre_id is null then max(c.via)  filter (where c.padre_id is not null and c.estado_hoja = 'aprobado') over g end as via_max,
         case when c.padre_id is null then max(c.fecha) filter (where c.padre_id is not null and c.estado_hoja = 'aprobado') over g end as fecha_max
  from (
    -- Optativas: si eligió otra opción, o no eligió y ya aprobó otra, esta "no aplica"
    select h.*,
           case
             when h.grupo_optativo is null then h.estado_base
             when h.opcion_elegida_id is not null and h.opcion_elegida_id <> h.obligacion_id then 'no_aplica'
             when h.opcion_elegida_id is null and h.estado_base <> 'aprobado'
                  and count(*) filter (where h.estado_base = 'aprobado') over o > 0 then 'no_aplica'
             else h.estado_base
           end as estado_hoja
    from (
      select b.*,
             case when b.resultado = 'aprobado'          then 'aprobado'
                  when b.via_reconocimiento is not null  then 'aprobado'
                  when b.resultado is not null           then b.resultado
                  else 'pendiente' end as estado_base,
             case when b.resultado = 'aprobado'          then 'cursado'
                  when b.via_reconocimiento is not null  then b.via_reconocimiento end as via,
             case when b.resultado = 'aprobado'          then b.fecha_examen
                  when b.via_reconocimiento is not null  then b.fecha_reconocimiento
                  else b.fecha_examen end as fecha
      from (
        select i.id as inscripcion_id, i.estudiante_id, i.cohorte_id, i.plan_id,
               o.id as obligacion_id, o.padre_id, o.codigo, o.nombre, o.tipo, o.orden, o.horas,
               o.es_calificable, o.grupo_optativo, o.micromaestria_id,
               rv.resultado, rv.fecha_examen, rv.calificacion_texto, rv.tipo_intento,
               rv.nro_recuperatorio, rv.cantidad_intentos,
               rc.via as via_reconocimiento, rc.fecha as fecha_reconocimiento,
               rc.detalle as detalle_reconocimiento,
               rg.fecha_regularidad,
               eo.obligacion_id as opcion_elegida_id,
               rc.calificacion_origen, rc.origen_codigo, rc.origen_plan
        from public.inscripciones i
        join public.obligaciones_curriculares o on o.plan_id = i.plan_id
        left join public.v_resultado_vigente rv
               on rv.estudiante_id = i.estudiante_id and rv.obligacion_id = o.id
        left join public.v_reconocimiento_vigente rc
               on rc.estudiante_id = i.estudiante_id and rc.obligacion_id = o.id
        left join public.regularidades rg
               on rg.estudiante_id = i.estudiante_id and rg.obligacion_id = o.id
        left join public.elecciones_optativas eo
               on eo.estudiante_id = i.estudiante_id and eo.plan_id = i.plan_id
              and eo.grupo_optativo = o.grupo_optativo
      ) b
    ) h
    window o as (partition by h.cohorte_id, h.inscripcion_id, h.grupo_optativo)
  ) c
  window g as (partition by c.cohorte_id, c.inscripcion_id, coalesce(c.padre_id, c.obligacion_id))
) x;

-- Índice para "readmitido en…" (busca la inscripción siguiente)
create index if not exists inscripciones_anterior_idx on public.inscripciones (inscripcion_anterior_id);

-- Después de cargas masivas conviene actualizar las estadísticas internas:
--   analyze public.intentos_examen, public.reconocimientos, public.inscripciones;
