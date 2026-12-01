-- =====================================================================
-- SUNU MATCH — 0007_roles
-- Sprint 2 phase B : rôles par portée, mode admin à session, has_role
-- unique, capitaines, gardiens de mineurs, suppression logique.
-- Implémente docs/09-roles-et-permissions.md (validée, décisions A–G)
-- et ADR-004 (rôles d'équipe en text[], droits = UNION).
-- =====================================================================

-- ---------- Décision A : rôles d'équipe en tableau, un seul capitaine ----------
alter table public.team_members
  add column roles text[] not null default '{}';
alter table public.team_members
  add constraint team_members_roles_check
  check (roles <@ array['manager','captain','coach','staff']::text[]);
-- Un seul capitaine d'équipe (le tableau vide = joueur simple).
create unique index team_members_one_captain
  on public.team_members (team_id) where 'captain' = any(roles);

-- Un seul capitaine DE MATCH par équipe (distinct du capitaine d'équipe).
alter table public.match_lineups
  add column is_captain boolean not null default false;
create unique index match_lineups_one_captain
  on public.match_lineups (match_id, match_team_id) where is_captain;

-- ---------- Décision E : suppression logique ----------
alter table public.organizations add column deleted_at timestamptz;
alter table public.teams         add column deleted_at timestamptz;
alter table public.competitions  add column deleted_at timestamptz;
alter table public.matches       add column deleted_at timestamptz;

-- Un match de compétition supprimé passe au statut 'cancelled' : il reste
-- au calendrier mais sort du classement.
alter table public.matches drop constraint matches_status_check;
alter table public.matches add constraint matches_status_check
  check (status in ('draft','recording','uploaded','processing','ready','failed','archived','cancelled'));

-- ---------- Rôles d'organisation : élargissement du CHECK ----------
alter table public.org_members drop constraint org_members_role_check;
alter table public.org_members add constraint org_members_role_check
  check (role in ('owner','admin','manager','coach','analyst','media','member'));

-- ---------- Visibilité des équipes (équipes privées des navétanes) ----------
alter table public.teams
  add column visibility text not null default 'public' check (visibility in ('public','private'));

-- ---------- Rôles plateforme ----------
create table public.platform_roles (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role       text not null check (role in ('super_admin','support','moderator')),
  created_at timestamptz not null default now(),
  primary key (profile_id, role)
);

-- Sessions de mode admin / support : 2 h maximum, révocables, journalisées.
create table public.admin_sessions (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('admin','support')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index admin_sessions_profile_idx on public.admin_sessions (profile_id);

-- ---------- Staff de compétition et de match ----------
create table public.competition_staff (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  profile_id     uuid not null references public.profiles(id) on delete cascade,
  role           text not null check (role in ('organizer','admin','commissioner','referee','scorer','camera_operator','media')),
  created_at     timestamptz not null default now(),
  primary key (competition_id, profile_id, role)
);
create index competition_staff_profile_idx on public.competition_staff (profile_id);

create table public.match_staff (
  match_id   uuid not null references public.matches(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role       text not null check (role in ('recorder','scorer','referee')),
  created_at timestamptz not null default now(),
  primary key (match_id, profile_id, role)
);
create index match_staff_profile_idx on public.match_staff (profile_id);

-- ---------- Décision G : représentants légaux des mineurs ----------
create table public.profile_guardians (
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  guardian_id uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (profile_id, guardian_id)
);
create index profile_guardians_guardian_idx on public.profile_guardians (guardian_id);

-- ---------- Fonctions plateforme ----------
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_roles r
    where r.profile_id = auth.uid() and r.role = 'super_admin'
  )
$$;

-- Les POLITIQUES utilisent admin_mode_active(), jamais is_super_admin().
create or replace function public.admin_mode_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admin_sessions s
    where s.profile_id = auth.uid() and s.kind = 'admin'
      and s.revoked_at is null and s.expires_at > now()
  )
$$;

create or replace function public.support_mode_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admin_sessions s
    where s.profile_id = auth.uid() and s.kind = 'support'
      and s.revoked_at is null and s.expires_at > now()
  )
$$;

-- Activation explicite du mode admin ou support, journalisée dans audit_log.
create or replace function public.enable_admin_mode(p_kind text default 'admin')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_kind not in ('admin','support') then
    raise exception 'Type de session invalide : %', p_kind using errcode = 'raise_exception';
  end if;
  if p_kind = 'admin' and not exists (
    select 1 from public.platform_roles r
    where r.profile_id = auth.uid() and r.role = 'super_admin'
  ) then
    raise exception 'Mode admin réservé au super_admin' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'support' and not exists (
    select 1 from public.platform_roles r
    where r.profile_id = auth.uid() and r.role in ('support','super_admin')
  ) then
    raise exception 'Mode support réservé au rôle support' using errcode = 'insufficient_privilege';
  end if;

  insert into public.admin_sessions (profile_id, kind, expires_at)
  values (auth.uid(), p_kind, now() + interval '2 hours')
  returning id into v_id;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'admin_mode.enable', 'admin_sessions', v_id::text,
          jsonb_build_object('kind', p_kind));
  return v_id;
