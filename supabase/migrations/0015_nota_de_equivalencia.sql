-- =====================================================================
-- 0015 · Las equivalencias muestran la nota del módulo de origen
-- Ej.: M1 (plan 2015) aprobado con "8 (ocho)" -> M1.1, M1.2, M1.3 y M4.1
-- del plan 2023 figuran "8 · Equivalencia de M1 (Plan 2015)".
-- Solo agrega columnas al final de las vistas (no cambia ninguna regla).
-- Postgres estándar (portable).
-- =====================================================================

create or replace view public.v_reconocimiento_vigente
with (security_invoker = true) as
select distinct on (r.estudiante_id, r.obligacion_id)
       r.estudiante_id, r.obligacion_id, r.id as reconocimiento_id, r.via, r.fecha,
       r.resolucion,
       case r.via
         when 'micromaestria' then 'Reconocido por Micro ' || coalesce(m.numero::text, '?')
         else 'Equivalencia por cambio de plan'
       end
       || coalesce(' (' || case n.tipo when 'resolucion' then 'Res. ' when 'ordenanza' then 'Ord. '
                                       when 'acta' then 'Acta ' else '' end || n.numero || ')', '') as detalle,
       -- nuevas columnas
       o.codigo  as origen_codigo,
       pl.nombre as origen_plan,
       rv.calificacion_texto as calificacion_origen
from public.reconocimientos r
left join public.micromaestrias m on m.id = r.micromaestria_id
left join public.normativas n on n.id = r.normativa_id
left join public.obligaciones_curriculares o on o.id = r.obligacion_origen_id
left join public.planes_estudio pl on pl.id = o.plan_id
left join public.v_resultado_vigente rv
       on rv.estudiante_id = r.estudiante_id and rv.obligacion_id = r.obligacion_origen_id
where not r.anulado
order by r.estudiante_id, r.obligacion_id, r.fecha, r.id;

create or replace view public.v_estado_obligaciones
with (security_invoker = true) as
with base as (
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
),
hojas as (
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
  from base b
),
con_optativas as (
  select h.*,
         case
           when h.grupo_optativo is null then h.estado_base
           when h.opcion_elegida_id is not null and h.opcion_elegida_id <> h.obligacion_id then 'no_aplica'
           when h.opcion_elegida_id is null and h.estado_base <> 'aprobado'
                and exists (select 1 from hojas h2
                             where h2.inscripcion_id = h.inscripcion_id
                               and h2.grupo_optativo = h.grupo_optativo
                               and h2.obligacion_id <> h.obligacion_id
                               and h2.estado_base = 'aprobado') then 'no_aplica'
           else h.estado_base
         end as estado_hoja
  from hojas h
)
select c.inscripcion_id, c.estudiante_id, c.cohorte_id, c.plan_id,
       c.obligacion_id, c.padre_id, c.codigo, c.nombre, c.tipo, c.orden, c.horas,
       c.es_calificable, c.grupo_optativo, c.micromaestria_id,
       case
         when c.es_calificable then c.estado_hoja
         when hijos.n_total > 0 then
           case when hijos.n_aprob = hijos.n_total then 'aprobado'
                when hijos.n_aprob > 0 then 'parcial'
                else 'pendiente' end
         else c.estado_hoja
       end as estado,
       case
         when c.es_calificable then c.via
         when hijos.n_total > 0 and hijos.n_aprob = hijos.n_total then
           case when hijos.n_vias = 1 then hijos.una_via else 'mixta' end
       end as via,
       case when c.es_calificable then c.fecha else hijos.fecha_max end as fecha,
       c.calificacion_texto, c.tipo_intento, c.nro_recuperatorio,
       coalesce(c.cantidad_intentos, 0) as cantidad_intentos,
       c.detalle_reconocimiento, c.fecha_regularidad,
       hijos.n_total as hijos_total, hijos.n_aprob as hijos_aprobados,
       -- nuevas columnas: nota y módulo de origen de la equivalencia
       case when c.via = 'cambio_plan' then c.calificacion_origen end as calificacion_equivalencia,
       case when c.via = 'cambio_plan' and c.origen_codigo is not null
            then c.origen_codigo || ' (' || c.origen_plan || ')' end as origen_equivalencia
from con_optativas c
left join lateral (
  select count(*) filter (where h.estado_hoja <> 'no_aplica')        as n_total,
         count(*) filter (where h.estado_hoja = 'aprobado')          as n_aprob,
         count(distinct h.via) filter (where h.estado_hoja = 'aprobado') as n_vias,
         min(h.via) filter (where h.estado_hoja = 'aprobado')        as una_via,
         max(h.fecha) filter (where h.estado_hoja = 'aprobado')      as fecha_max
  from con_optativas h
  where h.inscripcion_id = c.inscripcion_id and h.padre_id = c.obligacion_id
) hijos on true;
