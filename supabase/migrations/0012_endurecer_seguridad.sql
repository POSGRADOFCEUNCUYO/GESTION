-- =====================================================================
-- 0012 · Ajustes de seguridad sugeridos por el revisor de Supabase
-- Postgres estándar (portable).
-- =====================================================================

-- 1) Fijar search_path en todas las funciones propias (evita que alguien
--    "reemplace" una tabla creando otra con el mismo nombre en otro esquema).
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.proname in (
        'normalizar_texto','normalizar_calificacion','tg_set_actualizado_en',
        'usuario_actual','exigir_admin','tg_validar_regla','fijar_contexto_cambio',
        'tg_completar_inscripcion','tg_crear_periodo','tg_actualizar_periodo',
        'concepto_nota','nota_aprueba','tg_validar_intento','tg_validar_eleccion')
  loop
    execute format('alter function %s set search_path = public', f.firma);
  end loop;
end;
$$;

-- 2) Las funciones de trigger no se llaman desde el sitio: se quita el permiso.
revoke execute on function public.tg_auditar()                    from authenticated;
revoke execute on function public.tg_registrar_historial_estado() from authenticated;
revoke execute on function public.tg_set_actualizado_en()         from authenticated;
revoke execute on function public.tg_validar_regla()              from authenticated;
revoke execute on function public.tg_completar_inscripcion()      from authenticated;
revoke execute on function public.tg_crear_periodo()              from authenticated;
revoke execute on function public.tg_actualizar_periodo()         from authenticated;
revoke execute on function public.tg_validar_intento()            from authenticated;
revoke execute on function public.tg_validar_eleccion()           from authenticated;

-- Nota: es_admin() SÍ queda disponible para usuarios con sesión: la usan
-- las políticas RLS y el sitio, y solo responde verdadero/falso.
