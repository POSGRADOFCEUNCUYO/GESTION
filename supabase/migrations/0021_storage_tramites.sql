-- =====================================================================
-- 0021 · [SUPABASE: Storage] Espacio PRIVADO para los archivos de los
-- trámites de Trabajo Final (nota firmada, certificado, formulario,
-- avales, CV del jurado). Solo administradores pueden subir, ver o borrar.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tramites', 'tramites', false, 31457280,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'])
on conflict (id) do nothing;

create policy "tramites_admin_lee" on storage.objects
  for select to authenticated using (bucket_id = 'tramites' and public.es_admin());
create policy "tramites_admin_sube" on storage.objects
  for insert to authenticated with check (bucket_id = 'tramites' and public.es_admin());
create policy "tramites_admin_modifica" on storage.objects
  for update to authenticated using (bucket_id = 'tramites' and public.es_admin())
  with check (bucket_id = 'tramites' and public.es_admin());
create policy "tramites_admin_borra" on storage.objects
  for delete to authenticated using (bucket_id = 'tramites' and public.es_admin());
