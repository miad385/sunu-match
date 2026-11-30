-- =====================================================================
-- SUNU MATCH — 0010_scores_admin
-- Sprint 2 phase B : hiérarchie du score (décision B), suppressions
-- logiques (décision E), politiques du mode admin/support sur toutes
-- les tables, modération.
-- =====================================================================

-- ---------- Décision B : auteur de la saisie du score ----------
alter table public.matches
  add column score_set_by uuid references public.profiles(id) on delete set null;

-- Confirmations de score des capitaines (matchs amicaux : validé quand
-- un capitaine de CHAQUE côté a confirmé le même score).
create table public.match_score_confirmations (
  id         uuid primary key default gen_random_uuid(),
  match_id   uuid not null references public.matches(id) on delete cascade,
  side       char(1) not null check (side in ('A','B')),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  score_a    int not null check (score_a >= 0),
  score_b    int not null check (score_b >= 0),
  created_at timestamptz not null default now(),
  unique (match_id, side)
);
create index score_confirmations_profile_idx on public.match_score_confirmations (profile_id);

alter table public.match_score_confirmations enable row level security;
create policy score_confirmations_select on public.match_score_confirmations
  for select to anon, authenticated using (public.can_read_match(match_id));
-- Écriture uniquement via propose_score() ci-dessous.

-- ---------- Proposition de score ----------
-- Capitaine (équipe ou du match) : qualité 'assisted'. Marqueur de match
-- ou de compétition, ou droits d'écriture : qualité 'manual'.
-- Un score 'validated' n'est JAMAIS écrasé ; une proposition de capitaine
-- n'écrase jamais une saisie 'manual'.
create or replace function public.propose_score(p_match uuid, p_score_a int, p_score_b int)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_match public.matches;
  v_side  char(1);
begin
  select * into v_match from public.matches where id = p_match and deleted_at is null;
  if not found then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;
  if p_score_a < 0 or p_score_b < 0 then
    raise exception 'Score négatif impossible' using errcode = 'raise_exception';
  end if;
  if v_match.score_source = 'validated' then
    raise exception 'Score déjà validé : toute correction passe par le staff de validation'
      using errcode = 'raise_exception';
  end if;

  -- Saisie directe : staff de match ou de compétition, ou droits d'écriture.
  if public.can_write_match(p_match)
     or public.has_role('match', p_match, array['scorer','referee']::text[])
     or (v_match.competition_id is not null
         and public.has_role('competition', v_match.competition_id, array['scorer']::text[]))
  then
    update public.matches
       set score_a = p_score_a, score_b = p_score_b,
           score_source = 'manual', score_set_by = auth.uid()
     where id = p_match;
    update public.match_teams set score = p_score_a where match_id = p_match and side = 'A';
    update public.match_teams set score = p_score_b where match_id = p_match and side = 'B';
    return 'manual';
  end if;

  -- Sinon : capitaine d'équipe (roles[]) ou capitaine désigné du match ?
  select mt.side into v_side
    from public.match_teams mt
    join public.team_members tm
      on tm.team_id = mt.team_id and tm.profile_id = auth.uid()
   where mt.match_id = p_match and 'captain' = any(tm.roles)
   limit 1;
  if v_side is null then
    select mt.side into v_side
      from public.match_lineups l
      join public.match_teams mt on mt.id = l.match_team_id
     where l.match_id = p_match and l.profile_id = auth.uid() and l.is_captain
     limit 1;
  end if;
  if v_side is null then
    raise exception 'Score réservé au staff du match ou aux capitaines'
      using errcode = 'insufficient_privilege';
  end if;

  -- Une proposition de capitaine ne rétrograde pas une saisie 'manual'.
  if v_match.score_source in ('auto','assisted') then
    update public.matches
       set score_a = p_score_a, score_b = p_score_b,
           score_source = 'assisted', score_set_by = auth.uid()
     where id = p_match;
    update public.match_teams set score = p_score_a where match_id = p_match and side = 'A';
    update public.match_teams set score = p_score_b where match_id = p_match and side = 'B';
  end if;

  insert into public.match_score_confirmations (match_id, side, profile_id, score_a, score_b)
  values (p_match, v_side, auth.uid(), p_score_a, p_score_b)
  on conflict (match_id, side) do update
    set profile_id = excluded.profile_id,
        score_a = excluded.score_a,
        score_b = excluded.score_b,
        created_at = now();

  -- Match amical : le capitaine adverse a confirmé le MÊME score → validé.
  if v_match.competition_id is null and exists (
    select 1 from public.match_score_confirmations c
    where c.match_id = p_match and c.side <> v_side
      and c.score_a = p_score_a and c.score_b = p_score_b
  ) then
    update public.matches set score_source = 'validated' where id = p_match;
    return 'validated';
  end if;

  return 'assisted';
