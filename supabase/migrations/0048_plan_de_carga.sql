-- =====================================================================
-- 0048 · Plan de carga: las cohortes de un plan pueden CARGAR las notas en
-- otro plan (MRS: cohortes del Plan 2023 cargan por módulos del Plan 2015).
-- Las notas del plan de carga se traducen solas al plan oficial con las
-- equivalencias (reglas "cambio_plan", Res. 0793/2026).
-- =====================================================================

alter table public.planes_estudio add column plan_carga_id bigint references public.planes_estudio(id);
comment on column public.planes_estudio.plan_carga_id is
  'Plan en el que se cargan las notas de las cohortes de este plan (se traducen con las equivalencias).';

update public.planes_estudio n set plan_carga_id = v.id
  from public.planes_estudio v, public.programas p
 where p.codigo = 'MRS' and n.programa_id = p.id and v.programa_id = p.id
   and n.nombre = 'Plan 2023' and v.nombre = 'Plan 2015';

-- Estado de cada obligación del PLAN DE CARGA para cada inscripción (misma lógica que v_estado_obligaciones)
do $$
declare d text;
begin
  d := pg_get_viewdef('public.v_estado_obligaciones'::regclass, true);
  if position('JOIN obligaciones_curriculares o ON o.plan_id = i.plan_id' in d) = 0
     or position('eo.plan_id = i.plan_id' in d) = 0 then
    raise exception 'La vista v_estado_obligaciones cambió: revisar 0048';
  end if;
  d := replace(d, 'JOIN obligaciones_curriculares o ON o.plan_id = i.plan_id',
    'JOIN planes_estudio pc ON pc.id = i.plan_id JOIN obligaciones_curriculares o ON o.plan_id = COALESCE(pc.plan_carga_id, i.plan_id)');
  d := replace(d, 'eo.plan_id = i.plan_id', 'eo.plan_id = o.plan_id');
  execute 'create view public.v_estado_obligaciones_carga with (security_invoker = true) as ' || d;
end $$;
grant select on public.v_estado_obligaciones_carga to authenticated;

-- Al cargar o borrar una nota del plan de carga, se actualizan las equivalencias en el plan oficial
create function public.tg_intento_equivalencias() returns trigger
language plpgsql set search_path = public as $$
declare v_est bigint; v_obl bigint; v_plan_carga bigint; r record; n record;
begin
  v_est := coalesce(new.estudiante_id, old.estudiante_id);
  v_obl := coalesce(new.obligacion_id, old.obligacion_id);
  select plan_id into v_plan_carga from public.obligaciones_curriculares where id = v_obl;
  for r in
    select distinct i.plan_id as plan_oficial from public.inscripciones i join public.planes_estudio pl on pl.id = i.plan_id
     where i.estudiante_id = v_est and i.es_vigente and pl.plan_carga_id = v_plan_carga
  loop
    -- Norma de las equivalencias entre esos planes (para la resolución y la fecha del reconocimiento)
    select nm.numero, nm.fecha into n from public.reglas_reconocimiento rr
      join public.obligaciones_curriculares o on o.id = rr.origen_obligacion_id
      join public.obligaciones_curriculares d on d.id = rr.destino_obligacion_id
      left join public.normativas nm on nm.id = rr.normativa_id
     where rr.tipo = 'cambio_plan' and o.plan_id = v_plan_carga and d.plan_id = r.plan_oficial
     order by rr.id limit 1;
    -- Si el módulo dejó de estar aprobado (se borró o corrigió la nota), se anulan sus equivalencias
    update public.reconocimientos rc set anulado = true
     where rc.estudiante_id = v_est and rc.via = 'cambio_plan' and not rc.anulado and rc.obligacion_origen_id = v_obl
       and rc.obligacion_id in (select id from public.obligaciones_curriculares where plan_id = r.plan_oficial)
       and not exists (select 1 from public.intentos_examen ie where ie.estudiante_id = v_est and ie.obligacion_id = v_obl and ie.resultado = 'aprobado');
    perform public.aplicar_equivalencias(v_est, v_plan_carga, r.plan_oficial,
      coalesce(n.fecha, current_date), case when n.numero is not null then 'Res. ' || n.numero end);
  end loop;
  return null;
end $$;
create trigger intento_equivalencias after insert or update or delete on public.intentos_examen
  for each row execute function public.tg_intento_equivalencias();
