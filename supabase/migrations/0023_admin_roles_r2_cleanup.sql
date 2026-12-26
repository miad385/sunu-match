-- Lot A : R2 raw_uri, catalogue et création de rôles administrateur, attribution
-- atomique et suppression propre de matchs.

alter table public.recordings add column if not exists raw_uri text;

-- Accepte aussi les vidéos directement stockées dans Cloudflare R2 (raw_uri = r2://...)
create or replace function public.queue_runpod_analysis(p_recording_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  rec public.recordings;
  j public.jobs;
  existing_id bigint;
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;

  select * into rec from public.recordings where id = p_recording_id for update;
  if not found or not (
    (rec.proxy_uri is not null and rec.status = 'ready')
    or (rec.raw_uri like 'r2://%' and rec.status in ('uploaded', 'ready'))
  ) then
    raise exception 'Un aperçu prêt ou une vidéo R2 est requis' using errcode = 'invalid_parameter_value';
  end if;

  select d.job_id into existing_id from public.runpod_dispatch d where d.recording_id = rec.id;
  if found then return existing_id; end if;

  select * into j from public.jobs
   where recording_id = rec.id and type = 'detect' and status in ('running', 'queued')
   order by (status = 'running') desc, id limit 1 for update;
  if found then
    if j.status = 'running' then
      raise exception 'Une détection locale est déjà en cours' using errcode = 'object_in_use';
    end if;
    update public.jobs set max_attempts = attempts + 1, provider = 'runpod-pending' where id = j.id;
  else
    insert into public.jobs (match_id, recording_id, type, provider, max_attempts)
    values (rec.match_id, rec.id, 'detect', 'runpod-pending', 1) returning * into j;
  end if;

  insert into public.runpod_dispatch(job_id, recording_id, requested_by)
  values (j.id, rec.id, auth.uid());
  return j.id;
end $$;
revoke all on function public.queue_runpod_analysis(uuid) from public, anon, authenticated;
grant execute on function public.queue_runpod_analysis(uuid) to authenticated;

-- Catalogue des rôles (système + rôles personnalisés créés par le super-admin).
create table if not exists public.custom_roles (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text not null check (length(trim(label)) between 2 and 80),
  scope text not null check (scope in ('platform', 'org', 'competition', 'team', 'match')),
  base_role text,
  permissions text[] not null default '{}',
  description text not null default '',
  is_system boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.custom_roles enable row level security;
drop policy if exists custom_roles_select on public.custom_roles;
create policy custom_roles_select on public.custom_roles for select to authenticated using (true);
drop policy if exists custom_roles_admin_all on public.custom_roles;
create policy custom_roles_admin_all on public.custom_roles for all to authenticated
  using (public.is_super_admin() and public.admin_mode_active())
  with check (public.is_super_admin() and public.admin_mode_active());
grant select, insert, update, delete on table public.custom_roles to authenticated;

insert into public.custom_roles (slug, label, scope, base_role, permissions, description, is_system) values
  ('super_admin', 'Super administrateur', 'platform', 'super_admin', array['admin','support','audit','r2','runpod'], 'Pilotage complet de la plateforme SUNU MATCH', true),
  ('support', 'Support technique', 'platform', 'support', array['support_read','audit'], 'Assistance utilisateur en lecture seule', true),
  ('moderator', 'Modérateur', 'platform', 'moderator', array['moderation'], 'Modération des contenus publics', true),
  ('owner', 'Propriétaire club', 'org', 'owner', array['org_manage','invite','billing','matches'], 'Propriétaire d''un club ou d''une organisation', true),
  ('admin', 'Administrateur club', 'org', 'admin', array['org_manage','invite','matches'], 'Co-gestion complète d''un club', true),
  ('manager', 'Manager général', 'org', 'manager', array['teams','invite','matches'], 'Gestion des équipes et matchs du club', true),
  ('coach', 'Entraîneur / Coach', 'org', 'coach', array['lineups','analysis','tactics'], 'Préparation tactique, compositions et analyses vidéo', true),
  ('analyst', 'Analyste vidéo', 'org', 'analyst', array['analysis','calibration','teams_override'], 'Calibration terrain et validation des statistiques', true),
  ('media', 'Média / Diffusion', 'org', 'media', array['clips','stream','highlights'], 'Export temps forts et diffusion TV', true),
  ('member', 'Membre', 'org', 'member', array['read'], 'Accès membre de l''organisation', true),
  ('organizer', 'Organisateur', 'competition', 'organizer', array['comp_manage','invite','standings'], 'Direction d''une ligue ou d''un tournoi', true),
  ('commissioner', 'Commissaire', 'competition', 'commissioner', array['scores_validate','invite_officials'], 'Validation officielle et désignations', true),
  ('referee', 'Arbitre', 'competition', 'referee', array['scores_propose','review_clips'], 'Arbitrage et revue vidéo', true),
  ('scorer', 'Marqueur officiel', 'competition', 'scorer', array['scores_propose','events'], 'Saisie du score et des événements en direct', true),
  ('camera_operator', 'Cadreur / Opérateur', 'competition', 'camera_operator', array['record','upload','sunu_sync'], 'Captation 1 à 3 téléphones et upload R2', true),
  ('captain', 'Capitaine', 'team', 'captain', array['scores_confirm','roster'], 'Confirmation du score amical et relais vestiaire', true),
  ('staff', 'Staff équipe', 'team', 'staff', array['roster','analysis'], 'Encadrement sportif et logistique d''équipe', true),
  ('player', 'Joueur', 'team', 'player', array['stats_self','clips_self'], 'Accès aux matchs, vitesses et clips personnels', true),
  ('recorder', 'Filmeur match', 'match', 'recorder', array['record','upload'], 'Envoi vidéo ponctuel sur un match', true)
on conflict (slug) do nothing;

-- Journal des rôles personnalisés attribués au-delà des libellés fixes RLS.
create table if not exists public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('platform', 'org', 'competition', 'team', 'match')),
  scope_id uuid,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role_slug text not null references public.custom_roles(slug) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (scope, scope_id, profile_id, role_slug)
);
alter table public.role_assignments enable row level security;
drop policy if exists role_assignments_read on public.role_assignments;
create policy role_assignments_read on public.role_assignments for select to authenticated
  using (profile_id = auth.uid() or (public.is_super_admin() and (public.admin_mode_active() or public.support_mode_active())));
drop policy if exists role_assignments_admin on public.role_assignments;
create policy role_assignments_admin on public.role_assignments for all to authenticated
  using (public.is_super_admin() and public.admin_mode_active())
  with check (public.is_super_admin() and public.admin_mode_active());
grant select, insert, update, delete on table public.role_assignments to authenticated;

-- Attribution atomique d'un rôle (système ou personnalisé adossé à un base_role).
create or replace function public.admin_assign_role(
  p_scope text,
  p_scope_id uuid,
  p_profile_id uuid,
  p_role text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_def public.custom_roles;
  v_effective text;
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  select * into v_def from public.custom_roles where slug = p_role;
  v_effective := coalesce(v_def.base_role, p_role);

  if p_scope = 'platform' then
    if v_effective in ('super_admin', 'support', 'moderator') then
      insert into public.platform_roles (profile_id, role) values (p_profile_id, v_effective)
      on conflict do nothing;
    end if;
  elsif p_scope = 'org' then
    if p_scope_id is null then raise exception 'Organisation requise'; end if;
    if v_effective in ('owner', 'admin', 'manager', 'coach', 'analyst', 'media', 'member') then
      insert into public.org_members (org_id, profile_id, role) values (p_scope_id, p_profile_id, v_effective)
      on conflict (org_id, profile_id) do update set role = excluded.role;
    end if;
  elsif p_scope = 'competition' then
    if p_scope_id is null then raise exception 'Compétition requise'; end if;
    if v_effective in ('organizer', 'admin', 'commissioner', 'referee', 'scorer', 'camera_operator', 'media') then
      insert into public.competition_staff (competition_id, profile_id, role)
      values (p_scope_id, p_profile_id, v_effective)
      on conflict do nothing;
    end if;
  elsif p_scope = 'team' then
    if p_scope_id is null then raise exception 'Équipe requise'; end if;
    insert into public.team_members (team_id, profile_id, roles)
    values (
      p_scope_id,
      p_profile_id,
      case when v_effective in ('manager', 'captain', 'coach', 'staff') then array[v_effective] else '{}'::text[] end
    )
    on conflict (team_id, profile_id) do update
      set roles = case
        when v_effective in ('manager', 'captain', 'coach', 'staff') and not (team_members.roles @> array[v_effective])
          then array_append(team_members.roles, v_effective)
        else team_members.roles
      end;
  elsif p_scope = 'match' then
    if p_scope_id is null then raise exception 'Match requis'; end if;
    if v_effective in ('recorder', 'scorer', 'referee') then
      insert into public.match_staff (match_id, profile_id, role) values (p_scope_id, p_profile_id, v_effective)
      on conflict do nothing;
    end if;
  else
    raise exception 'Portée inconnue : %', p_scope using errcode = 'invalid_parameter_value';
  end if;

  if v_def.slug is not null then
    insert into public.role_assignments (scope, scope_id, profile_id, role_slug, assigned_by)
    values (p_scope, p_scope_id, p_profile_id, v_def.slug, auth.uid())
    on conflict do nothing;
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'admin.role.assign', p_scope, coalesce(p_scope_id, p_profile_id)::text,
          jsonb_build_object('profile_id', p_profile_id, 'role', p_role, 'effective', v_effective));
end $$;
revoke all on function public.admin_assign_role(text, uuid, uuid, text) from public, anon;
grant execute on function public.admin_assign_role(text, uuid, uuid, text) to authenticated;

-- Révocation atomique d'un rôle par le super-admin (protège son propre super_admin).
create or replace function public.admin_revoke_role(
  p_scope text,
  p_scope_id uuid,
  p_profile_id uuid,
  p_role text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_def public.custom_roles;
  v_effective text;
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  select * into v_def from public.custom_roles where slug = p_role;
  v_effective := coalesce(v_def.base_role, p_role);

  if p_scope = 'platform' and v_effective = 'super_admin' and p_profile_id = auth.uid() then
    raise exception 'Impossible de retirer son propre rôle super_admin' using errcode = 'invalid_parameter_value';
  end if;

  if p_scope = 'platform' then
    delete from public.platform_roles where profile_id = p_profile_id and role = v_effective;
  elsif p_scope = 'org' then
    delete from public.org_members where org_id = p_scope_id and profile_id = p_profile_id and role = v_effective;
  elsif p_scope = 'competition' then
    delete from public.competition_staff where competition_id = p_scope_id and profile_id = p_profile_id and role = v_effective;
  elsif p_scope = 'team' then
    if v_effective = 'player' then
      delete from public.team_members where team_id = p_scope_id and profile_id = p_profile_id;
    else
      update public.team_members
         set roles = array_remove(roles, v_effective)
       where team_id = p_scope_id and profile_id = p_profile_id;
    end if;
  elsif p_scope = 'match' then
    delete from public.match_staff where match_id = p_scope_id and profile_id = p_profile_id and role = v_effective;
  end if;

  delete from public.role_assignments
   where scope = p_scope
     and (scope_id is not distinct from p_scope_id)
     and profile_id = p_profile_id
     and role_slug = p_role;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'admin.role.revoke', p_scope, coalesce(p_scope_id, p_profile_id)::text,
          jsonb_build_object('profile_id', p_profile_id, 'role', p_role));
end $$;
revoke all on function public.admin_revoke_role(text, uuid, uuid, text) from public, anon;
grant execute on function public.admin_revoke_role(text, uuid, uuid, text) to authenticated;

-- Suppression douce + annulation des travaux pour propriétaires et super-admin.
create or replace function public.delete_my_match(p_match_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;
  if not (public.can_write_match(p_match_id) or (public.is_super_admin() and public.admin_mode_active())) then
    raise exception 'Droits insuffisants pour supprimer ce match' using errcode = 'insufficient_privilege';
  end if;

  update public.matches
     set deleted_at = coalesce(deleted_at, now()),
         status = 'cancelled'
   where id = p_match_id;

  update public.jobs
     set status = 'failed',
         error = 'Match supprimé par l''utilisateur',
         locked_until = null,
         finished_at = now()
   where match_id = p_match_id and status in ('queued', 'running');

  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'match.soft_delete', 'match', p_match_id::text);
end $$;
revoke all on function public.delete_my_match(uuid) from public, anon;
grant execute on function public.delete_my_match(uuid) to authenticated;


-- Création atomique d'une organisation, équipe ou compétition avec rattachement créateur.
create or replace function public.create_space(
  p_kind text,
  p_name text,
  p_subkind text default null,
  p_city text default null,
  p_org_id uuid default null,
  p_format text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;
  if length(v_name) < 2 then
    raise exception 'Nom trop court' using errcode = 'invalid_parameter_value';
  end if;
  v_slug := regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if v_slug = '' then v_slug := 'espace'; end if;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  if p_kind = 'org' then
    insert into public.organizations (name, slug, kind, city, owner_id)
    values (v_name, v_slug, coalesce(nullif(p_subkind, ''), 'club')::public.org_kind_t, nullif(btrim(coalesce(p_city, '')), ''), v_uid)
    returning id into v_id;
    insert into public.org_members (org_id, profile_id, role) values (v_id, v_uid, 'owner') on conflict do nothing;
  elsif p_kind = 'team' then
    if p_org_id is not null and not (public.is_org_admin(p_org_id) or (public.is_super_admin() and public.admin_mode_active())) then
      raise exception 'Droits insuffisants sur l''organisation' using errcode = 'insufficient_privilege';
    end if;
    insert into public.teams (name, kind, org_id, created_by)
    values (v_name, coalesce(nullif(p_subkind, ''), 'club')::public.team_kind_t, p_org_id, v_uid)
    returning id into v_id;
    insert into public.team_members (team_id, profile_id, roles) values (v_id, v_uid, array['manager']) on conflict do nothing;
  elsif p_kind = 'competition' then
    if p_org_id is not null and not (public.is_org_admin(p_org_id) or (public.is_super_admin() and public.admin_mode_active())) then
      raise exception 'Droits insuffisants sur l''organisation' using errcode = 'insufficient_privilege';
    end if;
    insert into public.competitions (name, slug, kind, org_id, format, created_by)
    values (v_name, v_slug, coalesce(nullif(p_subkind, ''), 'tournament'), p_org_id, nullif(btrim(coalesce(p_format, '')), ''), v_uid)
    returning id into v_id;
    insert into public.competition_staff (competition_id, profile_id, role) values (v_id, v_uid, 'organizer') on conflict do nothing;
  else
    raise exception 'Type d''espace inconnu : %', p_kind using errcode = 'invalid_parameter_value';
  end if;

  return v_id;
end $$;
revoke all on function public.create_space(text, text, text, text, uuid, text) from public, anon;
grant execute on function public.create_space(text, text, text, text, uuid, text) to authenticated;
