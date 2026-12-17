-- =====================================================================
-- 0037 · Carreras que requieren entrevista de admisión
-- Si está marcado, el formulario de preinscripción le informa al
-- interesado que la entrevista es necesaria (MRS y MAGNAGRO).
-- =====================================================================

alter table public.programas add column entrevista_requerida boolean not null default false;
update public.programas set entrevista_requerida = true where codigo in ('MRS', 'MAGNAGRO');

create or replace function public.preinsc_carreras() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'nombre', nombre,
                                               'coordinador', coordinador, 'coordinador_cargo', coordinador_cargo,
                                               'entrevista_requerida', entrevista_requerida) order by nombre), '[]'::jsonb)
  from public.programas where tipo in ('maestria', 'especializacion', 'doctorado')
$$;
revoke all on function public.preinsc_carreras() from public, anon, authenticated;
