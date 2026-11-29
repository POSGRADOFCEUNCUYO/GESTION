-- =====================================================================
-- 0008 · Funciones de negocio (las llaman los botones del sitio)
-- Postgres estándar (portable). Todas exigen el rol administrador,
-- salvo aplicar_bajas_automaticas, que solo corre la tarea programada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Cambio de estado manual (con motivo y resolución para el historial).
-- Un cambio manual "gana" sobre la baja automática: si el plazo ya
-- venció, se marca el período para que el sistema no lo vuelva a tocar.
-- ---------------------------------------------------------------------
create or replace function public.cambiar_estado(
  p_inscripcion_id bigint,
  p_estado         text,
  p_motivo         text default null,
  p_resolucion     text default null)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_ins public.inscripciones%rowtype;
begin
  perform public.exigir_admin();

  select * into v_ins from public.inscripciones where id = p_inscripcion_id for update;
  if not found then
    raise exception 'No existe la inscripción %.', p_inscripcion_id;
  end if;
  if v_ins.estado = p_estado then
    return;
  end if;

  perform public.fijar_contexto_cambio('manual', p_motivo, p_resolucion);

  update public.inscripciones
     set estado = p_estado,
         fecha_egreso = case
           when p_estado = 'egresado' then coalesce(fecha_egreso,
                (select fecha_egreso_calculada from public.v_resumen_inscripcion where inscripcion_id = p_inscripcion_id))
           else null end,
         resolucion_egreso = case when p_estado = 'egresado' then coalesce(p_resolucion, resolucion_egreso) else null end
   where id = p_inscripcion_id;

  update public.periodos_inscripcion
     set baja_automatica_aplicada = true
   where inscripcion_id = p_inscripcion_id
     and fecha_vencimiento < current_date
     and not baja_automatica_aplicada;

  perform public.fijar_contexto_cambio(null, null, null);
end;
$$;

-- ---------------------------------------------------------------------
-- Confirmar egreso. Solo si "Cumple requisitos para egresar".
-- Fecha de egreso:
--   con trabajo final  -> fecha de la defensa aprobada
--   sin trabajo final  -> última fecha de aprobación
-- ---------------------------------------------------------------------
create or replace function public.confirmar_egreso(
  p_inscripcion_id bigint,
  p_resolucion     text default null)
returns date
language plpgsql
set search_path = public
as $$
declare
  v_res record;
begin
  perform public.exigir_admin();

  select * into v_res from public.v_resumen_inscripcion where inscripcion_id = p_inscripcion_id;
  if not found then
    raise exception 'No existe la inscripción %.', p_inscripcion_id;
  end if;
  if v_res.estado = 'egresado' then
    raise exception 'El estudiante ya figura como Egresado.';
  end if;
  if not v_res.es_vigente then
    raise exception 'Esta no es la inscripción vigente del estudiante.';
  end if;
  if not v_res.cumple_requisitos then
    raise exception 'El estudiante todavía no cumple los requisitos para egresar. Le falta: %.',
      concat_ws(' y ',
        case when v_res.faltantes > 0 then v_res.faltantes || ' obligación(es) curricular(es)' end,
        case when v_res.tiene_trabajo_final and not v_res.tf_aprobado then 'aprobar el trabajo final' end);
  end if;
  if v_res.fecha_egreso_calculada is null then
    raise exception 'No se puede calcular la fecha de egreso: falta cargar la fecha de defensa o de examen.';
  end if;

  perform public.fijar_contexto_cambio('egreso', 'Egreso confirmado', p_resolucion);
  update public.inscripciones
     set estado = 'egresado',
         fecha_egreso = v_res.fecha_egreso_calculada,
         resolucion_egreso = p_resolucion
   where id = p_inscripcion_id;
  perform public.fijar_contexto_cambio(null, null, null);

  return v_res.fecha_egreso_calculada;
end;
$$;

-- ---------------------------------------------------------------------
-- Aplica equivalencias entre planes (Res. 0793/2026) a un estudiante:
-- por cada obligación aprobada del plan de origen (cursada o reconocida),
-- crea los reconocimientos del plan de destino. Devuelve cuántos creó.
-- Uso interno (la llaman cambiar_plan_* y readmitir).
-- ---------------------------------------------------------------------
create or replace function public.aplicar_equivalencias(
  p_estudiante_id bigint,
  p_plan_origen   bigint,
  p_plan_destino  bigint,
  p_fecha         date,
  p_resolucion    text)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_n int;
