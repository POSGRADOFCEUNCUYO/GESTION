-- =====================================================================
-- 0006 · Auditoría: quién cambió qué y cuándo
-- Postgres estándar (portable).
-- =====================================================================

create table public.auditoria (
  id            bigint generated always as identity primary key,
  tabla         text not null,
  registro_id   text,
  accion        text not null check (accion in ('INSERT','UPDATE','DELETE')),
  datos_antes   jsonb,
  datos_despues jsonb,
  usuario_id    uuid,            -- NULL = proceso automático
  fecha         timestamptz not null default now()
);
create index on public.auditoria (tabla, registro_id);
create index on public.auditoria (fecha);

-- SECURITY DEFINER: escribe en la auditoría aunque nadie tenga permiso
-- para tocar esa tabla directamente.
create or replace function public.tg_auditar()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_antes   jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_despues jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and v_antes = v_despues then
    return new;
  end if;
  insert into public.auditoria (tabla, registro_id, accion, datos_antes, datos_despues, usuario_id)
  values (tg_table_name,
          coalesce(v_despues ->> 'id', v_antes ->> 'id'),
          tg_op, v_antes, v_despues,
          public.usuario_actual());
  return coalesce(new, old);
end;
$$;

-- Activa la auditoría en las tablas importantes.
do $$
declare
  t text;
begin
  foreach t in array array[
    'perfiles','normativas','programas','planes_estudio','micromaestrias',
    'obligaciones_curriculares','reglas_reconocimiento','cohortes',
    'estudiantes','documentacion','inscripciones','inscripcion_micromaestrias',
    'periodos_inscripcion','cambios_plan','intentos_examen','regularidades',
    'reconocimientos','elecciones_optativas','certificados_micro',
    'trabajos_finales','tf_instancias','escalas_calificacion','escala_tramos'
  ] loop
    execute format(
      'create trigger auditar after insert or update or delete on public.%I
         for each row execute function public.tg_auditar()', t);
  end loop;
end;
$$;

-- Activa "actualizado_en" automático donde existe esa columna.
do $$
declare
  t text;
begin
  for t in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables tb
        on tb.table_schema = c.table_schema and tb.table_name = c.table_name
     where c.table_schema = 'public' and c.column_name = 'actualizado_en'
       and tb.table_type = 'BASE TABLE'
  loop
    execute format(
      'create trigger set_actualizado_en before update on public.%I
         for each row execute function public.tg_set_actualizado_en()', t);
  end loop;
end;
$$;
