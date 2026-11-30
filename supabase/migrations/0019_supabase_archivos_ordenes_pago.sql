-- =====================================================================
-- 0019 · [SUPABASE: Storage] Espacio PRIVADO para las facturas de las
-- órdenes de pago. Solo administradores pueden subir, ver o borrar.
-- Si se migra a otro servidor, reemplazar por una carpeta privada del
-- servidor y ajustar js/orden_pago.js.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ordenes-pago', 'ordenes-pago', false, 20971520,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'])
on conflict (id) do nothing;

create policy "ordenes_pago_admin_lee" on storage.objects
  for select to authenticated using (bucket_id = 'ordenes-pago' and public.es_admin());
create policy "ordenes_pago_admin_sube" on storage.objects
  for insert to authenticated with check (bucket_id = 'ordenes-pago' and public.es_admin());
create policy "ordenes_pago_admin_modifica" on storage.objects
  for update to authenticated using (bucket_id = 'ordenes-pago' and public.es_admin())
  with check (bucket_id = 'ordenes-pago' and public.es_admin());
create policy "ordenes_pago_admin_borra" on storage.objects
  for delete to authenticated using (bucket_id = 'ordenes-pago' and public.es_admin());