begin
  perform public.exigir_admin();

  with aprobadas_origen as (
    select o.id
    from public.obligaciones_curriculares o
    where o.plan_id = p_plan_origen
      and o.es_calificable
      and (exists (select 1 from public.intentos_examen ie
                    where ie.estudiante_id = p_estudiante_id and ie.obligacion_id = o.id
                      and ie.resultado = 'aprobado')
        or exists (select 1 from public.reconocimientos r
                    where r.estudiante_id = p_estudiante_id and r.obligacion_id = o.id
                      and not r.anulado))
  ),
  nuevas as (
    insert into public.reconocimientos
      (estudiante_id, obligacion_id, via, regla_id, obligacion_origen_id, normativa_id, resolucion, fecha)
    select distinct on (rr.destino_obligacion_id)
           p_estudiante_id, rr.destino_obligacion_id, 'cambio_plan', rr.id,
           rr.origen_obligacion_id, rr.normativa_id, p_resolucion, p_fecha
    from public.reglas_reconocimiento rr
    join public.obligaciones_curriculares d on d.id = rr.destino_obligacion_id
    where rr.tipo = 'cambio_plan'
      and rr.origen_obligacion_id in (select id from aprobadas_origen)
      and d.plan_id = p_plan_destino
      and not exists (select 1 from public.reconocimientos r2
                       where r2.estudiante_id = p_estudiante_id
                         and r2.obligacion_id = rr.destino_obligacion_id
                         and r2.via = 'cambio_plan' and not r2.anulado)
    order by rr.destino_obligacion_id, rr.id
    returning 1
  )
  select count(*) into v_n from nuevas;

  -- Si la equivalencia otorga una optativa, queda registrada como su elección.
  insert into public.elecciones_optativas (estudiante_id, plan_id, grupo_optativo, obligacion_id)
  select r.estudiante_id, d.plan_id, d.grupo_optativo, d.id
  from public.reconocimientos r
  join public.obligaciones_curriculares d on d.id = r.obligacion_id
  where r.estudiante_id = p_estudiante_id
    and d.plan_id = p_plan_destino
    and d.grupo_optativo is not null
    and not r.anulado
  on conflict do nothing;

  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Pasar UN estudiante (su inscripción) a otro plan.
-- Devuelve cuántas obligaciones se le reconocieron por equivalencia.
-- ---------------------------------------------------------------------
create or replace function public.cambiar_plan_inscripcion(
  p_inscripcion_id bigint,
  p_plan_destino   bigint,
  p_fecha          date default current_date,
  p_resolucion     text default null)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_ins public.inscripciones%rowtype;
  v_pl  public.planes_estudio%rowtype;
  v_n   int;
begin
  perform public.exigir_admin();

  select * into v_ins from public.inscripciones where id = p_inscripcion_id for update;
  if not found then
    raise exception 'No existe la inscripción %.', p_inscripcion_id;
  end if;
  if v_ins.plan_id = p_plan_destino then
    raise exception 'El estudiante ya está en ese plan.';
  end if;

  select * into v_pl from public.planes_estudio where id = p_plan_destino;
  if not found or v_pl.programa_id <> v_ins.programa_id then
    raise exception 'El plan elegido no pertenece al mismo programa.';
  end if;
  if v_pl.vigente_hasta is not null and v_pl.vigente_hasta < p_fecha then
    raise exception 'El plan "%" ya no está vigente (terminó el %).', v_pl.nombre, to_char(v_pl.vigente_hasta, 'DD/MM/YYYY');
  end if;

  update public.inscripciones set plan_id = p_plan_destino where id = p_inscripcion_id;

  insert into public.cambios_plan (inscripcion_id, plan_origen_id, plan_destino_id, fecha, resolucion)
  values (p_inscripcion_id, v_ins.plan_id, p_plan_destino, p_fecha, p_resolucion);

  v_n := public.aplicar_equivalencias(v_ins.estudiante_id, v_ins.plan_id, p_plan_destino, p_fecha, p_resolucion);
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Pasar VARIOS estudiantes a otro plan (botón "pasar en lote", p. ej.
-- para los que siguen en el plan 2015 después del 31/03/2027).
-- Devuelve cuántas inscripciones cambió.
-- ---------------------------------------------------------------------
create or replace function public.cambiar_plan_lote(
  p_inscripcion_ids bigint[],
  p_plan_destino    bigint,
  p_fecha           date default current_date,
  p_resolucion      text default null)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_id bigint;
  v_n  int := 0;
