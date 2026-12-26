-- =====================================================================
-- SUNU MATCH — 0031_competition_fixtures (Lot 5B · Compétitions Phase 3)
-- Génération du calendrier d'une compétition à partir des équipes inscrites :
--   - ligue / tournoi / navétanes / série amicale : championnat aller (ou
--     aller-retour) par la méthode du cercle, exempt automatique si impair ;
--   - coupe : premier tour à élimination directe, tirage au sort, exempt si impair.
-- Chaque match créé porte competition_id, sa journée (competition_round) et
-- les deux match_teams avec team_id : le classement (vue standings) suit seul.
-- Droits : organisateur / admin de la compétition, ou super admin.
-- =====================================================================

alter table public.matches add column if not exists competition_round int;
create index if not exists matches_competition_round_idx
  on public.matches (competition_id, competition_round) where competition_id is not null;

-- ---------- Qui pilote une compétition ----------
create or replace function public.can_manage_competition(p_comp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    public.has_role('competition', p_comp, array['organizer','admin']::text[])
    or public.is_super_admin()
  )
$$;
revoke all on function public.can_manage_competition(uuid) from public, anon;
grant execute on function public.can_manage_competition(uuid) to authenticated;

-- ---------- Création d'un match de calendrier (interne) ----------
create or replace function public.competition_insert_fixture(
  p_comp public.competitions,
  p_home uuid,
  p_away uuid,
  p_round int,
  p_kickoff timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_match uuid;
  v_format public.match_format_t;
begin
  v_format := case
    when p_comp.format in ('11v11','9v9','8v8','7v7','6v6','5v5','4v4','3v3','2v2','1v1')
      then p_comp.format::public.match_format_t
    else '11v11'::public.match_format_t
  end;
  insert into public.matches (competition_id, owner_id, owner_org_id, sport, format, status,
                              kickoff_at, competition_round, visibility)
  values (p_comp.id, auth.uid(), p_comp.org_id, p_comp.sport, v_format, 'draft',
          p_kickoff, p_round, p_comp.visibility)
  returning id into v_match;

  insert into public.match_teams (match_id, side, team_id, label, color)
  select v_match, 'A', t.id, t.name, t.colors->>'primary' from public.teams t where t.id = p_home;
  insert into public.match_teams (match_id, side, team_id, label, color)
  select v_match, 'B', t.id, t.name, t.colors->>'primary' from public.teams t where t.id = p_away;
  return v_match;
end $$;
revoke all on function public.competition_insert_fixture(public.competitions, uuid, uuid, int, timestamptz)
  from public, anon, authenticated;

-- ---------- Génération du calendrier ----------
create or replace function public.competition_generate_fixtures(
  p_comp uuid,
  p_double_round boolean default false,
  p_first_kickoff timestamptz default null,
  p_days_between int default 7
) returns int language plpgsql security definer set search_path = '' as $$
declare
  c public.competitions;
  v_teams uuid[];
  v_arr uuid[];
  n int;
  m int;
  r int;
  i int;
  leg int;
  legs int;
  a uuid;
  b uuid;
  v_round int := 0;
  v_created int := 0;
  v_step interval := make_interval(days => greatest(coalesce(p_days_between, 7), 0));
begin
  if not public.can_manage_competition(p_comp) then
    raise exception 'Réservé à l’organisateur de la compétition' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.competitions where id = p_comp and deleted_at is null for update;
  if not found then
    raise exception 'Compétition introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.matches where competition_id = p_comp and deleted_at is null) then
    raise exception 'Le calendrier existe déjà pour cette compétition' using errcode = 'unique_violation';
  end if;

  select array_agg(ct.team_id order by ct.created_at, ct.team_id) into v_teams
    from public.competition_teams ct
   where ct.competition_id = p_comp and ct.status in ('registered', 'confirmed');
  n := coalesce(array_length(v_teams, 1), 0);
  if n < 2 then
    raise exception 'Il faut au moins 2 équipes inscrites' using errcode = 'invalid_parameter_value';
  end if;
  if n > 64 then
    raise exception 'Au plus 64 équipes par génération' using errcode = 'invalid_parameter_value';
  end if;

  if c.kind = 'cup' then
    -- Premier tour à élimination directe, tirage au sort ; l'équipe sans adversaire est exemptée.
    select array_agg(x order by random()) into v_arr from unnest(v_teams) as x;
    i := 1;
    while i < n loop
      perform public.competition_insert_fixture(c, v_arr[i], v_arr[i + 1], 1, p_first_kickoff);
      v_created := v_created + 1;
      i := i + 2;
    end loop;
  else
    -- Méthode du cercle : la première équipe reste fixe, les autres tournent.
    v_arr := v_teams;
    if n % 2 = 1 then
      v_arr := v_arr || array[null::uuid];  -- exempt
    end if;
    m := array_length(v_arr, 1);
    legs := case when p_double_round then 2 else 1 end;
    for leg in 1..legs loop
      v_arr := case when n % 2 = 1 then v_teams || array[null::uuid] else v_teams end;
      for r in 0..(m - 2) loop
        v_round := v_round + 1;
        for i in 0..(m / 2 - 1) loop
          a := v_arr[1 + i];
          b := v_arr[m - i];
          continue when a is null or b is null;
          -- Alternance domicile / extérieur, inversée au match retour.
          if ((r + i) % 2 = 1) <> (leg = 2) then
            perform public.competition_insert_fixture(c, b, a, v_round,
              case when p_first_kickoff is null then null else p_first_kickoff + v_step * (v_round - 1) end);
          else
            perform public.competition_insert_fixture(c, a, b, v_round,
              case when p_first_kickoff is null then null else p_first_kickoff + v_step * (v_round - 1) end);
          end if;
          v_created := v_created + 1;
        end loop;
        v_arr := array[v_arr[1]] || v_arr[m:m] || v_arr[2:m - 1];
      end loop;
    end loop;
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'competition.generate_fixtures', 'competitions', p_comp::text,
          jsonb_build_object('teams', n, 'matches', v_created, 'double_round', p_double_round));
  return v_created;
end $$;
revoke all on function public.competition_generate_fixtures(uuid, boolean, timestamptz, int) from public, anon;
grant execute on function public.competition_generate_fixtures(uuid, boolean, timestamptz, int) to authenticated;

-- ---------- Remise à zéro d'un calendrier encore vierge ----------
-- Supprime logiquement les matchs générés tant qu'aucun n'a de vidéo ni de score validé.
create or replace function public.competition_reset_fixtures(p_comp uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  if not public.can_manage_competition(p_comp) then
    raise exception 'Réservé à l’organisateur de la compétition' using errcode = 'insufficient_privilege';
  end if;
  if exists (
    select 1 from public.matches m
     where m.competition_id = p_comp and m.deleted_at is null
       and (m.status <> 'draft'
            or exists (select 1 from public.recordings r where r.match_id = m.id))
  ) then
    raise exception 'Des matchs ont déjà commencé : le calendrier ne peut plus être régénéré'
      using errcode = 'object_in_use';
  end if;
  update public.matches set deleted_at = now()
   where competition_id = p_comp and deleted_at is null;
  get diagnostics v_count = row_count;
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'competition.reset_fixtures', 'competitions', p_comp::text,
          jsonb_build_object('matches', v_count));
  return v_count;
end $$;
revoke all on function public.competition_reset_fixtures(uuid) from public, anon;
grant execute on function public.competition_reset_fixtures(uuid) to authenticated;
