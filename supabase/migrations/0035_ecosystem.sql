-- =============================================================================
-- SUNU MATCH — 0035_ecosystem (lot 6D)
-- Écosystème : demandes d'adhésion, invitations dans l'app, annuaire, vivier
-- d'arbitres, désignations acceptées ou refusées, suivi d'équipes, notifications
-- avec lien. Tout passe par des RPC security definer ; les tables n'ont que des
-- politiques de lecture.
-- =============================================================================

-- ---------- Code d'équipe (rejoindre en 6 caractères) ----------
alter table public.teams add column if not exists join_code text;
update public.teams
   set join_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
 where join_code is null;
alter table public.teams alter column join_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
alter table public.teams alter column join_code set not null;
create unique index if not exists teams_join_code_key on public.teams (join_code);

-- ---------- Notifications : lien vers l'écran concerné ----------
alter table public.notifications add column if not exists link text;

create or replace function public.notify(p_profile uuid, p_kind text, p_title text, p_body text default null, p_link text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, title, body, link)
  select p_profile, coalesce(p_kind, 'info'), p_title, p_body, p_link
   where p_profile is not null
$$;
revoke all on function public.notify(uuid, text, text, text, text) from public, anon, authenticated;

-- ---------- Qui gère une portée ----------
-- team : responsable ou capitaine, ou propriétaire / admin du club ; org : propriétaire / admin ;
-- competition : organisateur ou admin. Le super admin gère tout.
create or replace function public.can_manage_scope(p_kind text, p_target uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then return false; end if;
  if public.is_super_admin() then return true; end if;
  if p_kind = 'team' then
    return public.has_role('team', p_target, array['manager','captain']::text[])
        or exists (select 1 from public.teams t
                    where t.id = p_target and t.org_id is not null
                      and public.has_role('org', t.org_id, array['owner','admin']::text[]));
  elsif p_kind = 'org' then
    return public.has_role('org', p_target, array['owner','admin']::text[]);
  elsif p_kind in ('competition_team', 'competition_referee') then
    return public.can_manage_competition(p_target);
  end if;
  return false;
end $$;
revoke all on function public.can_manage_scope(text, uuid) from public, anon;
grant execute on function public.can_manage_scope(text, uuid) to authenticated;

create or replace function public.scope_name(p_kind text, p_target uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_kind = 'team' then (select name from public.teams where id = p_target)
    when p_kind = 'org' then (select name from public.organizations where id = p_target)
    else (select name from public.competitions where id = p_target)
  end
$$;
revoke all on function public.scope_name(text, uuid) from public, anon, authenticated;

-- ---------- Demandes d'adhésion ----------
create table if not exists public.join_requests (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('team', 'org', 'competition_team', 'competition_referee')),
  target_id   uuid not null,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  team_id     uuid references public.teams(id) on delete cascade,   -- équipe inscrite (competition_team)
  message     text check (message is null or length(message) <= 500),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  reason      text check (reason is null or length(reason) <= 300),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists join_requests_pending_key
  on public.join_requests (kind, target_id, profile_id, coalesce(team_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'pending';
create index if not exists join_requests_target_idx on public.join_requests (kind, target_id, status);
alter table public.join_requests enable row level security;
create policy join_requests_select on public.join_requests for select to authenticated
  using (profile_id = auth.uid() or public.can_manage_scope(kind, target_id));

-- ---------- Invitations dans l'app (boîte de réception) ----------
create table if not exists public.inbox_invitations (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('team', 'org', 'competition_referee')),
  target_id      uuid not null,
  role           text not null default 'member',
  invitee_id     uuid references public.profiles(id) on delete cascade,
  invitee_email  text,
  invitee_phone  text,
  message        text check (message is null or length(message) <= 500),
  invited_by     uuid references public.profiles(id) on delete set null,
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked')),
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  check (invitee_id is not null or invitee_email is not null or invitee_phone is not null)
);
create index if not exists inbox_invitations_invitee_idx on public.inbox_invitations (invitee_id, status);
create index if not exists inbox_invitations_target_idx on public.inbox_invitations (kind, target_id, status);
alter table public.inbox_invitations enable row level security;
create policy inbox_invitations_select on public.inbox_invitations for select to authenticated
  using (invitee_id = auth.uid() or invited_by = auth.uid() or public.can_manage_scope(kind, target_id));

-- ---------- Suivi d'équipes (parents, supporters) ----------
create table if not exists public.team_follows (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  team_id    uuid not null references public.teams(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, team_id)
);
alter table public.team_follows enable row level security;
create policy team_follows_own on public.team_follows for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- ---------- Désignations d'arbitres : proposée, acceptée, refusée ----------
alter table public.match_staff
  add column if not exists status text not null default 'accepted'
    check (status in ('proposed', 'accepted', 'declined')),
  add column if not exists responded_at timestamptz;

-- =============================================================================
-- RPC
-- =============================================================================

-- Ajoute la personne à la portée (appelé après une acceptation).
create or replace function public.grant_scope_membership(p_kind text, p_target uuid, p_profile uuid, p_team uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'team' then
    insert into public.team_members (team_id, profile_id, roles, status)
    values (p_target, p_profile,
            case when p_role in ('manager', 'captain', 'coach', 'staff') then array[p_role] else '{}'::text[] end,
            'active')
    on conflict (team_id, profile_id) do update set status = 'active';
  elsif p_kind = 'org' then
    insert into public.org_members (org_id, profile_id, role)
    values (p_target, p_profile, case when p_role in ('admin', 'coach', 'analyst') then p_role else 'member' end)
    on conflict (org_id, profile_id) do nothing;
  elsif p_kind = 'competition_team' then
    insert into public.competition_teams (competition_id, team_id) values (p_target, p_team)
    on conflict (competition_id, team_id) do nothing;
  elsif p_kind = 'competition_referee' then
    insert into public.competition_staff (competition_id, profile_id, role) values (p_target, p_profile, 'referee')
    on conflict (competition_id, profile_id, role) do nothing;
  end if;
end $$;
revoke all on function public.grant_scope_membership(text, uuid, uuid, uuid, text) from public, anon, authenticated;

-- Demander à rejoindre une équipe, un club, une compétition (équipe) ou un vivier d'arbitres.
create or replace function public.request_join(p_kind text, p_target uuid, p_message text default null, p_team uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_name text;
begin
  if v_uid is null then
    raise exception 'Connexion requise' using errcode = 'insufficient_privilege';
  end if;
  if p_kind not in ('team', 'org', 'competition_team', 'competition_referee') then
    raise exception 'Type de demande inconnu' using errcode = 'invalid_parameter_value';
  end if;
  v_name := public.scope_name(p_kind, p_target);
  if v_name is null then
    raise exception 'Introuvable' using errcode = 'no_data_found';
  end if;
  if p_kind = 'team' and exists (select 1 from public.team_members m where m.team_id = p_target and m.profile_id = v_uid and m.status = 'active') then
    raise exception 'Tu fais déjà partie de cette équipe' using errcode = 'unique_violation';
  end if;
  if p_kind = 'competition_team' then
    if p_team is null or not public.can_manage_scope('team', p_team) then
      raise exception 'Seul le responsable de l''équipe peut l''inscrire' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if p_kind = 'competition_referee' and not exists (select 1 from public.profiles p where p.id = v_uid and p.is_referee) then
    raise exception 'Active d''abord ton profil arbitre' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.join_requests (kind, target_id, profile_id, team_id, message)
  values (p_kind, p_target, v_uid, p_team, nullif(btrim(coalesce(p_message, '')), ''))
  returning id into v_id;

  -- Prévient les personnes qui décident.
  perform public.notify(x.profile_id, 'join_request', 'Nouvelle demande · ' || v_name,
                        (select coalesce(display_name, 'Quelqu''un') from public.profiles where id = v_uid) || ' demande à rejoindre.',
                        '/demandes')
     from (
       select m.profile_id from public.team_members m
        where p_kind = 'team' and m.team_id = p_target and m.roles && array['manager','captain']::text[]
       union
       select o.profile_id from public.org_members o
        where p_kind = 'org' and o.org_id = p_target and o.role in ('owner','admin')
       union
       select s.profile_id from public.competition_staff s
        where p_kind like 'competition_%' and s.competition_id = p_target and s.role in ('organizer','admin')
     ) x;
  return v_id;
end $$;
revoke all on function public.request_join(text, uuid, text, uuid) from public, anon;
grant execute on function public.request_join(text, uuid, text, uuid) to authenticated;

-- Rejoindre une équipe avec son code à 6 caractères.
create or replace function public.request_join_by_code(p_code text, p_message text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_team public.teams;
begin
  select * into v_team from public.teams
   where join_code = upper(btrim(coalesce(p_code, ''))) and deleted_at is null;
  if v_team.id is null then
    raise exception 'Code d''équipe inconnu' using errcode = 'no_data_found';
  end if;
  return jsonb_build_object('request_id', public.request_join('team', v_team.id, p_message), 'team_id', v_team.id, 'team_name', v_team.name);
end $$;
revoke all on function public.request_join_by_code(text, text) from public, anon;
grant execute on function public.request_join_by_code(text, text) to authenticated;

-- Accepter ou refuser une demande.
create or replace function public.decide_join_request(p_id uuid, p_accept boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.join_requests;
begin
  select * into r from public.join_requests where id = p_id for update;
  if r.id is null or r.status <> 'pending' then
    raise exception 'Demande introuvable ou déjà traitée' using errcode = 'no_data_found';
  end if;
  if not public.can_manage_scope(r.kind, r.target_id) then
    raise exception 'Tu ne gères pas cette équipe ou compétition' using errcode = 'insufficient_privilege';
  end if;
  update public.join_requests
     set status = case when p_accept then 'accepted' else 'declined' end,
         reason = nullif(btrim(coalesce(p_reason, '')), ''), decided_by = auth.uid(), decided_at = now()
   where id = p_id;
  if p_accept then
    perform public.grant_scope_membership(r.kind, r.target_id, r.profile_id, r.team_id, 'member');
  end if;
  perform public.notify(r.profile_id, 'join_decision',
    case when p_accept then 'Demande acceptée · ' else 'Demande refusée · ' end || public.scope_name(r.kind, r.target_id),
    nullif(btrim(coalesce(p_reason, '')), ''), '/demandes');
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), case when p_accept then 'join.accept' else 'join.decline' end, 'join_requests', p_id::text,
          jsonb_build_object('kind', r.kind, 'target', r.target_id));
end $$;
revoke all on function public.decide_join_request(uuid, boolean, text) from public, anon;
grant execute on function public.decide_join_request(uuid, boolean, text) to authenticated;

create or replace function public.cancel_join_request(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.join_requests set status = 'cancelled', decided_at = now()
   where id = p_id and profile_id = auth.uid() and status = 'pending'
$$;
revoke all on function public.cancel_join_request(uuid) from public, anon;
grant execute on function public.cancel_join_request(uuid) to authenticated;

-- Inviter quelqu'un par pseudo (@handle), e-mail ou numéro de téléphone.
create or replace function public.invite_to_scope(p_kind text, p_target uuid, p_identifier text, p_role text default 'member', p_message text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ident text := btrim(coalesce(p_identifier, ''));
  v_profile uuid;
  v_email text;
  v_phone text;
  v_id uuid;
begin
  if p_kind not in ('team', 'org', 'competition_referee') then
    raise exception 'Type d''invitation inconnu' using errcode = 'invalid_parameter_value';
  end if;
  if not public.can_manage_scope(p_kind, p_target) then
    raise exception 'Tu ne gères pas cette équipe ou compétition' using errcode = 'insufficient_privilege';
  end if;
  if v_ident = '' then
    raise exception 'Indique un pseudo, un e-mail ou un numéro' using errcode = 'invalid_parameter_value';
  end if;
  if position('@' in v_ident) > 1 then
    v_email := lower(v_ident);
    select u.id into v_profile from auth.users u where lower(u.email) = v_email;
  elsif v_ident ~ '^\+?[0-9 .-]{8,}$' then
    v_phone := regexp_replace(v_ident, '[^0-9]', '', 'g');
    select p.id into v_profile from public.profiles p
     where regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') in (v_phone, '221' || v_phone)
     limit 1;
  else
    select p.id into v_profile from public.profiles p where lower(p.handle) = lower(ltrim(v_ident, '@'));
    if v_profile is null then
      raise exception 'Aucun compte avec ce pseudo' using errcode = 'no_data_found';
    end if;
  end if;
  insert into public.inbox_invitations (kind, target_id, role, invitee_id, invitee_email, invitee_phone, message, invited_by)
  values (p_kind, p_target, coalesce(nullif(p_role, ''), 'member'), v_profile, v_email, v_phone,
          nullif(btrim(coalesce(p_message, '')), ''), auth.uid())
  returning id into v_id;
  perform public.notify(v_profile, 'invitation', 'Invitation · ' || public.scope_name(p_kind, p_target),
                        'Ouvre ta boîte de réception pour répondre.', '/demandes');
  return jsonb_build_object('id', v_id, 'found', v_profile is not null);
end $$;
revoke all on function public.invite_to_scope(text, uuid, text, text, text) from public, anon;
grant execute on function public.invite_to_scope(text, uuid, text, text, text) to authenticated;

-- Répondre à une invitation reçue (rattachée au compte, à l'e-mail ou au numéro).
create or replace function public.respond_invitation(p_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  i public.inbox_invitations;
  v_uid uuid := auth.uid();
  v_email text;
  v_phone text;
begin
  select lower(email) into v_email from auth.users where id = v_uid;
  select regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') into v_phone from public.profiles where id = v_uid;
  select * into i from public.inbox_invitations where id = p_id for update;
  if i.id is null or i.status <> 'pending'
     or not (i.invitee_id = v_uid or i.invitee_email = v_email
             or (i.invitee_phone is not null and v_phone <> '' and v_phone in (i.invitee_phone, '221' || i.invitee_phone))) then
    raise exception 'Invitation introuvable ou déjà traitée' using errcode = 'no_data_found';
  end if;
  update public.inbox_invitations
     set status = case when p_accept then 'accepted' else 'declined' end, invitee_id = v_uid, decided_at = now()
   where id = p_id;
  if p_accept then
    perform public.grant_scope_membership(i.kind, i.target_id, v_uid, null, i.role);
  end if;
  perform public.notify(i.invited_by, 'invitation_answer',
    case when p_accept then 'Invitation acceptée · ' else 'Invitation refusée · ' end || public.scope_name(i.kind, i.target_id),
    (select display_name from public.profiles where id = v_uid), '/demandes');
end $$;
revoke all on function public.respond_invitation(uuid, boolean) from public, anon;
grant execute on function public.respond_invitation(uuid, boolean) to authenticated;

-- Boîte de réception : invitations reçues, mes demandes, demandes à traiter.
create or replace function public.my_inbox()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_phone text;
begin
  if v_uid is null then return '{}'::jsonb; end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  select regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') into v_phone from public.profiles where id = v_uid;
  return jsonb_build_object(
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'target_id', i.target_id, 'role', i.role,
               'scope_name', public.scope_name(i.kind, i.target_id), 'message', i.message,
               'invited_by', (select display_name from public.profiles where id = i.invited_by), 'created_at', i.created_at)
             order by i.created_at desc)
        from public.inbox_invitations i
       where i.status = 'pending'
         and (i.invitee_id = v_uid or i.invitee_email = v_email
              or (i.invitee_phone is not null and v_phone <> '' and v_phone in (i.invitee_phone, '221' || i.invitee_phone)))), '[]'::jsonb),
    'my_requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'target_id', r.target_id, 'status', r.status,
               'scope_name', public.scope_name(r.kind, r.target_id), 'reason', r.reason, 'created_at', r.created_at)
             order by r.created_at desc)
        from public.join_requests r
       where r.profile_id = v_uid and r.created_at > now() - interval '60 days'), '[]'::jsonb),
    'to_review', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'target_id', r.target_id,
               'scope_name', public.scope_name(r.kind, r.target_id), 'message', r.message,
               'team_name', (select name from public.teams where id = r.team_id),
               'requester', jsonb_build_object('id', p.id, 'name', p.display_name, 'city', p.city, 'position', p.position,
                                               'referee_level', p.referee_level, 'minor', public.is_minor(p.birth_year)),
               'created_at', r.created_at)
             order by r.created_at)
        from public.join_requests r join public.profiles p on p.id = r.profile_id
       where r.status = 'pending' and public.can_manage_scope(r.kind, r.target_id)), '[]'::jsonb)
  );
