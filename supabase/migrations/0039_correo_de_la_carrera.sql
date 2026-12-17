-- =====================================================================
-- 0039 · Correo institucional de cada carrera
-- La consulta del valor de la cuota vigente (arancel de readmisión) va al
-- correo de la carrera (el mismo desde el que salen los correos), no a los
-- correos de entrevista del director/coordinador.
-- =====================================================================

alter table public.programas add column correo_carrera text;
update public.programas set correo_carrera = 'mrs@fce.uncu.edu.ar' where codigo = 'MRS';
update public.programas set correo_carrera = 'magnagro@fce.uncu.edu.ar' where codigo = 'MAGNAGRO';
update public.programas set correo_carrera = 'costosygestion@fce.uncu.edu.ar' where codigo = 'Esp. en Costos';

create or replace function public.preinsc_arancel_para_correo(p_token text, p_secreto text, p_carrera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not public.preinsc_secreto_ok(p_secreto) then raise exception 'No autorizado.'; end if;
  select p.id, p.apellido, p.nombre, p.tipo_documento, p.nro_documento, p.email, p.telefono, p.cohorte_cursada, p.tipo,
         p.consulta_arancel_en, pr.nombre as carrera, pr.codigo as carrera_codigo, pr.correo_carrera
    into v
    from public.preinscripciones p join public.programas pr on pr.id = p.programa_id
   where p.token = p_token and pr.codigo = p_carrera
     and p.consulta_arancel_en is not null and p.consulta_arancel_notificada_en is null;
  if not found or coalesce(btrim(v.correo_carrera), '') = '' then return null; end if;
  update public.preinscripciones set consulta_arancel_notificada_en = now() where id = v.id;
  return jsonb_build_object('destinatarios', jsonb_build_array(v.correo_carrera), 'carrera', v.carrera, 'carrera_codigo', v.carrera_codigo,
    'apellido', v.apellido, 'nombre', v.nombre, 'documento', concat_ws(' ', v.tipo_documento, v.nro_documento),
    'email', v.email, 'telefono', v.telefono, 'cohorte_cursada', v.cohorte_cursada, 'readmision', v.tipo = 'readmision',
    'consultada_en', to_char(v.consulta_arancel_en at time zone 'America/Argentina/Mendoza', 'DD/MM/YYYY HH24:MI'));
end $$;

revoke all on function public.preinsc_arancel_para_correo(text, text, text) from public, authenticated;
grant execute on function public.preinsc_arancel_para_correo(text, text, text) to anon;
