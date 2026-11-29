-- =====================================================================
-- 0007 · Vistas (cálculos que el sitio solo lee)
-- security_invoker = true: las vistas respetan los permisos (RLS) de
-- quien consulta. Requiere Postgres 15 o superior.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Resultado vigente de cada obligación, por estudiante.
-- Regla: si tiene ALGÚN intento Aprobado, está aprobada (con la fecha del
-- primer aprobado) y ya no se pierde. Si no, vale el último intento con
-- calificación válida (Desaprobado o Ausente). Las palabras que no son
-- calificación ("sin nota") no cuentan.
-- ---------------------------------------------------------------------
create view public.v_resultado_vigente
with (security_invoker = true) as
with validos as (
  select ie.*,
         row_number() over (
           partition by ie.estudiante_id, ie.obligacion_id
           order by (ie.resultado = 'aprobado') desc,
                    case when ie.resultado = 'aprobado' then ie.fecha_examen end asc nulls last,
                    ie.fecha_examen desc nulls last,
                    coalesce(ie.nro_recuperatorio, 0) desc,
                    ie.id desc
         ) as rn,
         count(*) over (partition by ie.estudiante_id, ie.obligacion_id) as cantidad_intentos
  from public.intentos_examen ie
  where ie.resultado is not null
)
select estudiante_id, obligacion_id, id as intento_id, resultado, calificacion_texto,
       fecha_examen, tipo as tipo_intento, nro_recuperatorio, cantidad_intentos
from validos
where rn = 1;

-- ---------------------------------------------------------------------
-- Reconocimiento vigente (no anulado) de cada obligación, por estudiante.
-- ---------------------------------------------------------------------
create view public.v_reconocimiento_vigente
with (security_invoker = true) as
select distinct on (r.estudiante_id, r.obligacion_id)
       r.estudiante_id, r.obligacion_id, r.id as reconocimiento_id, r.via, r.fecha,
       r.resolucion,
       case r.via
         when 'micromaestria' then 'Reconocido por Micro ' || coalesce(m.numero::text, '?')
         else 'Equivalencia por cambio de plan'
       end
       || coalesce(' (' || case n.tipo when 'resolucion' then 'Res. ' when 'ordenanza' then 'Ord. '
                                       when 'acta' then 'Acta ' else '' end || n.numero || ')', '') as detalle
from public.reconocimientos r
left join public.micromaestrias m on m.id = r.micromaestria_id
left join public.normativas n on n.id = r.normativa_id
where not r.anulado
order by r.estudiante_id, r.obligacion_id, r.fecha, r.id;

-- ---------------------------------------------------------------------
-- Estado de cada obligación del plan, para cada inscripción.
-- Es la base de la grilla de la cohorte y del perfil.
--   estado: aprobado | parcial (módulo a medias) | desaprobado | ausente
--           | pendiente | no_aplica (optativa no elegida)
--   via:    cursado | micromaestria | cambio_plan | mixta (solo módulos)
-- ---------------------------------------------------------------------
create view public.v_estado_obligaciones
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
         eo.obligacion_id as opcion_elegida_id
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
           -- eligió otra opción del grupo
           when h.opcion_elegida_id is not null and h.opcion_elegida_id <> h.obligacion_id then 'no_aplica'
           -- no eligió, pero ya aprobó otra opción del grupo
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
       hijos.n_total as hijos_total, hijos.n_aprob as hijos_aprobados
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

