-- Lot 2A : format 10v10, séparation Groupe (adhoc) vs Équipe fixe (fixed),
-- gouvernance Manager / Capitaine, logos, adversaires externes avec historique,
-- et terrains enrichis (lien Google Maps + photo panoramique optionnelle).

-- 1. Ajouter le format 10v10 à l'énumération match_format_t.
alter type public.match_format_t add value if not exists '10v10';

-- 2. Colonnes optionnelles sur les complexes (lien Maps + photo panoramique du terrain).
alter table public.venues
  add column if not exists maps_url text,
  add column if not exists panorama_photo_url text;

-- 3. Adversaires externes (nommables sans invitation ou reliables plus tard à une équipe inscrite).
create table if not exists public.external_opponents (
  id uuid primary key default gen_random_uuid(),
  owner_team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 80),
  city text,
  primary_color text not null default '#3b82f6' check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  logo_url text,
  invite_email text,
  linked_team_id uuid references public.teams(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_external_opponents_owner_team
  on public.external_opponents(owner_team_id);

alter table public.match_teams
  add column if not exists external_opponent_id uuid references public.external_opponents(id) on delete set null;

create index if not exists idx_match_teams_external_opponent
  on public.match_teams(external_opponent_id);

alter table public.external_opponents enable row level security;

-- 4. Fonction centrale de gestion d'un groupe ou d'une équipe :
-- Manager/Coach, OU Capitaine s'il n'existe aucun Manager actif dans le groupe/équipe,
-- OU créateur, OU admin de l'organisation, OU super admin en mode admin.
create or replace function public.can_manage_team(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    (public.is_super_admin() and public.admin_mode_active())
    or exists (
      select 1 from public.teams t
      where t.id = p_team
        and t.deleted_at is null
        and (
          t.created_by = auth.uid()
          or (t.org_id is not null and public.is_org_admin(t.org_id))
        )
    )
    or exists (
      select 1 from public.team_members tm
      where tm.team_id = p_team
        and tm.profile_id = auth.uid()
        and tm.status = 'active'
        and (
          tm.roles && array['manager', 'coach']::text[]
          or (
            'captain' = any(tm.roles)
            and not exists (
              select 1 from public.team_members mgr
              where mgr.team_id = p_team
                and mgr.status = 'active'
                and 'manager' = any(mgr.roles)
            )
          )
        )
    )
  );
$$;
revoke all on function public.can_manage_team(uuid) from public, anon;
grant execute on function public.can_manage_team(uuid) to authenticated;

drop policy if exists external_opponents_select on public.external_opponents;
create policy external_opponents_select on public.external_opponents
  for select to authenticated
  using (
    public.is_team_member(owner_team_id)
    or public.can_manage_team(owner_team_id)
  );

drop policy if exists external_opponents_write on public.external_opponents;
create policy external_opponents_write on public.external_opponents
  for all to authenticated
  using (public.can_manage_team(owner_team_id))
  with check (public.can_manage_team(owner_team_id));

-- 5. Corriger create_space (ancien défaut 'club' invalide pour team_kind_t) et supporter 'group' -> 'adhoc'.
create or replace function public.create_space(
  p_kind text,
  p_name text,
  p_subkind text default null,
  p_city text default null,
  p_org_id uuid default null,
  p_format text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text;
  v_id uuid;
  v_team_kind public.team_kind_t;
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
  elsif p_kind in ('team', 'group') then
    if p_org_id is not null and not (public.is_org_admin(p_org_id) or (public.is_super_admin() and public.admin_mode_active())) then
      raise exception 'Droits insuffisants sur l''organisation' using errcode = 'insufficient_privilege';
    end if;
    if p_kind = 'group' or coalesce(p_subkind, '') in ('group', 'adhoc') then
      v_team_kind := 'adhoc';
    else
      v_team_kind := 'fixed';
    end if;
    insert into public.teams (name, kind, org_id, created_by)
    values (v_name, v_team_kind, p_org_id, v_uid)
    returning id into v_id;
    insert into public.team_members (team_id, profile_id, roles)
    values (v_id, v_uid, array['manager', 'captain']) on conflict do nothing;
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

-- 6. Attribution multi-rôles (co-admin/manager, capitaine, coach, staff, filmeur) sur un groupe ou une équipe.
create or replace function public.update_team_member_roles(
  p_team uuid,
  p_profile uuid,
  p_roles text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text[];
begin
  if not public.can_manage_team(p_team) then
    raise exception 'Seul un manager (ou le capitaine en l''absence de manager) peut modifier les rôles'
      using errcode = 'insufficient_privilege';
  end if;
  select coalesce(array_agg(distinct r), '{}'::text[]) into v_clean
  from unnest(coalesce(p_roles, '{}'::text[])) as r
  where r = any(array['manager', 'captain', 'coach', 'staff', 'camera']);

  update public.team_members
  set roles = v_clean
  where team_id = p_team and profile_id = p_profile;

  if not found then
    raise exception 'Membre introuvable dans cette équipe ou ce groupe' using errcode = 'no_data_found';
  end if;
end $$;
revoke all on function public.update_team_member_roles(uuid, uuid, text[]) from public, anon;
grant execute on function public.update_team_member_roles(uuid, uuid, text[]) to authenticated;

-- 7. Identité visuelle (nom, type Groupe/Équipe fixe, logo, couleurs).
create or replace function public.update_team_branding(
  p_team uuid,
  p_name text default null,
  p_kind public.team_kind_t default null,
  p_logo_url text default null,
  p_colors jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_team(p_team) then
    raise exception 'Droits insuffisants pour modifier ce groupe ou cette équipe'
      using errcode = 'insufficient_privilege';
  end if;
  update public.teams
  set name = coalesce(nullif(btrim(p_name), ''), name),
      kind = coalesce(p_kind, kind),
      logo_url = case when p_logo_url is null then logo_url else nullif(btrim(p_logo_url), '') end,
      colors = coalesce(p_colors, colors)
  where id = p_team and deleted_at is null;
end $$;
revoke all on function public.update_team_branding(uuid, text, public.team_kind_t, text, jsonb) from public, anon;
grant execute on function public.update_team_branding(uuid, text, public.team_kind_t, text, jsonb) to authenticated;

-- 8. Historique contre les adversaires (externes nommés ou équipes inscrites).
create or replace function public.opponent_history(p_team uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if not (public.is_team_member(p_team) or public.can_manage_team(p_team)) then
    raise exception 'Accès refusé à l''historique de cette équipe' using errcode = 'insufficient_privilege';
  end if;

  with my_matches as (
    select
      m.id as match_id,
      m.status,
      m.kickoff_at,
      mt_me.side as my_side,
      case when mt_me.side = 'A' then m.score_a else m.score_b end as goals_for,
      case when mt_me.side = 'A' then m.score_b else m.score_a end as goals_against,
      mt_opp.external_opponent_id,
      mt_opp.team_id as opp_team_id,
      coalesce(eo.name, t_opp.name, mt_opp.label) as opp_name,
      coalesce(eo.logo_url, t_opp.logo_url) as opp_logo,
      coalesce(eo.primary_color, mt_opp.color, '#3b82f6') as opp_color,
      (mt_opp.team_id is not null or eo.linked_team_id is not null) as on_platform
    from public.match_teams mt_me
    join public.matches m on m.id = mt_me.match_id and m.deleted_at is null
    join public.match_teams mt_opp on mt_opp.match_id = m.id and mt_opp.side <> mt_me.side
    left join public.external_opponents eo on eo.id = mt_opp.external_opponent_id
    left join public.teams t_opp on t_opp.id = coalesce(mt_opp.team_id, eo.linked_team_id)
    where mt_me.team_id = p_team
  ),
  grouped as (
    select
      coalesce(external_opponent_id::text, opp_team_id::text, lower(opp_name)) as opp_key,
      max(external_opponent_id::text) as external_opponent_id,
      max(opp_team_id::text) as opp_team_id,
      max(opp_name) as name,
      max(opp_logo) as logo_url,
      max(opp_color) as color,
      bool_or(on_platform) as on_platform,
      count(*) as played,
      count(*) filter (where goals_for > goals_against) as wins,
      count(*) filter (where goals_for = goals_against) as draws,
      count(*) filter (where goals_for < goals_against) as losses,
      coalesce(sum(goals_for), 0) as goals_for,
      coalesce(sum(goals_against), 0) as goals_against,
      max(kickoff_at) as last_match_at
    from my_matches
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'opp_key', opp_key,
    'external_opponent_id', external_opponent_id,
    'opp_team_id', opp_team_id,
    'name', name,
    'logo_url', logo_url,
    'color', color,
    'on_platform', on_platform,
    'played', played,
    'wins', wins,
    'draws', draws,
    'losses', losses,
    'goals_for', goals_for,
    'goals_against', goals_against,
    'last_match_at', last_match_at
  ) order by played desc, last_match_at desc nulls last), '[]'::jsonb)
  into v_res
  from grouped;

  return v_res;
end $$;
revoke all on function public.opponent_history(uuid) from public, anon;
grant execute on function public.opponent_history(uuid) to authenticated;

-- 9. Enrichir my_club_match_presets avec kind/logo_url/join_code des équipes + external_opponents.
create or replace function public.my_club_match_presets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_orgs jsonb;
  v_teams jsonb;
  v_comps jsonb;
  v_opponents jsonb;
begin
  if v_uid is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'name', o.name,
    'kind', o.kind,
    'city', o.city,
    'logo_url', o.logo_url,
    'home_venue_id', o.home_venue_id,
    'home_pitch_id', o.home_pitch_id,
    'primary_color', o.primary_color,
    'secondary_color', o.secondary_color
  ) order by o.name), '[]'::jsonb)
  into v_orgs
  from public.organizations o
  join public.org_members om on om.org_id = o.id
  where om.profile_id = v_uid
    and o.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'kind', t.kind,
    'org_id', t.org_id,
    'logo_url', t.logo_url,
    'join_code', t.join_code,
    'colors', t.colors,
    'can_manage', public.can_manage_team(t.id)
  ) order by t.name), '[]'::jsonb)
  into v_teams
  from public.teams t
  where t.deleted_at is null
    and (
      t.created_by = v_uid
      or exists (select 1 from public.team_members tm where tm.team_id = t.id and tm.profile_id = v_uid)
      or (t.org_id is not null and public.is_org_member(t.org_id))
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', eo.id,
    'owner_team_id', eo.owner_team_id,
    'name', eo.name,
    'city', eo.city,
    'primary_color', eo.primary_color,
    'logo_url', eo.logo_url,
    'linked_team_id', eo.linked_team_id,
    'invite_email', eo.invite_email
  ) order by eo.name), '[]'::jsonb)
  into v_opponents
  from public.external_opponents eo
  where public.is_team_member(eo.owner_team_id)
     or public.can_manage_team(eo.owner_team_id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'name', c.name,
    'org_id', c.org_id,
    'format', c.format
  ) order by c.name), '[]'::jsonb)
  into v_comps
  from public.competitions c
  where c.deleted_at is null
    and (
      (c.org_id is not null and public.is_org_member(c.org_id))
      or exists (select 1 from public.competition_staff cs where cs.competition_id = c.id and cs.profile_id = v_uid)
    );

  return jsonb_build_object(
    'orgs', v_orgs,
    'teams', v_teams,
    'competitions', v_comps,
    'external_opponents', v_opponents
  );