end $$;
revoke all on function public.enable_admin_mode(text) from public;
grant execute on function public.enable_admin_mode(text) to authenticated;

create or replace function public.disable_admin_mode()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_sessions
     set revoked_at = now()
   where profile_id = auth.uid() and revoked_at is null and expires_at > now();
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'admin_mode.disable', 'admin_sessions', null, null);
  return true;
end $$;
revoke all on function public.disable_admin_mode() from public;
grant execute on function public.disable_admin_mode() to authenticated;

-- ---------- Niveaux de rôles (règle d'escalade « ≤ au sien ») ----------
create or replace function public.role_level(p_scope_type text, p_role text)
returns int language sql immutable set search_path = '' as $$
  select case p_scope_type
    when 'platform' then case p_role
      when 'super_admin' then 100 when 'support' then 50 when 'moderator' then 40 else 0 end
    when 'org' then case p_role
      when 'owner' then 100 when 'admin' then 80 when 'manager' then 60
      when 'coach' then 50 when 'analyst' then 30 when 'media' then 30
      when 'member' then 10 else 0 end
    when 'competition' then case p_role
      when 'organizer' then 100 when 'admin' then 80 when 'commissioner' then 60
      when 'referee' then 40 when 'scorer' then 40 when 'camera_operator' then 40
      when 'media' then 40 else 0 end
    when 'team' then case p_role
      when 'manager' then 100 when 'captain' then 80 when 'coach' then 60
      when 'staff' then 40 when 'player' then 10 else 0 end
    when 'match' then case p_role
      when 'referee' then 60 when 'scorer' then 40 when 'recorder' then 30 else 0 end
    else 0
  end
$$;

-- Niveau le plus haut de l'appelant sur une portée (sert UNIQUEMENT à
-- l'escalade, jamais aux droits — ADR-004).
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
      -- Héritage organisation → compétition (décision D).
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

-- ---------- has_role : la fonction unique de vérification ----------
-- Droits = UNION des rôles détenus (ADR-004 : opérateur && sur text[]).
-- Portée 'competition' : inclut l'héritage owner/admin de l'organisation
-- propriétaire (décision D), limité aux rôles organizer/admin demandés.
create or replace function public.has_role(p_scope_type text, p_scope_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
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

-- Appartenance d'équipe en security definer : évite la récursion RLS entre
-- les politiques de teams et celles de team_members.
create or replace function public.is_team_member(p_team uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = p_team and tm.profile_id = auth.uid()
  )
$$;

-- ---------- Redéfinition des accès match : suppression logique + staff ----------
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
        or exists (select 1 from public.match_teams mt
                   join public.team_members tm on tm.team_id = mt.team_id
                   where mt.match_id = m.id and tm.profile_id = auth.uid())
        or (m.competition_id is not null and public.has_role('competition', m.competition_id,
             array['organizer','admin','commissioner','referee','scorer','camera_operator','media']::text[]))
      )
  )
$$;

create or replace function public.can_write_match(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m
    where m.id = p_match
      and m.deleted_at is null
      and (
        m.owner_id = auth.uid()
        or (m.owner_org_id is not null and public.is_org_admin(m.owner_org_id))
        or (m.competition_id is not null and public.has_role('competition', m.competition_id,
             array['organizer','admin','commissioner']::text[]))
      )
  )
$$;

-- ---------- Décision D : le créateur d'une compétition devient organizer ----------
create or replace function public.competitions_set_creator_organizer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    insert into public.competition_staff (competition_id, profile_id, role)
    values (new.id, auth.uid(), 'organizer')
    on conflict do nothing;
  end if;
  return new;
end $$;

create trigger trg_competitions_creator_organizer
  after insert on public.competitions
  for each row execute function public.competitions_set_creator_organizer();

-- ---------- RLS sur les nouvelles tables ----------
alter table public.platform_roles    enable row level security;
alter table public.admin_sessions    enable row level security;
alter table public.competition_staff enable row level security;
alter table public.match_staff       enable row level security;
alter table public.profile_guardians enable row level security;

