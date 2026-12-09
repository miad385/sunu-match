-- 0037 : recruteurs (favoris, demandes de contact tracées), rôle filmeur dans l'équipe,
-- accord parental pour qu'un mineur rejoigne une équipe ou un club.

-- ---------- Rôle filmeur rattaché à l'équipe ----------
alter table public.team_members drop constraint if exists team_members_roles_check;
alter table public.team_members add constraint team_members_roles_check
  check (roles <@ array['manager','captain','coach','staff','camera']::text[]);

create or replace function public.grant_scope_membership(p_kind text, p_target uuid, p_profile uuid, p_team uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'team' then
    insert into public.team_members (team_id, profile_id, roles, status)
    values (p_target, p_profile,
            case when p_role in ('manager', 'captain', 'coach', 'staff', 'camera') then array[p_role] else '{}'::text[] end,
            'active')
    on conflict (team_id, profile_id) do update
      set status = 'active',
          roles = case when p_role in ('manager', 'captain', 'coach', 'staff', 'camera')
                       then (select array(select distinct unnest(public.team_members.roles || array[p_role])))
                       else public.team_members.roles end;
  elsif p_kind = 'org' then
    insert into public.org_members (org_id, profile_id, role)
    values (p_target, p_profile, case when p_role in ('admin', 'coach', 'analyst', 'media') then p_role else 'member' end)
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

-- ---------- Accord parental sur les demandes d'un mineur ----------
alter table public.join_requests
  add column if not exists guardian_ok boolean,
  add column if not exists guardian_by uuid references public.profiles(id) on delete set null;

/** Vrai si le demandeur est mineur (année de naissance connue). */
create or replace function public.request_needs_guardian(p_request uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_minor(p.birth_year), false)
    from public.join_requests r join public.profiles p on p.id = r.profile_id
   where r.id = p_request and r.kind in ('team', 'org')
$$;
revoke all on function public.request_needs_guardian(uuid) from public, anon, authenticated;

create or replace function public.guardian_decide(p_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.join_requests;
begin
  select * into r from public.join_requests where id = p_id for update;
  if r.id is null or r.status <> 'pending'
     or not exists (select 1 from public.profile_guardians g where g.profile_id = r.profile_id and g.guardian_id = auth.uid()) then
    raise exception 'Demande introuvable ou tu n''es pas son représentant légal' using errcode = 'no_data_found';
  end if;
  update public.join_requests set guardian_ok = p_accept, guardian_by = auth.uid() where id = p_id;
  if not p_accept then
    update public.join_requests set status = 'declined', reason = 'Refusée par le représentant légal', decided_at = now() where id = p_id;
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), case when p_accept then 'guardian.accept' else 'guardian.decline' end, 'join_requests', p_id::text, '{}'::jsonb);
end $$;
revoke all on function public.guardian_decide(uuid, boolean) from public, anon;
grant execute on function public.guardian_decide(uuid, boolean) to authenticated;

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
  if p_accept and public.request_needs_guardian(p_id) and r.guardian_ok is not true then
    raise exception 'Joueur mineur : son représentant légal doit d''abord accepter' using errcode = 'insufficient_privilege';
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

-- Le représentant légal est prévenu quand un mineur demande à rejoindre une équipe ou un club.
create or replace function public.notify_guardians_on_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('team', 'org') and public.request_needs_guardian(new.id) then
    perform public.notify(g.guardian_id, 'guardian_request', 'Accord demandé · ' || public.scope_name(new.kind, new.target_id),
                          'Ton enfant demande à rejoindre cet espace.', '/demandes?onglet=traiter')
       from public.profile_guardians g where g.profile_id = new.profile_id;
  end if;
  return new;
end $$;
drop trigger if exists join_requests_guardian_notify on public.join_requests;
create trigger join_requests_guardian_notify after insert on public.join_requests
  for each row execute function public.notify_guardians_on_request();

-- ---------- Recruteurs : favoris et demandes de contact ----------
create table if not exists public.recruiter_favorites (
  recruiter_id uuid not null references public.profiles(id) on delete cascade,
  player_id    uuid not null references public.profiles(id) on delete cascade,
  note         text check (note is null or length(note) <= 300),
  created_at   timestamptz not null default now(),
  primary key (recruiter_id, player_id)
);
alter table public.recruiter_favorites enable row level security;
create policy recruiter_favorites_own on public.recruiter_favorites for all to authenticated
  using (recruiter_id = auth.uid()) with check (recruiter_id = auth.uid());

