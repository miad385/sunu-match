-- =====================================================================
-- SUNU MATCH — 0028_clubs_venues_scout
-- Sous-lot 3B : clubs & stades domicile/extérieur, contextes de création
-- de match et annuaire recruteurs B2B strictement opt-in (adultes uniquement).
-- =====================================================================

alter table public.organizations
  add column if not exists home_venue_id uuid references public.venues(id) on delete set null,
  add column if not exists home_pitch_id uuid references public.venue_pitches(id) on delete set null,
  add column if not exists primary_color text not null default '#16a34a' check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists secondary_color text not null default '#ffffff' check (secondary_color ~ '^#[0-9a-fA-F]{6}$');

-- Mise à jour sécurisée des paramètres club (ville, stade domicile, couleurs maillot)
create or replace function public.update_org_club_settings(
  p_org_id uuid,
  p_city text default null,
  p_home_venue_id uuid default null,
  p_home_pitch_id uuid default null,
  p_primary_color text default null,
  p_secondary_color text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_primary text := coalesce(nullif(trim(p_primary_color), ''), '#16a34a');
  v_secondary text := coalesce(nullif(trim(p_secondary_color), ''), '#ffffff');
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  if not public.has_role('org', p_org_id, array['owner','admin','manager']::text[]) then
    raise exception 'Droits club insuffisants' using errcode = 'insufficient_privilege';
  end if;

  if v_primary !~ '^#[0-9a-fA-F]{6}$' or v_secondary !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'Couleur hexadécimale invalide (#RRGGBB)' using errcode = 'invalid_parameter_value';
  end if;

  update public.organizations
     set city = nullif(trim(coalesce(p_city, '')), ''),
         home_venue_id = p_home_venue_id,
         home_pitch_id = p_home_pitch_id,
         primary_color = v_primary,
         secondary_color = v_secondary
   where id = p_org_id
     and deleted_at is null;

  if not found then
    raise exception 'Organisation introuvable' using errcode = 'no_data_found';
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (
    auth.uid(),
    'org.club_settings',
    'organization',
    p_org_id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'city', nullif(trim(coalesce(p_city, '')), ''),
      'home_venue_id', p_home_venue_id,
      'home_pitch_id', p_home_pitch_id
    ))
  );

  return true;
end $$;

revoke all on function public.update_org_club_settings(uuid, text, uuid, uuid, text, text) from public, anon;
grant execute on function public.update_org_club_settings(uuid, text, uuid, uuid, text, text) to authenticated;

-- Annuaire Recruteurs B2B : uniquement les joueurs adultes ayant activé recruiter_opt_in = true.
-- Aucun mineur ni contact privé (email/téléphone) n'est exposé.
create or replace function public.scout_players(
  p_position text default null,
  p_foot text default null,
  p_city text default null,
  p_search text default null
) returns table (
  profile_id uuid,
  display_name text,
  city text,
  "position" text,
  preferred_foot text,
  preferred_shirt_number int,
  bio text,
  matches_played bigint,
  total_minutes numeric,
  total_goals bigint,
  total_assists bigint,
  total_passes bigint,
  avg_confidence numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pos text := nullif(trim(coalesce(p_position, '')), '');
  v_foot text := nullif(trim(coalesce(p_foot, '')), '');
  v_city text := nullif(trim(coalesce(p_city, '')), '');
  v_q text := nullif(trim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  return query
  with player_agg as (
    select
      ml.profile_id,
      count(distinct pms.match_id)::bigint as matches_played,
      coalesce(sum(pms.minutes), 0)::numeric as total_minutes,
      coalesce(sum(pms.goals), 0)::bigint as total_goals,
      coalesce(sum(pms.assists), 0)::bigint as total_assists,
      coalesce(sum(pms.passes_ok), 0)::bigint as total_passes,
      coalesce(round(avg(pms.confidence), 2), 0)::numeric as avg_confidence
    from public.match_lineups ml
    join public.player_match_stats pms
      on pms.match_id = ml.match_id and pms.lineup_id = ml.id
    join public.matches m
      on m.id = ml.match_id and m.deleted_at is null
    where ml.profile_id is not null
    group by ml.profile_id
  )
  select
    p.id as profile_id,
    p.display_name,
    p.city,
    p.position,
    p.preferred_foot,
    p.preferred_shirt_number,
    left(coalesce(p.bio, ''), 220) as bio,
    coalesce(a.matches_played, 0)::bigint as matches_played,
    coalesce(a.total_minutes, 0)::numeric as total_minutes,
    coalesce(a.total_goals, 0)::bigint as total_goals,
    coalesce(a.total_assists, 0)::bigint as total_assists,
    coalesce(a.total_passes, 0)::bigint as total_passes,
    coalesce(a.avg_confidence, 0)::numeric as avg_confidence
  from public.profiles p
  left join player_agg a on a.profile_id = p.id
  where p.recruiter_opt_in = true
    and not public.is_minor(p.birth_year)
    and (v_pos is null or coalesce(p.position, '') ilike '%' || v_pos || '%')
    and (v_foot is null or p.preferred_foot = v_foot)
    and (v_city is null or coalesce(p.city, '') ilike '%' || v_city || '%')
    and (
      v_q is null
      or p.display_name ilike '%' || v_q || '%'
      or coalesce(p.bio, '') ilike '%' || v_q || '%'
      or coalesce(p.city, '') ilike '%' || v_q || '%'
      or coalesce(p.position, '') ilike '%' || v_q || '%'
    )
  order by coalesce(a.matches_played, 0) desc, coalesce(a.total_goals, 0) desc, p.display_name asc
  limit 60;
end $$;

revoke all on function public.scout_players(text, text, text, text) from public, anon;
grant execute on function public.scout_players(text, text, text, text) to authenticated;

-- Contexte clubs / équipes / compétitions pour pré-remplir Nouveau match
create or replace function public.my_club_match_presets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_orgs jsonb;
  v_teams jsonb;
  v_comps jsonb;
begin
  if v_uid is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'name', o.name,
    'kind', o.kind,
    'city', o.city,
    'home_venue_id', o.home_venue_id,
    'home_pitch_id', o.home_pitch_id,
    'primary_color', o.primary_color,
    'secondary_color', o.secondary_color
  ) order by o.name), '[]'::jsonb)
  into v_orgs
  from public.organizations o
  join public.org_members om on om.org_id = o.id
  where om.profile_id = v_uid
    and o.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'org_id', t.org_id,
    'colors', t.colors
  ) order by t.name), '[]'::jsonb)
  into v_teams
  from public.teams t
  where t.deleted_at is null
    and (
      t.created_by = v_uid
      or exists (select 1 from public.team_members tm where tm.team_id = t.id and tm.profile_id = v_uid)
      or (t.org_id is not null and public.is_org_member(t.org_id))
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'name', c.name,
    'org_id', c.org_id,
    'format', c.format
  ) order by c.name), '[]'::jsonb)
  into v_comps
  from public.competitions c
  where c.deleted_at is null
    and (
      (c.org_id is not null and public.is_org_member(c.org_id))
      or exists (select 1 from public.competition_staff cs where cs.competition_id = c.id and cs.profile_id = v_uid)
    );

  return jsonb_build_object(
    'orgs', v_orgs,
    'teams', v_teams,
    'competitions', v_comps
  );
end $$;

revoke all on function public.my_club_match_presets() from public, anon;
grant execute on function public.my_club_match_presets() to authenticated;
