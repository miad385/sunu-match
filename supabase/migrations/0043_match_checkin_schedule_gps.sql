-- Lot 2C : heure de check-in, coordonnées GPS des 4 coins de terrain,
-- liste des membres d'un groupe/équipe pour la composition de match,
-- et modification complète d'un match avant le début de la captation avec alertes.

-- 1. Heure du check-in sur matches + 4 coins GPS exacts sur venue_fields.
alter table public.matches
  add column if not exists checkin_at timestamptz;

alter table public.venue_fields
  add column if not exists corners_gps jsonb;

-- 2. Mettre à jour save_venue_map pour persister aussi field->'corners_gps' (Lot 2D).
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
  insert into public.venue_fields(venue_id,length_m,width_m,marking_template,is_estimated,custom_lines,corners_gps)
    values(
      v_id,
      (field->>'length_m')::numeric,
      (field->>'width_m')::numeric,
      field->>'marking_template',
      (field->>'is_estimated')::boolean,
      field->'custom_lines',
      field->'corners_gps'
    ) returning id into fid;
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

-- 3. Lister les membres actifs d'un groupe ou d'une équipe pour composer un match.
create or replace function public.list_team_roster_for_match(p_team uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_res jsonb;
begin
  if auth.uid() is null or not (public.is_team_member(p_team) or public.can_manage_team(p_team)) then
    raise exception 'Accès refusé à l''effectif de ce groupe ou de cette équipe' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'profile_id', tm.profile_id,
    'display_name', coalesce(p.display_name, 'Joueur'),
    'shirt_number', coalesce(tm.shirt_number, p.preferred_shirt_number),
    'position', coalesce(tm.position, p.position),
    'roles', tm.roles
  ) order by coalesce(tm.shirt_number, 999), coalesce(p.display_name, '')), '[]'::jsonb)
  into v_res
  from public.team_members tm
  left join public.profiles p on p.id = tm.profile_id
  where tm.team_id = p_team and tm.status = 'active';
  return v_res;
end $$;
revoke all on function public.list_team_roster_for_match(uuid) from public, anon;
grant execute on function public.list_team_roster_for_match(uuid) to authenticated;

-- 4. Modifier librement un match tant que la captation n'a pas commencé + notifier les participants.
create or replace function public.update_match_details(
  p_match uuid,
  p_kickoff_at timestamptz default null,
  p_checkin_at timestamptz default null,
  p_format public.match_format_t default null,
  p_halves int default null,
  p_half_minutes int default null,
  p_venue_id uuid default null,
  p_venue_pitch_id uuid default null,
  p_team_a_label text default null,
  p_team_b_label text default null,
  p_team_a_color text default null,
  p_team_b_color text default null,
  p_notify_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_has_rec boolean;
  v_changes text[] := '{}'::text[];
  v_recipient uuid;
  v_summary text;
begin
  if not public.can_write_match(p_match) then
    raise exception 'Droits insuffisants pour modifier ce match' using errcode = 'insufficient_privilege';
  end if;

  select status into v_status from public.matches where id = p_match and deleted_at is null for update;
  if not found then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;

  select exists (
    select 1 from public.recordings r
    where r.match_id = p_match and r.status in ('recording', 'uploaded', 'processing', 'ready')
  ) into v_has_rec;

  if v_status <> 'draft' or v_has_rec then
    raise exception 'Le match ne peut plus être modifié une fois l''enregistrement démarré'
      using errcode = 'check_violation';
  end if;

  if p_kickoff_at is not null then v_changes := array_append(v_changes, 'heure de coup d''envoi'); end if;
  if p_checkin_at is not null then v_changes := array_append(v_changes, 'heure de check-in'); end if;
  if p_format is not null then v_changes := array_append(v_changes, 'format ' || p_format::text); end if;
  if p_venue_id is not null or p_venue_pitch_id is not null then v_changes := array_append(v_changes, 'terrain'); end if;

  update public.matches
  set kickoff_at = coalesce(p_kickoff_at, kickoff_at),
      checkin_at = coalesce(p_checkin_at, checkin_at),
      format = coalesce(p_format, format),
      halves = coalesce(p_halves, halves),
      half_minutes = coalesce(p_half_minutes, half_minutes),
      venue_id = coalesce(p_venue_id, venue_id),
      venue_pitch_id = coalesce(p_venue_pitch_id, venue_pitch_id)
  where id = p_match;

  if nullif(btrim(coalesce(p_team_a_label, '')), '') is not null or p_team_a_color is not null then
    update public.match_teams
    set label = coalesce(nullif(btrim(p_team_a_label), ''), label),
        color = coalesce(p_team_a_color, color)
    where match_id = p_match and side = 'A';
  end if;

  if nullif(btrim(coalesce(p_team_b_label, '')), '') is not null or p_team_b_color is not null then
    update public.match_teams
    set label = coalesce(nullif(btrim(p_team_b_label), ''), label),
        color = coalesce(p_team_b_color, color)
    where match_id = p_match and side = 'B';
  end if;

  v_summary := coalesce(
    nullif(btrim(coalesce(p_notify_note, '')), ''),
    case when array_length(v_changes, 1) > 0
         then 'Mis à jour : ' || array_to_string(v_changes, ', ') || '.'
         else 'Les informations du match ont été mises à jour.' end
  );

  for v_recipient in
    select distinct pid from (
      select ml.profile_id as pid from public.match_lineups ml where ml.match_id = p_match and ml.profile_id is not null
      union
      select ms.profile_id as pid from public.match_staff ms where ms.match_id = p_match and ms.profile_id is not null
      union
      select tm.profile_id as pid
      from public.match_teams mt
      join public.team_members tm on tm.team_id = mt.team_id and tm.status = 'active'
      where mt.match_id = p_match and mt.team_id is not null
    ) s
    where pid is not null and pid <> auth.uid()
  loop
    perform public.notify(
      v_recipient,
      'match_updated',
      'Match mis à jour',
      v_summary,
      '/match/' || p_match::text
    );
  end loop;
end $$;
revoke all on function public.update_match_details(uuid, timestamptz, timestamptz, public.match_format_t, int, int, uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.update_match_details(uuid, timestamptz, timestamptz, public.match_format_t, int, int, uuid, uuid, text, text, text, text, text) to authenticated;
