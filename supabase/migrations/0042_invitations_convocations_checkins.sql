-- Lot 2B : invitations enrichies (poste + numéro), demandes de modification
-- poste/numéro par le joueur, convocations titulaires/remplaçants et check-in
-- visuel pré-match (photo tenue/dossard + photo ballons, sans reconnaissance faciale).

-- 1. Colonnes poste et numéro sur les invitations d'équipe/groupe.
alter table public.inbox_invitations
  add column if not exists assigned_position text,
  add column if not exists assigned_shirt_number int check (assigned_shirt_number between 1 and 99);

-- Mettre à jour invite_to_scope (rétrocompatible via paramètres optionnels).
drop function if exists public.invite_to_scope(text, uuid, text, text, text);
create or replace function public.invite_to_scope(
  p_kind text,
  p_target uuid,
  p_identifier text,
  p_role text default 'member',
  p_message text default null,
  p_position text default null,
  p_shirt_number int default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  if not (public.can_manage_scope(p_kind, p_target) or (p_kind = 'team' and public.can_manage_team(p_target))) then
    raise exception 'Tu ne gères pas cette équipe ou compétition' using errcode = 'insufficient_privilege';
  end if;
  if v_ident = '' then
    raise exception 'Indique un pseudo, un e-mail ou un numéro' using errcode = 'invalid_parameter_value';
  end if;
  if p_shirt_number is not null and (p_shirt_number < 1 or p_shirt_number > 99) then
    raise exception 'Numéro de maillot invalide (1 à 99)' using errcode = 'check_violation';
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

  insert into public.inbox_invitations (
    kind, target_id, role, invitee_id, invitee_email, invitee_phone,
    message, invited_by, assigned_position, assigned_shirt_number
  )
  values (
    p_kind, p_target, coalesce(nullif(p_role, ''), 'member'), v_profile, v_email, v_phone,
    nullif(btrim(coalesce(p_message, '')), ''), auth.uid(),
    nullif(btrim(coalesce(p_position, '')), ''), p_shirt_number
  )
  returning id into v_id;

  perform public.notify(
    v_profile, 'invitation', 'Invitation · ' || public.scope_name(p_kind, p_target),
    'Ouvre ta boîte de réception pour répondre.', '/demandes'
  );
  return jsonb_build_object('id', v_id, 'found', v_profile is not null);
end $$;
revoke all on function public.invite_to_scope(text, uuid, text, text, text, text, int) from public, anon;
grant execute on function public.invite_to_scope(text, uuid, text, text, text, text, int) to authenticated;

-- Appliquer poste et numéro lors de l'acceptation d'une invitation d'équipe/groupe.
create or replace function public.respond_invitation(p_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
    if i.kind = 'team' and (i.assigned_position is not null or i.assigned_shirt_number is not null) then
      update public.team_members
      set position = coalesce(i.assigned_position, position),
          shirt_number = coalesce(i.assigned_shirt_number, shirt_number)
      where team_id = i.target_id and profile_id = v_uid;
    end if;
  end if;
  perform public.notify(i.invited_by, 'invitation_answer',
    case when p_accept then 'Invitation acceptée · ' else 'Invitation refusée · ' end || public.scope_name(i.kind, i.target_id),
    (select display_name from public.profiles where id = v_uid), '/demandes');
end $$;

-- 2. Demandes de changement de poste / numéro par le joueur.
create table if not exists public.team_member_change_requests (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  requested_position text,
  requested_shirt_number int check (requested_shirt_number between 1 and 99),
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_tm_change_requests_team
  on public.team_member_change_requests(team_id, status);

alter table public.team_member_change_requests enable row level security;

drop policy if exists tm_change_requests_select on public.team_member_change_requests;
create policy tm_change_requests_select on public.team_member_change_requests
  for select to authenticated
  using (profile_id = auth.uid() or public.can_manage_team(team_id));

drop policy if exists tm_change_requests_insert on public.team_member_change_requests;
create policy tm_change_requests_insert on public.team_member_change_requests
  for insert to authenticated
  with check (profile_id = auth.uid() and public.is_team_member(team_id));

create or replace function public.request_member_profile_change(
  p_team uuid,
  p_position text default null,
  p_shirt_number int default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null or not public.is_team_member(p_team) then
    raise exception 'Tu dois être membre de cette équipe ou de ce groupe' using errcode = 'insufficient_privilege';
  end if;
  if nullif(btrim(coalesce(p_position, '')), '') is null and p_shirt_number is null then
    raise exception 'Indique au moins un poste ou un numéro demandé' using errcode = 'invalid_parameter_value';
  end if;
  if p_shirt_number is not null and (p_shirt_number < 1 or p_shirt_number > 99) then
    raise exception 'Numéro invalide (1 à 99)' using errcode = 'check_violation';
  end if;
  insert into public.team_member_change_requests (team_id, profile_id, requested_position, requested_shirt_number, note)
  values (p_team, v_uid, nullif(btrim(coalesce(p_position, '')), ''), p_shirt_number, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_member_profile_change(uuid, text, int, text) from public, anon;
grant execute on function public.request_member_profile_change(uuid, text, int, text) to authenticated;

create or replace function public.decide_member_profile_change(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.team_member_change_requests;
begin
  select * into r from public.team_member_change_requests where id = p_id for update;
  if r.id is null or r.status <> 'pending' then
    raise exception 'Demande introuvable ou déjà traitée' using errcode = 'no_data_found';
  end if;
  if not public.can_manage_team(r.team_id) then
    raise exception 'Droits insuffisants pour traiter cette demande' using errcode = 'insufficient_privilege';
  end if;
  update public.team_member_change_requests
  set status = case when p_approve then 'approved' else 'declined' end,
      decided_by = auth.uid(),
      decided_at = now()
  where id = p_id;
  if p_approve then
    update public.team_members
    set position = coalesce(r.requested_position, position),
        shirt_number = coalesce(r.requested_shirt_number, shirt_number)
    where team_id = r.team_id and profile_id = r.profile_id;
  end if;
  perform public.notify(
    r.profile_id,
    'profile_change',
    case when p_approve then 'Poste / numéro mis à jour' else 'Demande poste / numéro refusée' end,
    coalesce(r.requested_position, '') || case when r.requested_shirt_number is not null then ' · #' || r.requested_shirt_number::text else '' end,
    '/espaces'
  );
end $$;
revoke all on function public.decide_member_profile_change(uuid, boolean) from public, anon;
grant execute on function public.decide_member_profile_change(uuid, boolean) to authenticated;

-- 3. Convocation (titulaire / remplaçant / invité / confirmé) sur match_lineups.
alter table public.match_lineups
  add column if not exists lineup_status text not null default 'starter'
    check (lineup_status in ('starter', 'sub', 'invited', 'confirmed', 'declined'));

create or replace function public.convoke_match_player(
  p_match uuid,
  p_side char(1),
  p_name text,
  p_profile uuid default null,
  p_shirt_number int default null,
  p_status text default 'starter',
  p_role text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mt uuid;
  v_id uuid;
begin
  if not public.can_write_match(p_match) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;
  if p_side not in ('A', 'B') then
    raise exception 'Camp invalide (A ou B)' using errcode = 'invalid_parameter_value';
  end if;
  if p_status not in ('starter', 'sub', 'invited', 'confirmed', 'declined') then
    raise exception 'Statut de convocation invalide' using errcode = 'invalid_parameter_value';
  end if;
  select id into v_mt from public.match_teams where match_id = p_match and side = p_side limit 1;
  if v_mt is null then
    raise exception 'Équipe % introuvable sur ce match', p_side using errcode = 'no_data_found';
  end if;
  insert into public.match_lineups (match_id, match_team_id, profile_id, guest_name, shirt_number, role, lineup_status)
  values (
    p_match,
    v_mt,
    p_profile,
    nullif(btrim(coalesce(p_name, '')), ''),
    p_shirt_number,
    nullif(btrim(coalesce(p_role, '')), ''),
    p_status
  )
  returning id into v_id;
  if p_profile is not null then
    perform public.notify(
      p_profile,
      'convocation',
      'Convocation match · Équipe ' || p_side,
      case when p_status = 'sub' then 'Convoqué comme remplaçant — fais ton check-in tenue avant le coup d''envoi.'
           else 'Convoqué comme titulaire — fais ton check-in tenue avant le coup d''envoi.' end,
      '/match/' || p_match::text
    );
  end if;
  return v_id;
end $$;
revoke all on function public.convoke_match_player(uuid, char, text, uuid, int, text, text) from public, anon;
grant execute on function public.convoke_match_player(uuid, char, text, uuid, int, text, text) to authenticated;

-- 4. Check-in visuel pré-match (tenue joueur + ballons — zéro reconnaissance faciale).
create table if not exists public.match_checkins (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  kind text not null check (kind in ('player_kit', 'ball')),
  lineup_id uuid references public.match_lineups(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete set null,
  side char(1) check (side in ('A', 'B')),
  label text not null check (length(btrim(label)) between 1 and 120),
  shirt_number int check (shirt_number between 1 and 99),
  jersey_color text,
  photo_path text,
  captured_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_match_checkins_match on public.match_checkins(match_id, kind);

alter table public.match_checkins enable row level security;

drop policy if exists match_checkins_select on public.match_checkins;
create policy match_checkins_select on public.match_checkins
  for select to authenticated
  using (public.can_read_match(match_id));

drop policy if exists match_checkins_write on public.match_checkins;
create policy match_checkins_write on public.match_checkins
  for all to authenticated
  using (
    public.can_write_match(match_id)
    or (profile_id = auth.uid() and public.can_read_match(match_id))
  )
  with check (
    public.can_write_match(match_id)
    or (profile_id = auth.uid() and public.can_read_match(match_id))
  );

-- Bucket privé pour les photos de check-in tenue et ballons (limité au match, accès par URL signée).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('match-checkins', 'match-checkins', false, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

drop policy if exists match_checkins_storage_read on storage.objects;
create policy match_checkins_storage_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'match-checkins'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.can_read_match(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists match_checkins_storage_write on storage.objects;
create policy match_checkins_storage_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'match-checkins'
    and (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
    and public.can_read_match(((storage.foldername(name))[1])::uuid)
  );