end $$;
revoke all on function public.propose_score(uuid, int, int) from public;
grant execute on function public.propose_score(uuid, int, int) to authenticated;

-- ---------- Validation du score ----------
-- On ne valide JAMAIS sa propre saisie (score_set_by ≠ validateur).
create or replace function public.validate_score(p_match uuid, p_score_a int, p_score_b int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_match public.matches;
begin
  select * into v_match from public.matches where id = p_match and deleted_at is null;
  if not found then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;

  if not (
    public.has_role('match', p_match, array['referee']::text[])
    or (v_match.competition_id is not null and public.has_role('competition', v_match.competition_id,
         array['referee','commissioner','organizer','admin']::text[]))
    or (v_match.owner_org_id is not null and public.is_org_admin(v_match.owner_org_id))
  ) then
    raise exception 'Droits de validation insuffisants' using errcode = 'insufficient_privilege';
  end if;
  if v_match.score_set_by = auth.uid() then
    raise exception 'On ne valide jamais sa propre saisie' using errcode = 'raise_exception';
  end if;

  update public.matches
     set score_a = p_score_a, score_b = p_score_b, score_source = 'validated'
   where id = p_match;
  update public.match_teams set score = p_score_a where match_id = p_match and side = 'A';
  update public.match_teams set score = p_score_b where match_id = p_match and side = 'B';
  return true;
end $$;
revoke all on function public.validate_score(uuid, int, int) from public;
grant execute on function public.validate_score(uuid, int, int) to authenticated;

-- ---------- Décision E : suppressions logiques ----------
-- Match de compétition : statut 'cancelled' (reste au calendrier, sort du
-- classement). Match hors compétition : deleted_at.
create or replace function public.soft_delete_match(p_match uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_comp uuid;
begin
  if not (public.can_write_match(p_match) or public.admin_mode_active()) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;
  select competition_id into v_comp from public.matches where id = p_match and deleted_at is null;
  if not found then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;

  if v_comp is not null then
    update public.matches set status = 'cancelled' where id = p_match;
    insert into public.audit_log (actor, action, entity, entity_id)
    values (auth.uid(), 'match.cancel', 'matches', p_match::text);
    return 'cancelled';
  else
    update public.matches set deleted_at = now() where id = p_match;
    insert into public.audit_log (actor, action, entity, entity_id)
    values (auth.uid(), 'match.soft_delete', 'matches', p_match::text);
    return 'deleted';
  end if;
end $$;
revoke all on function public.soft_delete_match(uuid) from public;
grant execute on function public.soft_delete_match(uuid) to authenticated;

create or replace function public.soft_delete_team(p_team uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not (
    public.admin_mode_active()
    or exists (select 1 from public.teams t
               where t.id = p_team and t.deleted_at is null
                 and (t.created_by = auth.uid()
                      or public.has_role('team', p_team, array['manager']::text[])
                      or (t.org_id is not null and public.is_org_admin(t.org_id))))
  ) then
    raise exception 'Droits insuffisants sur cette équipe' using errcode = 'insufficient_privilege';
  end if;
  update public.teams set deleted_at = now() where id = p_team;
  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'team.soft_delete', 'teams', p_team::text);
  return true;
end $$;
revoke all on function public.soft_delete_team(uuid) from public;
grant execute on function public.soft_delete_team(uuid) to authenticated;

create or replace function public.soft_delete_competition(p_comp uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not (public.admin_mode_active()
          or public.has_role('competition', p_comp, array['organizer']::text[])) then
    raise exception 'Seul l''organizer peut supprimer une compétition'
      using errcode = 'insufficient_privilege';
  end if;
  update public.competitions set deleted_at = now() where id = p_comp;
  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'competition.soft_delete', 'competitions', p_comp::text);
  return true;
end $$;
revoke all on function public.soft_delete_competition(uuid) from public;
grant execute on function public.soft_delete_competition(uuid) to authenticated;

create or replace function public.soft_delete_organization(p_org uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not (public.admin_mode_active()
          or public.has_role('org', p_org, array['owner']::text[])) then
    raise exception 'Seul l''owner peut supprimer une organisation'
      using errcode = 'insufficient_privilege';
  end if;
  update public.organizations set deleted_at = now() where id = p_org;
  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'organization.soft_delete', 'organizations', p_org::text);
  return true;
end $$;
revoke all on function public.soft_delete_organization(uuid) from public;
grant execute on function public.soft_delete_organization(uuid) to authenticated;

-- ---------- Saisie d'événements manuels : redéfinition sur has_role ----------
-- Autorisé : droits d'écriture du match, scorer/referee du match, ou
-- scorer/referee/commissioner de la compétition. Le score déjà validé
-- n'est jamais rétrogradé par une saisie manuelle.
create or replace function public.add_manual_event(
  p_match uuid,
  p_t_ms bigint,
  p_type event_t,
  p_side char default null,
  p_lineup uuid default null,
  p_half int default 1
) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (
    public.can_write_match(p_match)
    or public.has_role('match', p_match, array['scorer','referee']::text[])
    or exists (select 1 from public.matches m
               where m.id = p_match and m.competition_id is not null
                 and public.has_role('competition', m.competition_id,
                      array['scorer','referee','commissioner']::text[]))
  ) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  insert into public.events (match_id, t_ms, half, type, side, lineup_id, confidence, source, validated_by)
  values (p_match, p_t_ms, p_half, p_type, p_side, p_lineup, 1.0, 'manual', auth.uid())
  returning id into v_id;

  if p_type = 'goal' and p_side is not null then
    if p_side = 'A' then
      update public.matches
         set score_a = score_a + 1,
             score_source = case when score_source = 'validated' then 'validated' else 'manual' end,
             score_set_by = case when score_source = 'validated' then score_set_by else auth.uid() end
       where id = p_match;
    else
      update public.matches
         set score_b = score_b + 1,
             score_source = case when score_source = 'validated' then 'validated' else 'manual' end,
             score_set_by = case when score_source = 'validated' then score_set_by else auth.uid() end
       where id = p_match;
    end if;
    update public.match_teams set score = score + 1 where match_id = p_match and side = p_side;
  end if;

  return v_id;
end $$;
revoke all on function public.add_manual_event(uuid, bigint, event_t, char, uuid, int) from public;
grant execute on function public.add_manual_event(uuid, bigint, event_t, char, uuid, int) to authenticated;

create or replace function public.undo_last_manual_event(p_match uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_event public.events;
begin
  if not (
    public.can_write_match(p_match)
    or public.has_role('match', p_match, array['scorer','referee']::text[])
    or exists (select 1 from public.matches m
               where m.id = p_match and m.competition_id is not null
                 and public.has_role('competition', m.competition_id,
                      array['scorer','referee','commissioner']::text[]))
  ) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  select * into v_event from public.events
   where match_id = p_match and source = 'manual'
   order by id desc limit 1;
  if not found then return false; end if;

  if v_event.type = 'goal' and v_event.side is not null then
    if v_event.side = 'A' then
      update public.matches set score_a = greatest(0, score_a - 1) where id = p_match;
    else
      update public.matches set score_b = greatest(0, score_b - 1) where id = p_match;
    end if;
    update public.match_teams set score = greatest(0, score - 1)
     where match_id = p_match and side = v_event.side;
  end if;

  delete from public.events where id = v_event.id;
  return true;
end $$;
revoke all on function public.undo_last_manual_event(uuid) from public;
grant execute on function public.undo_last_manual_event(uuid) to authenticated;

-- ---------- Modération : dépublication d'un contenu signalé ----------
create or replace function public.moderate_unpublish_match(p_match uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('platform', auth.uid(), array['moderator','super_admin']::text[]) then
    raise exception 'Modération réservée' using errcode = 'insufficient_privilege';
  end if;
  update public.matches set visibility = 'private' where id = p_match and visibility = 'public';
  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'moderation.unpublish_match', 'matches', p_match::text);
  return true;
end $$;
revoke all on function public.moderate_unpublish_match(uuid) from public;
grant execute on function public.moderate_unpublish_match(uuid) to authenticated;

create or replace function public.moderate_unpublish_competition(p_comp uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('platform', auth.uid(), array['moderator','super_admin']::text[]) then
    raise exception 'Modération réservée' using errcode = 'insufficient_privilege';
  end if;
  update public.competitions set visibility = 'private' where id = p_comp and visibility = 'public';
  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'moderation.unpublish_competition', 'competitions', p_comp::text);
  return true;
end $$;
revoke all on function public.moderate_unpublish_competition(uuid) from public;
grant execute on function public.moderate_unpublish_competition(uuid) to authenticated;

-- =====================================================================
-- Politiques du mode admin et du mode support sur TOUTES les tables.
-- admin_mode_active() (jamais is_super_admin()) en écriture ET lecture ;
-- support_mode_active() en lecture seule. Hors session active, le super
-- admin est un tiers : ces politiques ne s'appliquent pas.
-- =====================================================================
-- audit_log : lecture seule pour admin et support, JAMAIS d'écriture
-- (le journal doit rester opposable, y compris au mode admin).
create policy audit_log_admin_select on public.audit_log
  for select to authenticated
  using (public.admin_mode_active() or public.support_mode_active());

-- macro manuelle : <table>_admin_all (for all) + <table>_support_select
create policy profiles_admin_all on public.profiles for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy profiles_support_select on public.profiles for select to authenticated using (public.support_mode_active());
create policy organizations_admin_all on public.organizations for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy organizations_support_select on public.organizations for select to authenticated using (public.support_mode_active());
create policy org_members_admin_all on public.org_members for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy org_members_support_select on public.org_members for select to authenticated using (public.support_mode_active());
create policy teams_admin_all on public.teams for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy teams_support_select on public.teams for select to authenticated using (public.support_mode_active());
create policy team_members_admin_all on public.team_members for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy team_members_support_select on public.team_members for select to authenticated using (public.support_mode_active());
create policy pitch_profiles_admin_all on public.pitch_profiles for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy pitch_profiles_support_select on public.pitch_profiles for select to authenticated using (public.support_mode_active());
create policy venues_admin_all on public.venues for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy venues_support_select on public.venues for select to authenticated using (public.support_mode_active());
create policy competitions_admin_all on public.competitions for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy competitions_support_select on public.competitions for select to authenticated using (public.support_mode_active());
create policy matches_admin_all on public.matches for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy matches_support_select on public.matches for select to authenticated using (public.support_mode_active());
create policy match_teams_admin_all on public.match_teams for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy match_teams_support_select on public.match_teams for select to authenticated using (public.support_mode_active());
create policy match_lineups_admin_all on public.match_lineups for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy match_lineups_support_select on public.match_lineups for select to authenticated using (public.support_mode_active());
create policy recordings_admin_all on public.recordings for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy recordings_support_select on public.recordings for select to authenticated using (public.support_mode_active());
create policy recording_segments_admin_all on public.recording_segments for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy recording_segments_support_select on public.recording_segments for select to authenticated using (public.support_mode_active());
create policy calibrations_admin_all on public.calibrations for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy calibrations_support_select on public.calibrations for select to authenticated using (public.support_mode_active());
create policy jobs_admin_all on public.jobs for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy jobs_support_select on public.jobs for select to authenticated using (public.support_mode_active());
create policy tracking_artifacts_admin_all on public.tracking_artifacts for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy tracking_artifacts_support_select on public.tracking_artifacts for select to authenticated using (public.support_mode_active());
create policy player_identities_admin_all on public.player_identities for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy player_identities_support_select on public.player_identities for select to authenticated using (public.support_mode_active());
create policy events_admin_all on public.events for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy events_support_select on public.events for select to authenticated using (public.support_mode_active());
create policy possession_segments_admin_all on public.possession_segments for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy possession_segments_support_select on public.possession_segments for select to authenticated using (public.support_mode_active());
create policy player_match_stats_admin_all on public.player_match_stats for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy player_match_stats_support_select on public.player_match_stats for select to authenticated using (public.support_mode_active());
create policy match_stats_admin_all on public.match_stats for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy match_stats_support_select on public.match_stats for select to authenticated using (public.support_mode_active());
create policy clips_admin_all on public.clips for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy clips_support_select on public.clips for select to authenticated using (public.support_mode_active());
create policy live_sessions_admin_all on public.live_sessions for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy live_sessions_support_select on public.live_sessions for select to authenticated using (public.support_mode_active());
create policy subscriptions_admin_all on public.subscriptions for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy subscriptions_support_select on public.subscriptions for select to authenticated using (public.support_mode_active());
create policy credits_ledger_admin_all on public.credits_ledger for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy credits_ledger_support_select on public.credits_ledger for select to authenticated using (public.support_mode_active());
create policy provider_keys_admin_all on public.provider_keys for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy provider_keys_support_select on public.provider_keys for select to authenticated using (public.support_mode_active());
create policy consents_admin_all on public.consents for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy consents_support_select on public.consents for select to authenticated using (public.support_mode_active());
create policy blur_requests_admin_all on public.blur_requests for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy blur_requests_support_select on public.blur_requests for select to authenticated using (public.support_mode_active());
create policy platform_roles_admin_all on public.platform_roles for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy platform_roles_support_select on public.platform_roles for select to authenticated using (public.support_mode_active());
create policy admin_sessions_admin_all on public.admin_sessions for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy admin_sessions_support_select on public.admin_sessions for select to authenticated using (public.support_mode_active());
create policy competition_staff_admin_all on public.competition_staff for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy competition_staff_support_select on public.competition_staff for select to authenticated using (public.support_mode_active());
create policy match_staff_admin_all on public.match_staff for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy match_staff_support_select on public.match_staff for select to authenticated using (public.support_mode_active());
create policy profile_guardians_admin_all on public.profile_guardians for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy profile_guardians_support_select on public.profile_guardians for select to authenticated using (public.support_mode_active());
create policy competition_phases_admin_all on public.competition_phases for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy competition_phases_support_select on public.competition_phases for select to authenticated using (public.support_mode_active());
create policy competition_groups_admin_all on public.competition_groups for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy competition_groups_support_select on public.competition_groups for select to authenticated using (public.support_mode_active());
create policy competition_teams_admin_all on public.competition_teams for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy competition_teams_support_select on public.competition_teams for select to authenticated using (public.support_mode_active());
create policy invitations_admin_all on public.invitations for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy invitations_support_select on public.invitations for select to authenticated using (public.support_mode_active());
create policy match_score_confirmations_admin_all on public.match_score_confirmations for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());
create policy match_score_confirmations_support_select on public.match_score_confirmations for select to authenticated using (public.support_mode_active());
