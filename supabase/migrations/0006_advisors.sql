-- =====================================================================
-- SUNU MATCH — 0006_advisors
-- Correctifs issus des conseillers Supabase (sécurité + performance),
-- appliqués par revue du schéma réel après le premier db push.
-- Aucune donnée touchée : fonctions ajustées, index ajoutés.
-- =====================================================================

-- ---------- Sécurité : search_path verrouillé sur les fonctions utilitaires ----------
-- Conseiller « function_search_path_mutable » : une fonction sans search_path
-- figé est injectable via un schéma placé devant dans le chemin de recherche.
-- Les fonctions d'accès (0002) et de la file (0003) étaient déjà verrouillées ;
-- il manquait les deux utilitaires de 0001 et 0004.
alter function public.is_minor(int) set search_path = '';
alter function public.safe_uuid(text) set search_path = '';

-- ---------- Performance : index sur toutes les clés étrangères non indexées ----------
-- Conseiller « unindexed_foreign_keys ». Tables vides à ce stade : coût nul,
-- et chaque jointure ou suppression parente balayerait la table sans eux.
create index if not exists matches_venue_idx          on public.matches (venue_id);
create index if not exists matches_pitch_idx          on public.matches (pitch_profile_id);
create index if not exists matches_owner_org_idx      on public.matches (owner_org_id);
create index if not exists match_teams_team_idx       on public.match_teams (team_id);
create index if not exists match_lineups_team_idx     on public.match_lineups (match_team_id);
create index if not exists jobs_recording_idx         on public.jobs (recording_id);
create index if not exists artifacts_match_idx        on public.tracking_artifacts (match_id);
create index if not exists artifacts_recording_idx    on public.tracking_artifacts (recording_id);
create index if not exists identities_lineup_idx      on public.player_identities (lineup_id);
create index if not exists events_lineup_idx          on public.events (lineup_id);
create index if not exists events_validated_idx       on public.events (validated_by);
create index if not exists possession_lineup_idx      on public.possession_segments (lineup_id);
create index if not exists player_stats_lineup_idx    on public.player_match_stats (lineup_id);
create index if not exists live_match_idx             on public.live_sessions (match_id);
create index if not exists subs_owner_idx             on public.subscriptions (owner_id);
create index if not exists subs_org_idx               on public.subscriptions (owner_org_id);
create index if not exists credits_org_idx            on public.credits_ledger (owner_org_id);
create index if not exists credits_match_idx          on public.credits_ledger (ref_match);
create index if not exists keys_owner_idx             on public.provider_keys (owner_id);
create index if not exists keys_org_idx               on public.provider_keys (owner_org_id);
create index if not exists blur_match_idx             on public.blur_requests (match_id);
create index if not exists blur_profile_idx           on public.blur_requests (profile_id);
create index if not exists blur_lineup_idx            on public.blur_requests (lineup_id);
create index if not exists org_members_profile_idx    on public.org_members (profile_id);
create index if not exists team_members_profile_idx   on public.team_members (profile_id);
create index if not exists teams_org_idx              on public.teams (org_id);
create index if not exists teams_creator_idx          on public.teams (created_by);
create index if not exists orgs_owner_idx             on public.organizations (owner_id);
create index if not exists competitions_org_idx       on public.competitions (org_id);
create index if not exists venues_pitch_idx           on public.venues (default_pitch_profile);
create index if not exists venues_creator_idx         on public.venues (created_by);
create index if not exists pitch_creator_idx          on public.pitch_profiles (created_by);