end $$;

-- 10. Enrichir save_venue_map (rétrocompatible) avec lien Google Maps et photo panoramique optionnels.
drop function if exists public.save_venue_map(uuid, text, numeric, numeric, jsonb, jsonb, jsonb);
create or replace function public.save_venue_map(
  v_id uuid,
  v_name text,
  v_lat numeric,
  v_lon numeric,
  field jsonb,
  pitches jsonb,
  spots jsonb,
  v_maps_url text default null,
  v_panorama_photo_url text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare fid uuid; p jsonb;
begin
  if trim(v_name)='' or (v_lat is null) <> (v_lon is null) or v_lat not between -90 and 90
      or v_lon not between -180 and 180 or jsonb_array_length(pitches) not between 1 and 8 then
    raise check_violation using message='Complexe ou nombre de terrains invalide';
  end if;
  insert into public.venues(id,name,lat,lon,created_by,maps_url,panorama_photo_url)
    values(v_id,trim(v_name),v_lat,v_lon,auth.uid(),nullif(btrim(coalesce(v_maps_url,'')),''),nullif(btrim(coalesce(v_panorama_photo_url,'')),''))
  on conflict (id) do update
    set name = excluded.name,
        lat = excluded.lat,
        lon = excluded.lon,
        maps_url = coalesce(excluded.maps_url, public.venues.maps_url),
        panorama_photo_url = coalesce(excluded.panorama_photo_url, public.venues.panorama_photo_url);
  insert into public.venue_fields(venue_id,length_m,width_m,marking_template,is_estimated,custom_lines)
    values(v_id,(field->>'length_m')::numeric,(field->>'width_m')::numeric,field->>'marking_template',
    (field->>'is_estimated')::boolean,field->'custom_lines') returning id into fid;
  for p in select value from jsonb_array_elements(pitches) loop
    insert into public.venue_pitches(field_id,name,polygon_m,goals,custom_lines)
      values(fid,p->>'name',p->'polygon_m',p->'goals',p->'custom_lines');
  end loop;
  for p in select value from jsonb_array_elements(spots) loop
    insert into public.venue_camera_spots(field_id,name,x_m,y_m,height_m)
      values(fid,p->>'name',(p->>'x_m')::numeric,(p->>'y_m')::numeric,(p->>'height_m')::numeric);
  end loop;
  return v_id;
end $$;

-- 11. Buckets Storage pour logos (groupes/équipes/clubs) et photos panoramiques de terrain.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('team-logos', 'team-logos', true, 2097152, array['image/png','image/jpeg','image/webp','image/svg+xml']),
  ('venue-photos', 'venue-photos', true, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

drop policy if exists team_logos_public_read on storage.objects;
create policy team_logos_public_read on storage.objects
  for select to public using (bucket_id = 'team-logos');

drop policy if exists team_logos_auth_write on storage.objects;
create policy team_logos_auth_write on storage.objects
  for insert to authenticated
  with check (bucket_id = 'team-logos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists team_logos_auth_update on storage.objects;
create policy team_logos_auth_update on storage.objects
  for update to authenticated
  using (bucket_id = 'team-logos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists venue_photos_public_read on storage.objects;
create policy venue_photos_public_read on storage.objects
  for select to public using (bucket_id = 'venue-photos');

drop policy if exists venue_photos_auth_write on storage.objects;
create policy venue_photos_auth_write on storage.objects
  for insert to authenticated
  with check (bucket_id = 'venue-photos' and (storage.foldername(name))[1] = auth.uid()::text);
