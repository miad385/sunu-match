-- =====================================================================
-- SUNU MATCH — 0011_has_role_volatility
-- Correctif : has_role et my_role_level passent de STABLE à VOLATILE.
--
-- Une fonction STABLE travaille sur le snapshot du DÉBUT du statement :
-- elle ne voit pas une ligne insérée par un déclencheur dans le même
-- statement. Cas réel : création d'une compétition avec RETURNING — la
-- politique SELECT (competitions_select) appelle has_role, qui ne voyait
-- pas la ligne competition_staff créée par trg_competitions_creator_organizer
-- → violation RLS sur le RETURNING. VOLATILE lit l'état courant.
-- =====================================================================

create or replace function public.has_role(p_scope_type text, p_scope_id uuid, p_roles text[])
returns boolean language sql volatile security definer set search_path = '' as $$
  select case p_scope_type
    when 'platform' then exists (
      select 1 from public.platform_roles r
      where r.profile_id = auth.uid() and r.role = any(p_roles))
    when 'org' then exists (
      select 1 from public.org_members m
      where m.org_id = p_scope_id and m.profile_id = auth.uid()
        and m.role = any(p_roles))
    when 'competition' then
      exists (
        select 1 from public.competition_staff s
        where s.competition_id = p_scope_id and s.profile_id = auth.uid()
          and s.role = any(p_roles))
      or (p_roles && array['organizer','admin']::text[] and exists (
        select 1 from public.competitions c
        join public.org_members m on m.org_id = c.org_id
        where c.id = p_scope_id and m.profile_id = auth.uid()
          and m.role in ('owner','admin')))
    when 'team' then exists (
      select 1 from public.team_members tm
      where tm.team_id = p_scope_id and tm.profile_id = auth.uid()
        and tm.roles && p_roles)
    when 'match' then exists (
      select 1 from public.match_staff s
      where s.match_id = p_scope_id and s.profile_id = auth.uid()
        and s.role = any(p_roles))
    else false
  end
$$;

create or replace function public.my_role_level(p_scope_type text, p_scope_id uuid)
returns int language sql volatile security definer set search_path = '' as $$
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
    when 'match' then coalesce((
      select max(public.role_level('match', s.role))
      from public.match_staff s
      where s.match_id = p_scope_id and s.profile_id = auth.uid()), 0)
    else 0
  end
$$;