create table if not exists public.contact_requests (
  id           uuid primary key default gen_random_uuid(),
  recruiter_id uuid not null references public.profiles(id) on delete cascade,
  player_id    uuid not null references public.profiles(id) on delete cascade,
  message      text not null check (length(message) between 10 and 600),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
create unique index if not exists contact_requests_pending_key on public.contact_requests (recruiter_id, player_id) where status = 'pending';
alter table public.contact_requests enable row level security;
create policy contact_requests_select on public.contact_requests for select to authenticated
  using (recruiter_id = auth.uid() or player_id = auth.uid());

create or replace function public.request_contact(p_player uuid, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  p public.profiles;
begin
  select * into p from public.profiles where id = p_player;
  -- Jamais un mineur, jamais un joueur qui n'a pas ouvert son profil aux recruteurs.
  if p.id is null or not p.recruiter_opt_in or coalesce(public.is_minor(p.birth_year), true) then
    raise exception 'Ce joueur n''accepte pas les demandes de contact' using errcode = 'insufficient_privilege';
  end if;
  if (select count(*) from public.contact_requests where recruiter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Limite de 20 demandes par jour atteinte' using errcode = 'program_limit_exceeded';
  end if;
  insert into public.contact_requests (recruiter_id, player_id, message)
  values (auth.uid(), p_player, btrim(p_message)) returning id into v_id;
  perform public.notify(p_player, 'contact_request', 'Un recruteur souhaite te contacter',
                        (select coalesce(display_name, 'Recruteur') from public.profiles where id = auth.uid()), '/demandes?onglet=contacts');
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'contact.request', 'contact_requests', v_id::text, jsonb_build_object('player', p_player));
  return v_id;
end $$;
revoke all on function public.request_contact(uuid, text) from public, anon;
grant execute on function public.request_contact(uuid, text) to authenticated;

create or replace function public.respond_contact(p_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.contact_requests;
begin
  update public.contact_requests set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now()
   where id = p_id and player_id = auth.uid() and status = 'pending'
  returning * into c;
  if c.id is null then
    raise exception 'Demande introuvable ou déjà traitée' using errcode = 'no_data_found';
  end if;
  perform public.notify(c.recruiter_id, 'contact_answer',
    case when p_accept then 'Contact accepté' else 'Contact refusé' end,
    (select display_name from public.profiles where id = c.player_id), '/demandes?onglet=contacts');
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), case when p_accept then 'contact.accept' else 'contact.decline' end, 'contact_requests', p_id::text, '{}'::jsonb);
end $$;
revoke all on function public.respond_contact(uuid, boolean) from public, anon;
grant execute on function public.respond_contact(uuid, boolean) to authenticated;

/** Demandes de contact : reçues (joueur) et envoyées (recruteur, numéro visible si accepté). */
create or replace function public.my_contacts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'received', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'message', c.message,
        'recruiter', r.display_name, 'recruiter_city', r.city, 'created_at', c.created_at) order by c.created_at desc)
      from public.contact_requests c join public.profiles r on r.id = c.recruiter_id
      where c.player_id = auth.uid()), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'player', p.display_name,
        'phone', case when c.status = 'accepted' then p.phone end, 'created_at', c.created_at) order by c.created_at desc)
      from public.contact_requests c join public.profiles p on p.id = c.player_id
      where c.recruiter_id = auth.uid()), '[]'::jsonb)
  )
$$;
revoke all on function public.my_contacts() from public, anon;
grant execute on function public.my_contacts() to authenticated;

-- ---------- Boîte de réception : demandes à approuver comme représentant légal ----------
create or replace function public.my_guardian_reviews()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'scope_name', public.scope_name(r.kind, r.target_id),
           'child', p.display_name, 'created_at', r.created_at) order by r.created_at), '[]'::jsonb)
    from public.join_requests r
    join public.profile_guardians g on g.profile_id = r.profile_id and g.guardian_id = auth.uid()
    join public.profiles p on p.id = r.profile_id
   where r.status = 'pending' and r.guardian_ok is null and r.kind in ('team', 'org')
$$;
revoke all on function public.my_guardian_reviews() from public, anon;
grant execute on function public.my_guardian_reviews() to authenticated;