-- ---------------------------------------------------------------------
-- Resumen por inscripción: lo que muestran el listado y el perfil.
-- ---------------------------------------------------------------------
create view public.v_resumen_inscripcion
with (security_invoker = true) as
with req as (
  select inscripcion_id,
         count(*) filter (where es_calificable and grupo_optativo is null)                         as n_oblig,
         count(*) filter (where es_calificable and grupo_optativo is null and estado = 'aprobado') as n_oblig_aprob,
         count(distinct grupo_optativo) filter (where es_calificable and grupo_optativo is not null) as n_grupos,
         count(distinct grupo_optativo) filter (where es_calificable and grupo_optativo is not null
                                                  and estado = 'aprobado')                         as n_grupos_aprob,
         max(fecha) filter (where es_calificable and estado = 'aprobado')                          as fecha_ultima_aprobacion
  from public.v_estado_obligaciones
  group by inscripcion_id
),
tf as (
  select t.estudiante_id, t.programa_id, t.id as trabajo_final_id, t.estado_avance,
         coalesce(bool_or(public.nota_aprueba(p.escala_tf_id, ti.nota)), false)                as tf_aprobado,
         min(ti.fecha_defensa) filter (where public.nota_aprueba(p.escala_tf_id, ti.nota))       as fecha_defensa_aprobada
  from public.trabajos_finales t
  join public.programas p on p.id = t.programa_id
  left join public.tf_instancias ti on ti.trabajo_final_id = t.id and ti.nota is not null
  group by t.estudiante_id, t.programa_id, t.id, t.estado_avance
),
calc as (
  select i.*,
         coalesce(r.n_oblig, 0) + coalesce(r.n_grupos, 0)             as total_requeridas,
         coalesce(r.n_oblig_aprob, 0) + coalesce(r.n_grupos_aprob, 0) as aprobadas,
         r.fecha_ultima_aprobacion,
         tf.trabajo_final_id, tf.estado_avance as tf_estado_avance,
         coalesce(tf.tf_aprobado, false) as tf_aprobado,
         tf.fecha_defensa_aprobada
  from public.inscripciones i
  left join req r on r.inscripcion_id = i.id
  left join tf on tf.estudiante_id = i.estudiante_id and tf.programa_id = i.programa_id
)
select c.id as inscripcion_id, c.estudiante_id,
       e.apellido, e.nombre,
       e.apellido || coalesce(', ' || e.nombre, '') as apellido_nombre,
       e.tipo_documento, e.nro_documento, e.email, e.legajo,
       (e.pais_titulo is not null and public.normalizar_texto(e.pais_titulo) <> 'argentina') as titulo_extranjero,
       c.programa_id, pr.codigo as programa_codigo, pr.nombre as programa_nombre, pr.tipo as programa_tipo,
       c.cohorte_id, co.nombre as cohorte_nombre,
       c.plan_id, pl.nombre as plan_nombre, pl.tiene_trabajo_final,
       c.alcance, c.fecha_inscripcion, c.estado, es.nombre as estado_nombre, es.color as estado_color,
       c.es_vigente, c.tipo_ingreso, c.inscripcion_anterior_id, c.resolucion,
       c.fecha_egreso, c.resolucion_egreso,
       pe.fecha_vencimiento, pe.baja_automatica_aplicada,
       (pe.fecha_vencimiento - current_date) as dias_para_vencer,
       c.total_requeridas, c.aprobadas,
       (c.total_requeridas - c.aprobadas) as faltantes,
       c.trabajo_final_id, c.tf_estado_avance, c.tf_aprobado,
       (c.es_vigente and c.estado <> 'egresado'
        and c.total_requeridas > 0 and c.aprobadas = c.total_requeridas
        and (not pl.tiene_trabajo_final or c.tf_aprobado))           as cumple_requisitos,
       case when pl.tiene_trabajo_final then c.fecha_defensa_aprobada
            else c.fecha_ultima_aprobacion end                         as fecha_egreso_calculada,
       (pl.vigente_hasta is not null and pl.vigente_hasta < current_date
        and c.es_vigente and c.estado in ('activo','readmitido'))     as plan_vencido,
       sig.id as readmision_inscripcion_id,
       sig.cohorte_nombre as readmitido_en
from calc c
join public.estudiantes e     on e.id  = c.estudiante_id
join public.programas pr      on pr.id = c.programa_id
join public.cohortes co       on co.id = c.cohorte_id
join public.planes_estudio pl on pl.id = c.plan_id
join public.estados es        on es.codigo = c.estado
left join public.periodos_inscripcion pe on pe.inscripcion_id = c.id
left join lateral (
  select i2.id, c2.nombre as cohorte_nombre
  from public.inscripciones i2
  join public.cohortes c2 on c2.id = i2.cohorte_id
  where i2.inscripcion_anterior_id = c.id
  order by i2.id desc
  limit 1
) sig on true;

-- ---------------------------------------------------------------------
-- Tarjetas del dashboard: totales por programa (solo inscripciones
-- vigentes: cada estudiante se cuenta una vez por programa).
-- ---------------------------------------------------------------------
create view public.v_dashboard_programas
with (security_invoker = true) as
select pr.id as programa_id, pr.codigo, pr.nombre, pr.tipo, pr.activo,
       (select count(*) from public.cohortes c where c.programa_id = pr.id) as cantidad_cohortes,
       count(v.inscripcion_id) filter (where v.es_vigente)                                as total,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'activo')        as activos,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'readmitido')    as readmitidos,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'abandono')      as abandonos,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'baja')          as bajas,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'egresado')      as egresados,
       count(v.inscripcion_id) filter (where v.cumple_requisitos)                         as cumplen_requisitos,
       count(v.inscripcion_id) filter (where v.plan_vencido)                              as en_plan_vencido,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado in ('activo','readmitido')
                                         and v.alcance = 'carrera'
                                         and v.fecha_vencimiento between current_date and current_date + 90) as vencen_90_dias
from public.programas pr
left join public.v_resumen_inscripcion v on v.programa_id = pr.id
group by pr.id;

-- ---------------------------------------------------------------------
-- Encabezado de cada cohorte (contadores, como en la imagen de referencia).
-- Los totales cuentan solo a quienes tienen su inscripción vigente en
-- ESTA cohorte; los readmitidos en otra cohorte figuran como históricos.
-- ---------------------------------------------------------------------
create view public.v_resumen_cohortes
with (security_invoker = true) as
select co.id as cohorte_id, co.programa_id, co.nombre, co.fecha_inicio, co.fecha_fin,
       co.abierta_a_readmision, co.plan_id, pl.nombre as plan_nombre,
       count(v.inscripcion_id) filter (where v.es_vigente)                             as total,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'activo')     as activos,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'readmitido') as readmitidos,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'abandono')   as abandonos,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'baja')       as bajas,
       count(v.inscripcion_id) filter (where v.es_vigente and v.estado = 'egresado')   as egresados,
       count(v.inscripcion_id) filter (where v.cumple_requisitos)                      as cumplen_requisitos,
       count(v.inscripcion_id) filter (where not v.es_vigente)                         as historicos
from public.cohortes co
join public.planes_estudio pl on pl.id = co.plan_id
left join public.v_resumen_inscripcion v on v.cohorte_id = co.id
group by co.id, pl.nombre;
