-- =====================================================================
-- 0040 · El aviso de "readmisión completa" va al correo de la carrera
-- (mrs@, magnagro@, costosygestion@), no a los correos de entrevista.
-- =====================================================================

create or replace function public.preinsc_completa_para_correo(p_token text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.cohorte_cursada,
         p.texto_nota, p.completada_en, p.archivos, pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correo_carrera
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and pr.codigo = p_carrera and p.tipo = 'readmision' and p.completada_en is not null
     and cardinality(p.faltantes) = 0 and p.completa_notificada_en is null;
  if not found or coalesce(btrim(v.correo_carrera), '') = '' then return null; end if;
  update public.preinscripciones set completa_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', jsonb_build_array(v.correo_carrera), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'cohorte_cursada', v.cohorte_cursada, 'texto_nota', v.texto_nota,
    'completada_en', to_char(v.completada_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'),
    'archivos', (select coalesce(jsonb_agg(k || ': ' || jsonb_array_length(x.v) || ' archivo(s)'), '[]'::jsonb) from jsonb_each(v.archivos) as x(k, v)));
end $$;
