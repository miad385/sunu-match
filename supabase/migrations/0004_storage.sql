-- =====================================================================
-- SUNU MATCH — 0004_storage
-- Buckets et politiques d'accès aux médias.
-- Convention de chemin : {match_id}/{recording_id}/{fichier}
-- Le premier dossier est TOUJOURS l'identifiant du match : c'est ce qui
-- permet d'appliquer les mêmes droits que sur le match lui-même.
-- =====================================================================

-- Cast sûr : un chemin mal formé ne doit pas lever d'exception dans une politique.
create or replace function public.safe_uuid(p_text text)
returns uuid language plpgsql immutable as $$
begin
  return p_text::uuid;
exception when others then
  return null;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('segments', 'segments', false, 524288000, array['video/mp4','video/webm','video/quicktime']),
  ('proxies',  'proxies',  false, 5368709120, array['video/mp4','application/vnd.apple.mpegurl','video/mp2t']),
  ('masters',  'masters',  false, 5368709120, array['video/mp4','video/quicktime','video/x-matroska']),
  ('clips',    'clips',    true,  524288000, array['video/mp4','image/jpeg','image/png','image/webp']),
  ('thumbs',   'thumbs',   true,  10485760,  array['image/jpeg','image/png','image/webp']),
  ('avatars',  'avatars',  true,  5242880,   array['image/jpeg','image/png','image/webp']),
  ('exports',  'exports',  false, 1073741824, array['text/csv','application/json','application/zip','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
  ('datasets', 'datasets', false, 5368709120, null)
on conflict (id) do nothing;

-- ---------- segments : dépôt par le filmeur, lecture par le worker ----------
create policy "segments insert par le propriétaire du match" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'segments'
    and public.can_write_match(public.safe_uuid((storage.foldername(name))[1]))
  );
create policy "segments lecture par le propriétaire du match" on storage.objects
  for select to authenticated using (
    bucket_id = 'segments'
    and public.can_write_match(public.safe_uuid((storage.foldername(name))[1]))
  );

-- ---------- proxies et masters : worker uniquement (service_role) ----------
create policy "proxies lecture si le match est lisible" on storage.objects
  for select to authenticated using (
    bucket_id = 'proxies'
    and public.can_read_match(public.safe_uuid((storage.foldername(name))[1]))
  );

-- ---------- clips, vignettes, avatars : publics en lecture ----------
create policy "clips lecture publique" on storage.objects
  for select to anon, authenticated using (bucket_id in ('clips','thumbs','avatars'));
create policy "avatars dépôt par soi" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "avatars mise à jour par soi" on storage.objects
  for update to authenticated using (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------- exports : propriétaire du match ----------
create policy "exports lecture par le propriétaire" on storage.objects
  for select to authenticated using (
    bucket_id = 'exports'
    and public.can_write_match(public.safe_uuid((storage.foldername(name))[1]))
  );
