-- =====================================================================
-- SUNU MATCH — 0014_trigger_functions_grants
-- Correctif conseiller sécurité (lint 0028/0029) : Supabase pose des
-- DEFAULT PRIVILEGES qui donnent EXECUTE directement à anon et
-- authenticated sur toute nouvelle fonction — nos « revoke from public »
-- ne retiraient donc rien. Les fonctions de DÉCLENCHEURS ne doivent
-- jamais être appelables via l'API : elles ne sont pas prévues pour
-- être invoquées hors de leur déclencheur.
--
-- Les fonctions utilitaires (has_role, can_read_match, …) restent
-- exécutables : elles sont appelées par les POLITIQUES (EXECUTE requis
-- pour le rôle qui interroge) et ne lisent que l'état de l'appelant.
-- =====================================================================

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_join_code() from public, anon, authenticated;
revoke execute on function public.check_minor_consent_before_public() from public, anon, authenticated;
revoke execute on function public.competitions_set_creator_organizer() from public, anon, authenticated;
revoke execute on function public.check_competition_team_eligibility() from public, anon, authenticated;
