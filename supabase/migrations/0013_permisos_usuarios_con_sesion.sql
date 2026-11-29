-- =====================================================================
-- 0013 · [SUPABASE / PostgREST] Permisos base para usuarios con sesión
--
-- Los proyectos nuevos de Supabase no otorgan permisos automáticamente.
-- Acá se dan los permisos "de tabla" al rol authenticated; QUIÉN ve QUÉ
-- lo siguen decidiendo las políticas RLS (solo el administrador).
-- El rol anónimo (anon) sigue sin ningún permiso.
-- =====================================================================

grant usage on schema public to authenticated;

-- Tablas de gestión: leer, crear, editar y borrar (filtrado por RLS).
grant select, insert, update, delete on
  public.normativas, public.escalas_calificacion, public.escala_tramos,
  public.programas, public.planes_estudio, public.micromaestrias,
  public.obligaciones_curriculares, public.reglas_reconocimiento, public.cohortes,
  public.estudiantes, public.documentacion, public.inscripciones,
  public.inscripcion_micromaestrias, public.periodos_inscripcion, public.cambios_plan,
  public.intentos_examen, public.regularidades, public.reconocimientos,
  public.elecciones_optativas, public.certificados_micro,
  public.trabajos_finales, public.tf_instancias
to authenticated;

-- Tablas de solo lectura (las escribe el sistema).
grant select on
  public.estados, public.tipos_documentacion, public.roles, public.perfiles,
  public.historial_estados, public.auditoria
to authenticated;

-- Vistas (respetan RLS gracias a security_invoker).
grant select on
  public.v_resultado_vigente, public.v_reconocimiento_vigente,
  public.v_estado_obligaciones, public.v_resumen_inscripcion,
  public.v_dashboard_programas, public.v_resumen_cohortes
to authenticated;

grant usage, select on all sequences in schema public to authenticated;
