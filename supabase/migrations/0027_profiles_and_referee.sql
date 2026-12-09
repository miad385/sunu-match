-- =====================================================================
-- SUNU MATCH — 0027_profiles_and_referee
-- Sous-lot 3A : profils sportifs (Joueur + Arbitre, privacy by default)
-- et droits / RPC sécurisées pour l'arbitrage terrain.
-- =====================================================================

alter table public.profiles
  add column if not exists bio text,
  add column if not exists preferred_shirt_number int check (preferred_shirt_number is null or preferred_shirt_number between 1 and 99),
  add column if not exists recruiter_opt_in boolean not null default false,
  add column if not exists is_referee boolean not null default false,
  add column if not exists referee_level text check (referee_level is null or referee_level in ('amateur','district','regional','national','fifa')),
  add column if not exists city text;

-- Met à jour can_read_match pour que le staff assigné au match (arbitre, marqueur, filmeur)
-- puisse toujours ouvrir la fiche match même en visibilité privée ou par lien.
create or replace function public.can_read_match(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m
    where m.id = p_match
      and m.deleted_at is null
      and (
        m.visibility = 'public'
        or m.owner_id = auth.uid()
        or (m.owner_org_id is not null and public.is_org_member(m.owner_org_id))
        or exists (select 1 from public.match_lineups l
                   where l.match_id = m.id and l.profile_id = auth.uid())
        or exists (select 1 from public.match_staff ms
                   where ms.match_id = m.id and ms.profile_id = auth.uid())
        or exists (select 1 from public.match_teams mt
                   join public.team_members tm on tm.team_id = mt.team_id
                   where mt.match_id = m.id and tm.profile_id = auth.uid())
        or (m.competition_id is not null and public.has_role('competition', m.competition_id,
             array['organizer','admin','commissioner','referee','scorer','camera_operator','media']::text[]))
      )
  )
$$;

-- Permet au responsable d'un match d'émettre une invitation de staff match (dont arbitre)
-- via create_invitation('match', match_id, 'referee') en donnant un niveau hiérarchique 100.
create or replace function public.my_role_level(p_scope_type text, p_scope_id uuid)
returns int language sql stable security definer set search_path = '' as $$
  select case p_scope_type
    when 'org' then coalesce((
      select max(public.role_level('org', m.role))
      from public.org_members m
      where m.org_id = p_scope_id and m.profile_id = auth.uid()), 0)
    when 'competition' then greatest(
      coalesce((
        select max(public.role_level('competition', s.role))
        from public.competition_staff s
        where s.competition_id = p_scope_id and s.profile_id = auth.uid()), 0),
      coalesce((
        select max(public.role_level('org', m.role))
        from public.competitions c
        join public.org_members m on m.org_id = c.org_id
        where c.id = p_scope_id and m.profile_id = auth.uid()
          and m.role in ('owner','admin')), 0))
    when 'team' then coalesce((
      select max(public.role_level('team', r))
      from public.team_members tm, lateral unnest(tm.roles) as r
      where tm.team_id = p_scope_id and tm.profile_id = auth.uid()), 0)
    when 'match' then greatest(
      case when public.can_write_match(p_scope_id) then 100 else 0 end,
      coalesce((
        select max(public.role_level('match', s.role))
        from public.match_staff s
        where s.match_id = p_scope_id and s.profile_id = auth.uid()), 0))
    else 0
  end
$$;

-- Saisie d'un fait d'arbitrage (carton jaune/rouge, but, faute, penalty, temps)
create or replace function public.record_referee_event(
  p_match_id uuid,
  p_t_ms bigint,
  p_type public.event_t,
  p_side text default null,
  p_note text default null
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_comp_id  uuid;
  v_allowed  boolean;
  v_event_id bigint;
  v_note     text := nullif(trim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  select competition_id into v_comp_id
    from public.matches
   where id = p_match_id and deleted_at is null;
  if not found then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;

  v_allowed := public.can_write_match(p_match_id)
    or public.has_role('match', p_match_id, array['referee']::text[])
    or (v_comp_id is not null and public.has_role('competition', v_comp_id, array['referee','commissioner']::text[]));

  if not v_allowed then
    raise exception 'Droits d''arbitrage insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  if p_type not in ('goal','card_yellow','card_red','foul','penalty','kickoff','half_start','half_end','sub') then
    raise exception 'Type d''événement arbitrage non autorisé' using errcode = 'invalid_parameter_value';
  end if;

  if p_side is not null and p_side not in ('A','B') then
    raise exception 'Équipe invalide (A ou B)' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.events (match_id, t_ms, half, type, side, confidence, source, validated_by, meta)
  values (
    p_match_id,
    greatest(0, coalesce(p_t_ms, 0)),
    case when coalesce(p_t_ms, 0) >= 2700000 then 2 else 1 end,
    p_type,
    p_side,
    1.0,
    'validated',
    auth.uid(),
    jsonb_strip_nulls(jsonb_build_object('note', left(v_note, 140), 'role', 'referee'))
  )
  returning id into v_event_id;

  if p_type = 'goal' and p_side = 'A' then
    update public.matches set score_a = score_a + 1, score_set_by = auth.uid() where id = p_match_id;
    update public.match_teams set score = score + 1 where match_id = p_match_id and side = 'A';
  elsif p_type = 'goal' and p_side = 'B' then
    update public.matches set score_b = score_b + 1, score_set_by = auth.uid() where id = p_match_id;
    update public.match_teams set score = score + 1 where match_id = p_match_id and side = 'B';
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (
    auth.uid(),
    'referee.event',
    'match',
    p_match_id::text,
    jsonb_build_object('event_id', v_event_id, 'type', p_type::text, 'side', p_side)
  );

  return v_event_id;
end $$;

revoke all on function public.record_referee_event(uuid, bigint, public.event_t, text, text) from public, anon;
grant execute on function public.record_referee_event(uuid, bigint, public.event_t, text, text) to authenticated;

-- Validation officielle du score final par l'arbitre ou le responsable du match
create or replace function public.referee_validate_match(
  p_match_id uuid,
  p_score_a int,
  p_score_b int
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_comp_id uuid;
  v_allowed boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  select competition_id into v_comp_id
    from public.matches
   where id = p_match_id and deleted_at is null;
  if not found then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;

  v_allowed := public.can_write_match(p_match_id)
    or public.has_role('match', p_match_id, array['referee']::text[])
    or (v_comp_id is not null and public.has_role('competition', v_comp_id, array['referee','commissioner']::text[]));

  if not v_allowed then
    raise exception 'Validation réservée à l''arbitre ou au responsable' using errcode = 'insufficient_privilege';
  end if;

  if p_score_a < 0 or p_score_b < 0 then
    raise exception 'Score négatif impossible' using errcode = 'invalid_parameter_value';
  end if;

  update public.matches
     set score_a = p_score_a,
         score_b = p_score_b,
         score_source = 'validated',
         score_set_by = auth.uid()
   where id = p_match_id;

  update public.match_teams set score = p_score_a where match_id = p_match_id and side = 'A';
  update public.match_teams set score = p_score_b where match_id = p_match_id and side = 'B';

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (
    auth.uid(),
    'referee.validate_match',
    'match',
    p_match_id::text,
    jsonb_build_object('score_a', p_score_a, 'score_b', p_score_b)
  );

  return true;
end $$;

revoke all on function public.referee_validate_match(uuid, int, int) from public, anon;
grant execute on function public.referee_validate_match(uuid, int, int) to authenticated;
