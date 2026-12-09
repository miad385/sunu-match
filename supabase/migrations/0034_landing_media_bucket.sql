-- =============================================================================
-- SUNU MATCH — 0034_landing_media_bucket
-- Vidéos de démonstration de la vitrine publique (accueil). Les .mp4 restent
-- hors de Git (images de personnes réelles, règle S2) : servis depuis ce bucket
-- public. Lecture publique ; écriture réservée au tableau de bord Supabase.
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing-media', 'landing-media', true, 52428800, array['video/mp4', 'video/webm', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
