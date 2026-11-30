-- =====================================================================
-- SUNU MATCH — 0013_propose_score_confirm
-- Correctif : quand les deux capitaines confirment le MÊME score sur un
-- match amical, la validation doit aussi ALIGNER le score sur le score
-- confirmé. Auparavant, si une saisie 'manual' (4-2) précédait les
-- confirmations (2-0), le match passait 'validated' avec 4-2 affiché —
-- incohérent avec le score réellement confirmé.
-- =====================================================================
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

  -- Match amical : le capitaine adverse a confirmé le MÊME score → validé,
  -- et le score confirmé devient le score du match.
  if v_match.competition_id is null and exists (
    select 1 from public.match_score_confirmations c
    where c.match_id = p_match and c.side <> v_side
      and c.score_a = p_score_a and c.score_b = p_score_b
  ) then
    update public.matches
       set score_a = p_score_a, score_b = p_score_b, score_source = 'validated'
     where id = p_match;
    update public.match_teams set score = p_score_a where match_id = p_match and side = 'A';
    update public.match_teams set score = p_score_b where match_id = p_match and side = 'B';
    return 'validated';
  end if;

  return 'assisted';
end $$;
revoke all on function public.propose_score(uuid, int, int) from public;
grant execute on function public.propose_score(uuid, int, int) to authenticated;
