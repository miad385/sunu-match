-- 0038 : page publique d'une compétition (diffusion par lien, sans compte).
-- Uniquement les compétitions publiques ; aucune donnée personnelle (pas de joueurs, pas
-- d'arbitres) : nom, classement, résultats et prochains matchs des matchs publics.
create or replace function public.public_competition(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (
    select id, name, season, format, slug, starts_on, ends_on, org_id
      from public.competitions
     where (slug = p_slug or id::text = p_slug) and visibility::text = 'public' and deleted_at is null
     limit 1
  ), m as (
    select mt.id, mt.kickoff_at, mt.status, mt.score_a, mt.score_b, mt.competition_round,
           (select label from public.match_teams t where t.match_id = mt.id and t.side = 'A') as home,
           (select label from public.match_teams t where t.match_id = mt.id and t.side = 'B') as away
      from public.matches mt, c
     where mt.competition_id = c.id and mt.deleted_at is null and mt.visibility::text = 'public' and mt.status::text <> 'cancelled'
  )
  select case when not exists (select 1 from c) then null else jsonb_build_object(
    'name', (select name from c), 'season', (select season from c), 'format', (select format from c),
    'slug', (select slug from c),
    'organizer', (select o.name from public.organizations o, c where o.id = c.org_id),
    'standings', coalesce((select jsonb_agg(jsonb_build_object('team', s.team_label, 'played', s.played, 'won', s.won,
        'drawn', s.drawn, 'lost', s.lost, 'gf', s.goals_for, 'ga', s.goals_against, 'gd', s.goal_diff, 'points', s.points)
        order by s.points desc, s.goal_diff desc, s.goals_for desc, s.team_label)
      from public.standings s, c where s.competition_id = c.id), '[]'::jsonb),
    'results', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kickoff_at', kickoff_at, 'home', home, 'away', away,
        'score_a', score_a, 'score_b', score_b, 'round', competition_round) order by kickoff_at desc nulls last)
      from (select * from m where status::text <> 'draft' and kickoff_at <= now() order by kickoff_at desc limit 30) r), '[]'::jsonb),
    'upcoming', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kickoff_at', kickoff_at, 'home', home, 'away', away,
        'round', competition_round) order by kickoff_at)
      from (select * from m where kickoff_at > now() order by kickoff_at limit 20) u), '[]'::jsonb)
  ) end
$$;
revoke all on function public.public_competition(text) from public;
grant execute on function public.public_competition(text) to anon, authenticated;
