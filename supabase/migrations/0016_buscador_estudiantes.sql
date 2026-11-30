-- =====================================================================
-- 0016 · Buscador general de estudiantes
-- Busca por apellido, nombre o documento, sin importar mayúsculas,
-- tildes ni puntos del DNI. Devuelve cada inscripción de la persona
-- (la vigente primero). Respeta RLS (security invoker).
-- Postgres estándar (portable).
-- =====================================================================

create or replace function public.buscar_estudiantes(p_texto text, p_limite int default 30)
returns table (
  estudiante_id bigint, apellido_nombre text, documento text, email text,
  inscripcion_id bigint, programa_codigo text, cohorte_id bigint, cohorte_nombre text,
  plan_nombre text, estado text, es_vigente boolean
)
language sql stable
set search_path = public
as $$
  with q as (
    select public.normalizar_texto(p_texto) as t,
           nullif(regexp_replace(coalesce(p_texto, ''), '[^0-9A-Za-z]', '', 'g'), '') as d
  ),
  coinciden as (
    select e.id
    from public.estudiantes e, q
    where length(coalesce(q.t, '')) >= 2
      and (
        -- todas las palabras buscadas aparecen en apellido + nombre
        not exists (
          select 1 from unnest(string_to_array(q.t, ' ')) palabra
          where public.normalizar_texto(e.apellido || ' ' || coalesce(e.nombre, '')) not like '%' || palabra || '%'
        )
        or (q.d is not null and length(q.d) >= 3
            and upper(regexp_replace(coalesce(e.nro_documento, ''), '[^0-9A-Za-z]', '', 'g')) like '%' || upper(q.d) || '%')
      )
    limit greatest(coalesce(p_limite, 30), 1)
  )
  select r.estudiante_id, r.apellido_nombre,
         nullif(trim(coalesce(r.tipo_documento, '') || ' ' || coalesce(r.nro_documento, '')), ''),
         r.email, r.inscripcion_id, r.programa_codigo, r.cohorte_id, r.cohorte_nombre,
         r.plan_nombre, r.estado, r.es_vigente
  from public.v_resumen_inscripcion r
  join coinciden c on c.id = r.estudiante_id
  order by r.apellido_nombre, r.es_vigente desc, r.fecha_inscripcion desc;
$$;

revoke execute on function public.buscar_estudiantes(text, int) from public, anon;
grant execute on function public.buscar_estudiantes(text, int) to authenticated;
