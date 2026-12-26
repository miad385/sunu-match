-- =============================================================================
-- SUNU MATCH — 0032_cup_next_rounds (Lot 5E)
-- Coupe à élimination directe : tours 2 et suivants.
--   - competition_cup_state(p_comp)        : état de la coupe (tour courant,
--     matchs à jouer, nuls à départager, équipes encore qualifiées, vainqueur) ;
--   - competition_cup_set_qualifier(...)   : l'organisateur désigne le qualifié
--     d'un match nul (tirs au but) ;
--   - competition_cup_next_round(...)      : crée le tour suivant par tirage au
--     sort, exempt si impair.
-- Un match compte quand il est terminé (statut ready / archived, comme la vue
-- standings). Une équipe retirée ou disqualifiée perd son match non joué par
-- forfait. L'exempt d'un tour n'est pas stocké : il se déduit (qualifiée et
-- absente des matchs de ce tour).
-- =============================================================================

alter table public.matches add column if not exists advance_team_id uuid references public.teams(id);
comment on column public.matches.advance_team_id is
  'Coupe : équipe qualifiée désignée par l''organisateur après un match nul (tirs au but).';

-- ---------- État de la coupe ----------
create or replace function public.competition_cup_state(p_comp uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.competitions;
  v_last int;
  v_alive uuid[];
  v_round int;
  v_participants uuid[];
  v_winners uuid[];
  v_pending int := 0;
  v_ties uuid[] := array[]::uuid[];
  r record;
  v_first timestamptz;
begin
  select * into c from public.competitions where id = p_comp and deleted_at is null;
  if not found or not public.can_read_competition(p_comp) then
    raise exception 'Compétition introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if c.kind <> 'cup' then
    raise exception 'Cette compétition n''est pas une coupe' using errcode = 'invalid_parameter_value';
  end if;
  select max(competition_round), min(created_at) into v_last, v_first
    from public.matches where competition_id = p_comp and deleted_at is null;
  if v_last is null then
    return jsonb_build_object('round', 0, 'pending', 0, 'ties', '[]'::jsonb, 'alive', '[]'::jsonb, 'champion', null);
  end if;

  -- Engagées au tirage du premier tour (les inscriptions tardives n'entrent pas en cours de route).
  select coalesce(array_agg(ct.team_id), array[]::uuid[]) into v_alive
    from public.competition_teams ct
   where ct.competition_id = p_comp and ct.status in ('registered', 'confirmed', 'withdrawn', 'disqualified')
     and ct.created_at <= v_first;

  for v_round in 1..v_last loop
    v_participants := array[]::uuid[];
    v_winners := array[]::uuid[];
    for r in
      select m.id, m.status, m.advance_team_id,
             a.team_id as ta, a.score as sa, b.team_id as tb, b.score as sb,
             coalesce(ca.status, 'registered') as sta, coalesce(cb.status, 'registered') as stb
        from public.matches m
        join public.match_teams a on a.match_id = m.id and a.side = 'A'
        join public.match_teams b on b.match_id = m.id and b.side = 'B'
        left join public.competition_teams ca on ca.competition_id = p_comp and ca.team_id = a.team_id
        left join public.competition_teams cb on cb.competition_id = p_comp and cb.team_id = b.team_id
       where m.competition_id = p_comp and m.deleted_at is null and m.competition_round = v_round
    loop
      v_participants := v_participants || array[r.ta, r.tb];
      if r.status not in ('ready', 'archived') then
        -- Forfait : l'adversaire d'une équipe retirée ou disqualifiée se qualifie.
        if r.sta in ('withdrawn', 'disqualified') and r.stb not in ('withdrawn', 'disqualified') then
          v_winners := v_winners || r.tb;
        elsif r.stb in ('withdrawn', 'disqualified') and r.sta not in ('withdrawn', 'disqualified') then
          v_winners := v_winners || r.ta;
        else
          v_pending := v_pending + 1;
        end if;
      elsif coalesce(r.sa, 0) > coalesce(r.sb, 0) then
        v_winners := v_winners || r.ta;
      elsif coalesce(r.sb, 0) > coalesce(r.sa, 0) then
        v_winners := v_winners || r.tb;
      elsif r.advance_team_id in (r.ta, r.tb) then
        v_winners := v_winners || r.advance_team_id;
      else
        v_ties := v_ties || r.id;
      end if;
    end loop;
    -- Qualifiées pour la suite : vainqueurs + exempts du tour (encore en lice, sans match).
    v_alive := v_winners || coalesce(array(
      select x from unnest(v_alive) as x where not (x = any(v_participants))
    ), array[]::uuid[]);
  end loop;

  -- Une équipe retirée ou disqualifiée ne passe pas au tour suivant, même exemptée.
  v_alive := coalesce(array(
    select x from unnest(v_alive) as x
     where not exists (select 1 from public.competition_teams ct
                        where ct.competition_id = p_comp and ct.team_id = x
                          and ct.status in ('withdrawn', 'disqualified'))
  ), array[]::uuid[]);

  return jsonb_build_object(
    'round', v_last,
    'pending', v_pending,
    'ties', to_jsonb(v_ties),
    'alive', case when v_pending = 0 and cardinality(v_ties) = 0 then to_jsonb(v_alive) else '[]'::jsonb end,
    'champion', case when v_pending = 0 and cardinality(v_ties) = 0 and cardinality(v_alive) = 1
                     then to_jsonb(v_alive[1]) else null end
  );
end $$;
revoke all on function public.competition_cup_state(uuid) from public, anon;
grant execute on function public.competition_cup_state(uuid) to authenticated;

-- ---------- Qualifié d'un match nul (tirs au but) ----------
create or replace function public.competition_cup_set_qualifier(p_match uuid, p_team uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match and deleted_at is null for update;
  if not found or m.competition_id is null then
    raise exception 'Match de coupe introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if not public.can_manage_competition(m.competition_id) then
    raise exception 'Réservé à l’organisateur de la compétition' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.match_teams where match_id = p_match and team_id = p_team) then
    raise exception 'Cette équipe ne joue pas ce match' using errcode = 'invalid_parameter_value';
  end if;
  update public.matches set advance_team_id = p_team where id = p_match;
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'competition.cup_qualifier', 'matches', p_match::text, jsonb_build_object('team', p_team));
end $$;
revoke all on function public.competition_cup_set_qualifier(uuid, uuid) from public, anon;
grant execute on function public.competition_cup_set_qualifier(uuid, uuid) to authenticated;

-- ---------- Tour suivant ----------
create or replace function public.competition_cup_next_round(p_comp uuid, p_kickoff timestamptz default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  c public.competitions;
  st jsonb;
  v_arr uuid[];
  n int;
  i int := 1;
  v_round int;
  v_created int := 0;
begin
  if not public.can_manage_competition(p_comp) then
    raise exception 'Réservé à l’organisateur de la compétition' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.competitions where id = p_comp and deleted_at is null for update;
  if not found then
    raise exception 'Compétition introuvable' using errcode = 'invalid_parameter_value';
  end if;
  st := public.competition_cup_state(p_comp);
  v_round := (st->>'round')::int;
  if v_round = 0 then
    raise exception 'Génère d’abord le premier tour' using errcode = 'invalid_parameter_value';
  end if;
  if (st->>'pending')::int > 0 then
    raise exception 'Tous les matchs du tour % ne sont pas terminés', v_round using errcode = 'object_in_use';
  end if;
  if jsonb_array_length(st->'ties') > 0 then
    raise exception 'Désigne d’abord le qualifié des matchs nuls (tirs au but)' using errcode = 'object_in_use';
  end if;
  if st->>'champion' is not null then
    raise exception 'La coupe est terminée' using errcode = 'invalid_parameter_value';
  end if;

  select array_agg(x::uuid order by random()) into v_arr from jsonb_array_elements_text(st->'alive') as x;
  n := coalesce(array_length(v_arr, 1), 0);
  if n < 2 then
    raise exception 'Pas assez d’équipes qualifiées' using errcode = 'invalid_parameter_value';
  end if;
  while i < n loop
    perform public.competition_insert_fixture(c, v_arr[i], v_arr[i + 1], v_round + 1, p_kickoff);
    v_created := v_created + 1;
    i := i + 2;
  end loop;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'competition.cup_next_round', 'competitions', p_comp::text,
          jsonb_build_object('round', v_round + 1, 'teams', n, 'matches', v_created));
  return v_created;
end $$;
revoke all on function public.competition_cup_next_round(uuid, timestamptz) from public, anon;
grant execute on function public.competition_cup_next_round(uuid, timestamptz) to authenticated;