create policy platform_roles_select_own on public.platform_roles
  for select to authenticated using (profile_id = auth.uid());
-- Aucune politique d'écriture : service_role et scripts uniquement.

create policy admin_sessions_select_own on public.admin_sessions
  for select to authenticated using (profile_id = auth.uid());
-- Les sessions sont créées/révoquées uniquement via les RPC ci-dessus.

create policy competition_staff_select on public.competition_staff
  for select to authenticated using (
    profile_id = auth.uid()
    or public.has_role('competition', competition_id, array['organizer','admin']::text[])
  );
create policy competition_staff_write on public.competition_staff
  for all to authenticated
  using (public.has_role('competition', competition_id, array['organizer','admin']::text[]))
  with check (public.has_role('competition', competition_id, array['organizer','admin']::text[]));

create policy match_staff_select on public.match_staff
  for select to anon, authenticated using (public.can_read_match(match_id));
create policy match_staff_write on public.match_staff
  for all to authenticated
  using (
    public.can_write_match(match_id)
    or exists (select 1 from public.matches m
               where m.id = match_id and m.competition_id is not null
                 and public.has_role('competition', m.competition_id,
                      array['organizer','admin','commissioner']::text[]))
  )
  with check (
    public.can_write_match(match_id)
    or exists (select 1 from public.matches m
               where m.id = match_id and m.competition_id is not null
                 and public.has_role('competition', m.competition_id,
                      array['organizer','admin','commissioner']::text[]))
  );

create policy guardians_select on public.profile_guardians
  for select to authenticated
  using (profile_id = auth.uid() or guardian_id = auth.uid());
-- Le représentant déclare le lien lui-même (complété par le consentement).
create policy guardians_insert on public.profile_guardians
  for insert to authenticated with check (guardian_id = auth.uid());
create policy guardians_delete on public.profile_guardians
  for delete to authenticated using (guardian_id = auth.uid());

-- ---------- Décision G : le représentant suit les consentements du mineur ----------
create policy consents_select_guardian on public.consents
  for select to authenticated using (
    exists (select 1 from public.profile_guardians g
            where g.profile_id = consents.profile_id and g.guardian_id = auth.uid())
  );
create policy consents_insert_guardian on public.consents
  for insert to authenticated with check (
    exists (select 1 from public.profile_guardians g
            where g.profile_id = consents.profile_id and g.guardian_id = auth.uid())
  );
create policy consents_update_guardian on public.consents
  for update to authenticated using (
    exists (select 1 from public.profile_guardians g
            where g.profile_id = consents.profile_id and g.guardian_id = auth.uid())
  ) with check (
    exists (select 1 from public.profile_guardians g
            where g.profile_id = consents.profile_id and g.guardian_id = auth.uid())
  );
create policy profiles_select_guardian on public.profiles
  for select to authenticated using (
    exists (select 1 from public.profile_guardians g
            where g.profile_id = profiles.id and g.guardian_id = auth.uid())
  );

-- ---------- Politiques de lecture mises à jour : deleted_at + équipes privées ----------
drop policy if exists orgs_select_all on public.organizations;
create policy orgs_select on public.organizations
  for select to anon, authenticated using (deleted_at is null);

drop policy if exists teams_select_all on public.teams;
create policy teams_select on public.teams
  for select to anon, authenticated using (
    deleted_at is null and (
      visibility = 'public'
      or created_by = auth.uid()
      or (org_id is not null and public.is_org_member(org_id))
      or public.is_team_member(id)
    )
  );

-- Décision D : une compétition peut exister sans organisation.
drop policy if exists competitions_select on public.competitions;
create policy competitions_select on public.competitions
  for select to anon, authenticated using (
    deleted_at is null and (
      visibility = 'public'
      or (org_id is not null and public.is_org_member(org_id))
      or public.has_role('competition', id,
           array['organizer','admin','commissioner','referee','scorer','camera_operator','media']::text[])
    )
  );

drop policy if exists competitions_write_admin on public.competitions;
create policy competitions_insert on public.competitions
  for insert to authenticated
  with check (org_id is null or public.is_org_admin(org_id));
create policy competitions_update on public.competitions
  for update to authenticated
  using ((org_id is not null and public.is_org_admin(org_id))
         or public.has_role('competition', id, array['organizer','admin']::text[]))
  with check ((org_id is not null and public.is_org_admin(org_id))
         or public.has_role('competition', id, array['organizer','admin']::text[]));
create policy competitions_delete on public.competitions
  for delete to authenticated
  using ((org_id is not null and public.is_org_admin(org_id))
         or public.has_role('competition', id, array['organizer']::text[]));