begin
  perform public.exigir_admin();
  foreach v_id in array p_inscripcion_ids loop
    if (select plan_id from public.inscripciones where id = v_id) <> p_plan_destino then
      perform public.cambiar_plan_inscripcion(v_id, p_plan_destino, p_fecha, p_resolucion);
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Pasar una COHORTE entera a otro plan: cambia el plan de la cohorte y
-- de sus estudiantes vigentes que no egresaron. Los registros históricos
-- (readmitidos en otra cohorte) no se tocan. Devuelve cuántos cambió.
-- ---------------------------------------------------------------------
create or replace function public.cambiar_plan_cohorte(
  p_cohorte_id   bigint,
  p_plan_destino bigint,
  p_fecha        date default current_date,
  p_resolucion   text default null)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_ids bigint[];
begin
  perform public.exigir_admin();

  update public.cohortes set plan_id = p_plan_destino where id = p_cohorte_id;
  if not found then
    raise exception 'No existe la cohorte %.', p_cohorte_id;
  end if;

  select coalesce(array_agg(id), '{}') into v_ids
  from public.inscripciones
  where cohorte_id = p_cohorte_id
    and es_vigente
    and estado <> 'egresado'
    and plan_id <> p_plan_destino;

  return public.cambiar_plan_lote(v_ids, p_plan_destino, p_fecha, p_resolucion);
end;
$$;

-- ---------------------------------------------------------------------
-- Readmisión. Crea una inscripción nueva en la cohorte elegida, con
-- estado Readmitido y un período nuevo de 36 meses desde p_fecha.
-- La inscripción anterior queda como histórica con el estado que tenía.
-- Si el plan cambia, aplica las equivalencias. Devuelve el id nuevo.
-- ---------------------------------------------------------------------
create or replace function public.readmitir(
  p_inscripcion_id bigint,
  p_cohorte_id     bigint,
  p_fecha          date default current_date,
  p_resolucion     text default null,
  p_plan_id        bigint default null)
returns bigint
language plpgsql
set search_path = public
as $$
declare
  v_ant  public.inscripciones%rowtype;
  v_coh  public.cohortes%rowtype;
  v_pl   public.planes_estudio%rowtype;
  v_plan bigint;
  v_id   bigint;
begin
  perform public.exigir_admin();

  select * into v_ant from public.inscripciones where id = p_inscripcion_id for update;
  if not found then
    raise exception 'No existe la inscripción %.', p_inscripcion_id;
  end if;
  if not v_ant.es_vigente then
    raise exception 'Solo se puede readmitir desde la inscripción vigente del estudiante.';
  end if;
  if v_ant.estado not in ('abandono','baja') then
    raise exception 'Solo se puede readmitir a estudiantes en estado Abandonó o Baja.';
  end if;

  select * into v_coh from public.cohortes where id = p_cohorte_id;
  if not found or v_coh.programa_id <> v_ant.programa_id then
    raise exception 'La cohorte elegida no existe o pertenece a otro programa.';
  end if;

  v_plan := coalesce(p_plan_id, v_coh.plan_id);
  select * into v_pl from public.planes_estudio where id = v_plan;
  if v_pl.programa_id <> v_ant.programa_id then
    raise exception 'El plan elegido no pertenece al mismo programa.';
  end if;
  if v_pl.vigente_hasta is not null and p_fecha > v_pl.vigente_hasta then
    raise exception 'El plan "%" terminó el %: la readmisión debe tramitarse por el plan sucesor.',
      v_pl.nombre, to_char(v_pl.vigente_hasta, 'DD/MM/YYYY');
  end if;

  -- La inscripción anterior deja de ser la vigente (conserva su estado).
  update public.inscripciones set es_vigente = false where id = v_ant.id;

  perform public.fijar_contexto_cambio('readmision', 'Readmisión en ' || v_coh.nombre, p_resolucion);
  insert into public.inscripciones
    (estudiante_id, cohorte_id, plan_id, alcance, fecha_inscripcion, estado,
     es_vigente, tipo_ingreso, inscripcion_anterior_id, resolucion)
  values
    (v_ant.estudiante_id, p_cohorte_id, v_plan, v_ant.alcance, p_fecha, 'readmitido',
     true, 'readmision', v_ant.id, p_resolucion)
  returning id into v_id;
  perform public.fijar_contexto_cambio(null, null, null);

  if v_plan <> v_ant.plan_id then
    insert into public.cambios_plan (inscripcion_id, plan_origen_id, plan_destino_id, fecha, resolucion)
    values (v_id, v_ant.plan_id, v_plan, p_fecha, p_resolucion);
    perform public.aplicar_equivalencias(v_ant.estudiante_id, v_ant.plan_id, v_plan, p_fecha, p_resolucion);
  end if;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Reconocimiento por micromaestría (Acta 55). Requiere que esté cargada
