-- 0036 : un arbitre seulement « proposé » (désignation non acceptée) n'a pas encore
-- les droits d'arbitre sur le match. Seul le cas 'match' de has_role change.
create or replace function public.has_role(p_scope_type text, p_scope_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $function$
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
        and s.role = any(p_roles) and s.status = 'accepted')
    else false
  end
$function$;
