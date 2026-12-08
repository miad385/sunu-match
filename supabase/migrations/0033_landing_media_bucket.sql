-- =============================================================================
-- SUNU MATCH — 0033_landing_media_bucket
-- Vidéos de démonstration de la vitrine publique (accueil). Les .mp4 sont exclus
-- de Git : servis depuis ce bucket public, ils ne dépendent plus du poste qui
-- fait le déploiement. Lecture publique (bucket public) ; écriture réservée au
-- service (tableau de bord Supabase), aucune politique d'écriture côté client.
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing-media', 'landing-media', true, 52428800, array['video/mp4', 'video/webm', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