end $$;
revoke all on function public.my_inbox() from public, anon;
grant execute on function public.my_inbox() to authenticated;

-- Annuaire des équipes publiques (rejoindre, suivre, inscrire).
create or replace function public.directory_teams(p_query text default null, p_limit int default 30)
returns table (id uuid, name text, kind text, club text, city text, members int, is_member boolean, follows boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.kind::text, o.name, o.city,
         (select count(*)::int from public.team_members m where m.team_id = t.id and m.status = 'active'),
         exists (select 1 from public.team_members m where m.team_id = t.id and m.profile_id = auth.uid() and m.status = 'active'),
         exists (select 1 from public.team_follows f where f.team_id = t.id and f.profile_id = auth.uid())
    from public.teams t
    left join public.organizations o on o.id = t.org_id
   where t.deleted_at is null and t.visibility = 'public'
     and (coalesce(btrim(p_query), '') = ''
          or t.name ilike '%' || btrim(p_query) || '%' or o.name ilike '%' || btrim(p_query) || '%'
          or o.city ilike '%' || btrim(p_query) || '%')
   order by t.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;
revoke all on function public.directory_teams(text, int) from public, anon;
grant execute on function public.directory_teams(text, int) to authenticated;

-- Annuaire des compétitions publiques (inscription d'équipe, candidature d'arbitre).
create or replace function public.directory_competitions(p_query text default null, p_limit int default 30)
returns table (id uuid, name text, season text, format text, organizer text, teams int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.season, c.format, o.name,
         (select count(*)::int from public.competition_teams ct where ct.competition_id = c.id)
    from public.competitions c
    left join public.organizations o on o.id = c.org_id
   where c.deleted_at is null and c.visibility = 'public'
     and (coalesce(btrim(p_query), '') = '' or c.name ilike '%' || btrim(p_query) || '%' or o.name ilike '%' || btrim(p_query) || '%')
   order by c.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;
revoke all on function public.directory_competitions(text, int) from public, anon;
grant execute on function public.directory_competitions(text, int) to authenticated;

-- Annuaire des arbitres (profil arbitre activé = accepte d'être trouvé), réservé aux organisateurs.
create or replace function public.directory_referees(p_query text default null, p_limit int default 30)
returns table (id uuid, name text, city text, level text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_super_admin() or exists (
    select 1 from public.competition_staff s where s.profile_id = auth.uid() and s.role in ('organizer','admin'))) then
    raise exception 'Réservé aux organisateurs' using errcode = 'insufficient_privilege';
  end if;
  return query
    select p.id, p.display_name, p.city, p.referee_level
      from public.profiles p
     where p.is_referee and not public.is_minor(p.birth_year)
       and (coalesce(btrim(p_query), '') = '' or p.display_name ilike '%' || btrim(p_query) || '%'
            or p.city ilike '%' || btrim(p_query) || '%')
     order by p.display_name
     limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;
revoke all on function public.directory_referees(text, int) from public, anon;
grant execute on function public.directory_referees(text, int) to authenticated;

-- Désigner un arbitre sur un match (il accepte ou refuse).
create or replace function public.designate_referee(p_match uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_comp uuid;
begin
  select competition_id into v_comp from public.matches where id = p_match;
  if not (public.can_write_match(p_match) or (v_comp is not null and public.can_manage_competition(v_comp))) then
    raise exception 'Tu ne gères pas ce match' using errcode = 'insufficient_privilege';
  end if;
  insert into public.match_staff (match_id, profile_id, role, status)
  values (p_match, p_profile, 'referee', 'proposed')
  on conflict (match_id, profile_id, role) do update set status = 'proposed', responded_at = null;
  perform public.notify(p_profile, 'designation', 'Nouvelle désignation d''arbitre',
                        'Accepte ou refuse depuis ton espace arbitre.', '/match/' || p_match::text);
end $$;
revoke all on function public.designate_referee(uuid, uuid) from public, anon;
grant execute on function public.designate_referee(uuid, uuid) to authenticated;

create or replace function public.respond_designation(p_match uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.match_staff
     set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where match_id = p_match and profile_id = auth.uid() and role = 'referee';
  if not found then
    raise exception 'Désignation introuvable' using errcode = 'no_data_found';
  end if;
end $$;
revoke all on function public.respond_designation(uuid, boolean) from public, anon;
grant execute on function public.respond_designation(uuid, boolean) to authenticated;

-- Mes désignations d'arbitre (à venir et récentes).
create or replace function public.my_designations()
returns table (match_id uuid, status text, kickoff_at timestamptz, home text, away text, competition text)
language sql stable security definer set search_path = '' as $$
  select s.match_id, s.status, m.kickoff_at,
         (select mt.label from public.match_teams mt where mt.match_id = m.id and mt.side = 'A'),
         (select mt.label from public.match_teams mt where mt.match_id = m.id and mt.side = 'B'),
         (select c.name from public.competitions c where c.id = m.competition_id)
    from public.match_staff s join public.matches m on m.id = s.match_id
   where s.profile_id = auth.uid() and s.role = 'referee' and m.deleted_at is null
     and (m.kickoff_at is null or m.kickoff_at > now() - interval '30 days')
   order by m.kickoff_at nulls last
$$;
revoke all on function public.my_designations() from public, anon;
grant execute on function public.my_designations() to authenticated;
