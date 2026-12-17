-- =====================================================================
-- 0041 · El botón ahora se llama "Continuar mi postulación o readmisión":
-- se actualiza el mensaje que lo nombra.
-- =====================================================================

create or replace function public.preinsc_crear(p_enlace text, p_datos jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare e public.preinscripcion_enlaces; v_id bigint; v_token text; v_codigo text; v_doc text; v_prog bigint;
        v_tipo text := case when p_datos ->> 'tipo' = 'readmision' then 'readmision' else 'postulacion' end;
begin
  select * into e from public.preinscripcion_enlaces where token = p_enlace;
  if not found then raise exception 'El enlace de inscripción no es válido.'; end if;
  if not e.activo or (e.vence is not null and e.vence < current_date) then
    raise exception 'La preinscripción está cerrada.';
  end if;
  v_prog := coalesce(e.programa_id, public.preinsc_programa_valido(p_datos));
  if v_prog is null then raise exception 'Elegí la carrera.'; end if;
  if (select count(*) from public.preinscripciones where enlace_id = e.id and creado_en > now() - interval '10 minutes') >= 30 then
    raise exception 'Hay demasiadas solicitudes en este momento. Probá de nuevo en unos minutos.';
  end if;
  v_doc := public.preinsc_doc_normal(p_datos ->> 'nro_documento');
  if v_doc <> '' and exists (select 1 from public.preinscripciones
                             where programa_id = v_prog and tipo = v_tipo and revision = 'pendiente'
                               and public.preinsc_doc_normal(nro_documento) = v_doc) then
    raise exception 'Ya hay una solicitud pendiente a esta carrera con ese número de documento. Tocá “Continuar mi postulación o readmisión” y entrá con tu documento y tu código de acceso.';
  end if;
  insert into public.preinscripciones (enlace_id, programa_id, cohorte_id, tipo)
  values (e.id, v_prog, e.cohorte_id, v_tipo) returning id, token, codigo_acceso into v_id, v_token, v_codigo;
  perform public.preinsc_asignar(v_id, p_datos);
  return jsonb_build_object('token', v_token, 'codigo_acceso', v_codigo);
end $function$;
