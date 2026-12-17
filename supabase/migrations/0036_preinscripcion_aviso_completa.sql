-- =====================================================================
-- 0036 · Readmisión completa: aviso por correo a la carrera y al estudiante
-- Cuando una solicitud de readmisión queda completa, el Google Apps Script
-- avisa (una sola vez) a la carrera y al estudiante.
-- =====================================================================

alter table public.preinscripciones add column completa_notificada_en timestamptz;

-- Datos para los dos correos (Google Apps Script, con la clave secreta). Una sola vez.
create function public.preinsc_completa_para_correo(p_token text, p_secreto text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if p_secreto is null or p_secreto <> (select valor from public.preinsc_config where clave = 'secreto_correo') then
    raise exception 'No autorizado.';
  end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.cohorte_cursada,
         p.texto_nota, p.completada_en, p.archivos, pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correos_entrevista
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and p.tipo = 'readmision' and p.completada_en is not null
     and cardinality(p.faltantes) = 0 and p.completa_notificada_en is null;
  if not found then return null; end if;
  update public.preinscripciones set completa_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', to_jsonb(v.correos_entrevista), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'cohorte_cursada', v.cohorte_cursada, 'texto_nota', v.texto_nota,
    'completada_en', to_char(v.completada_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'),
    'archivos', (select coalesce(jsonb_agg(k || ': ' || jsonb_array_length(x.v) || ' archivo(s)'), '[]'::jsonb) from jsonb_each(v.archivos) as x(k, v)));
end $$;

revoke all on function public.preinsc_completa_para_correo(text, text) from public;
grant execute on function public.preinsc_completa_para_correo(text, text) to anon;