-- la aprobación de la micro (certificados_micro.fecha_aprobacion).
-- Se aplica al plan de la inscripción vigente. Devuelve cuántos creó.
-- ---------------------------------------------------------------------
create or replace function public.aplicar_reconocimiento_micro(
  p_estudiante_id    bigint,
  p_micromaestria_id bigint,
  p_resolucion       text default null)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_cert  public.certificados_micro%rowtype;
  v_micro public.micromaestrias%rowtype;
  v_plan  bigint;
  v_n     int;
begin
  perform public.exigir_admin();

  select * into v_micro from public.micromaestrias where id = p_micromaestria_id;
  select * into v_cert from public.certificados_micro
   where estudiante_id = p_estudiante_id and micromaestria_id = p_micromaestria_id;
  if not found or v_cert.fecha_aprobacion is null then
    raise exception 'Primero registrá la aprobación de la micromaestría (fecha de aprobación).';
  end if;

  select plan_id into v_plan from public.inscripciones
   where estudiante_id = p_estudiante_id and programa_id = v_micro.programa_id and es_vigente;
  if v_plan is null then
    raise exception 'El estudiante no tiene una inscripción vigente en este programa.';
  end if;

  with nuevas as (
    insert into public.reconocimientos
      (estudiante_id, obligacion_id, via, regla_id, micromaestria_id, normativa_id, resolucion, fecha)
    select p_estudiante_id, rr.destino_obligacion_id, 'micromaestria', rr.id,
           p_micromaestria_id, rr.normativa_id, p_resolucion, v_cert.fecha_aprobacion
    from public.reglas_reconocimiento rr
    join public.obligaciones_curriculares d on d.id = rr.destino_obligacion_id
    where rr.tipo = 'micromaestria'
      and rr.origen_micromaestria_id = p_micromaestria_id
      and d.plan_id = v_plan
      and not exists (select 1 from public.reconocimientos r2
                       where r2.estudiante_id = p_estudiante_id
                         and r2.obligacion_id = rr.destino_obligacion_id
                         and r2.via = 'micromaestria' and not r2.anulado)
    returning 1
  )
  select count(*) into v_n from nuevas;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Baja automática (la corre la tarea programada una vez por día).
-- Pasa a Baja a quienes tienen el plazo vencido, si:
--   · están en Activo o Readmitido,
--   · su inscripción es vigente y de carrera completa,
--   · en ese período todavía no se aplicó la baja automática.
-- Se considera vencido desde el día siguiente a la fecha de vencimiento.
-- Devuelve cuántos estudiantes pasó a Baja.
-- ---------------------------------------------------------------------
create or replace function public.aplicar_bajas_automaticas()
returns int
language plpgsql
set search_path = public
as $$
declare
  r   record;
  v_n int := 0;
begin
  for r in
    select p.id as periodo_id, i.id as inscripcion_id, p.fecha_vencimiento
    from public.periodos_inscripcion p
    join public.inscripciones i on i.id = p.inscripcion_id
    where i.es_vigente
      and i.estado in ('activo','readmitido')
      and i.alcance = 'carrera'
      and not p.baja_automatica_aplicada
      and p.fecha_vencimiento < current_date
    for update of p, i
  loop
    perform public.fijar_contexto_cambio('automatico',
      'Plazo vencido el ' || to_char(r.fecha_vencimiento, 'DD/MM/YYYY'), null);
    update public.inscripciones set estado = 'baja' where id = r.inscripcion_id;
    update public.periodos_inscripcion
       set baja_automatica_aplicada = true, fecha_baja_automatica = current_date
     where id = r.periodo_id;
    v_n := v_n + 1;
  end loop;
  perform public.fijar_contexto_cambio(null, null, null);
  return v_n;
end;
$$;
