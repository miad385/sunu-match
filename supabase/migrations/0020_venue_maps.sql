-- ADR-006, D-28 et D-31. Repère local : x sur la largeur, y sur la longueur.
alter table public.venues add column verified boolean not null default false;
alter policy venues_select_all on public.venues to authenticated;
alter policy venues_insert_auth on public.venues with check (created_by = (select auth.uid()));
-- La vérification dépend d'un résultat du worker. Une carte saisie est proposée.
revoke insert, update on public.venues from public, anon, authenticated;
grant insert (id,name,city,lat,lon,default_pitch_profile,created_by),
      update (name,city,lat,lon,default_pitch_profile) on public.venues to authenticated;

create table public.venue_fields (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues on delete cascade,
  length_m numeric not null check (length_m between 10 and 130),
  width_m numeric not null check (width_m between 5 and 100),
  marking_template text not null check (marking_template in ('full_11','full_7','none','custom')),
  custom_lines jsonb check (jsonb_typeof(custom_lines) = 'array'),
  is_estimated boolean not null default true
);
create index on public.venue_fields(venue_id);
create table public.venue_pitches (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.venue_fields on delete cascade,
  name text not null check (length(trim(name)) > 0),
  polygon_m jsonb not null,
  goals jsonb not null default '[]',
  custom_lines jsonb check (jsonb_typeof(custom_lines) = 'array')
);
create index on public.venue_pitches(field_id);
create table public.venue_camera_spots (
  id uuid primary key default gen_random_uuid(),
  field_id uuid not null references public.venue_fields on delete cascade,
  name text not null check (length(trim(name)) > 0),
  x_m numeric not null check (x_m between -100 and 200),
  y_m numeric not null check (y_m between -100 and 230),
  height_m numeric not null default 1.6 check (height_m between 0.1 and 80)
);
create index on public.venue_camera_spots(field_id);
alter table public.matches
  add column venue_pitch_id uuid references public.venue_pitches on delete set null,
  add column camera_spot_id uuid references public.venue_camera_spots on delete set null;

create function public.map_point_valid(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'array' then jsonb_array_length(p) = 2
    and jsonb_typeof(p->0) = 'number' and jsonb_typeof(p->1) = 'number' else false end
$$;

create function public.check_rental_polygon() returns trigger
language plpgsql set search_path = '' as $$
declare
  f public.venue_fields%rowtype;
  p jsonb;
  q jsonb;
  edges lseg[] := '{}';
  edge lseg;
  i int;
  j int;
  n int;
  area numeric := 0;
begin
  select * into strict f from public.venue_fields where id=new.field_id;
  if jsonb_typeof(new.polygon_m) <> 'array' or jsonb_typeof(new.goals) <> 'array' then
    raise check_violation using message='Polygone et buts attendus';
  end if;
  n := jsonb_array_length(new.polygon_m);
  if n not between 4 and 100 or jsonb_array_length(new.goals) not in (0,2) then
    raise check_violation using message='Au moins quatre sommets et zéro ou deux buts';
  end if;
  for p in select value from jsonb_array_elements(new.polygon_m || new.goals) loop
    if not public.map_point_valid(p) or (p->>0)::numeric not between 0 and f.width_m
        or (p->>1)::numeric not between 0 and f.length_m then
      raise check_violation using message='Point invalide ou hors du terrain';
    end if;
  end loop;
  for i in 0..n-1 loop
    p := new.polygon_m->i; q := new.polygon_m->((i+1)%n);
    if p=q then raise check_violation using message='Sommets confondus'; end if;
    area := area + (p->>0)::numeric*(q->>1)::numeric - (p->>1)::numeric*(q->>0)::numeric;
    edge := lseg(point((p->>0)::float8,(p->>1)::float8),point((q->>0)::float8,(q->>1)::float8));
    for j in 1..i-1 loop
      if not (i=n-1 and j=1) and edge ?# edges[j] then
        raise check_violation using message='Le polygone se croise';
      end if;
    end loop;
    edges := array_append(edges,edge);
  end loop;
  if area=0 then raise check_violation using message='Polygone sans surface'; end if;
  return new;
end $$;
create trigger rental_polygon before insert or update on public.venue_pitches
for each row execute function public.check_rental_polygon();

create function public.check_match_map() returns trigger
language plpgsql set search_path = '' as $$
declare field uuid; venue uuid;
begin
  if new.venue_pitch_id is null then
    new.camera_spot_id := null;
    return new;
  end if;
  select f.id,f.venue_id into strict field,venue from public.venue_pitches p
    join public.venue_fields f on f.id=p.field_id where p.id=new.venue_pitch_id;
  if new.venue_id is not null and new.venue_id <> venue then
    raise check_violation using message='Terrain d’un autre complexe';
  end if;
  new.venue_id := venue;
  if new.camera_spot_id is not null and not exists (
    select 1 from public.venue_camera_spots s where s.id=new.camera_spot_id and s.field_id=field
  ) then raise check_violation using message='Poste d’un autre terrain'; end if;
  return new;
end $$;
create trigger match_map before insert or update of venue_id,venue_pitch_id,camera_spot_id on public.matches
for each row execute function public.check_match_map();

create table public.recording_calibrations (
  recording_id uuid primary key references public.recordings on delete cascade,
  method text not null check (method in ('auto','landmarks','fallback')),
  landmarks jsonb not null default '[]' check (jsonb_typeof(landmarks)='array' and jsonb_array_length(landmarks)<=16),
  reference_ms int not null default 0 check (reference_ms>=0),
  quality jsonb not null default '{}' check (jsonb_typeof(quality)='object'),
  created_by uuid default auth.uid() references public.profiles on delete set null
);
create function public.check_recording_landmarks() returns trigger
language plpgsql set search_path = '' as $$
declare spot uuid; p jsonb; axes text; collinear boolean;
begin
  if new.method='landmarks' then
    select m.camera_spot_id into spot from public.matches m join public.recordings r on r.match_id=m.id
      where r.id=new.recording_id;
    if jsonb_array_length(new.landmarks) < (case when spot is null then 4 else 3 end) then
      raise check_violation using message='Nombre de repères insuffisant (D-31)';
    end if;
  end if;
  for p in select value from jsonb_array_elements(new.landmarks) loop
    if not public.map_point_valid(p->'image') or not public.map_point_valid(p->'ground') then
      raise check_violation using message='Couple image et terrain invalide';
    end if;
  end loop;
  if new.method='landmarks' and spot is null then
    foreach axes in array array['ground','image'] loop
      select exists (
        select 1 from jsonb_array_elements(new.landmarks) with ordinality a(pt,i)
        join jsonb_array_elements(new.landmarks) with ordinality b(pt,i) on b.i>a.i
        join jsonb_array_elements(new.landmarks) with ordinality c(pt,i) on c.i>b.i
        where abs(((b.pt->axes->>0)::numeric-(a.pt->axes->>0)::numeric)
                 *((c.pt->axes->>1)::numeric-(a.pt->axes->>1)::numeric)
                - ((c.pt->axes->>0)::numeric-(a.pt->axes->>0)::numeric)
                 *((b.pt->axes->>1)::numeric-(a.pt->axes->>1)::numeric)) < 0.00000001
      ) into collinear;
      if collinear then raise check_violation using message='Trois repères alignés (D-31)'; end if;
    end loop;
  end if;
  return new;
end $$;
create trigger recording_landmarks before insert or update on public.recording_calibrations
for each row execute function public.check_recording_landmarks();

-- Le rôle plateforme ne permet une écriture administrative qu'en mode admin actif.
create function public.can_edit_venue(v uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists(select 1 from public.venues where id=v and created_by=(select auth.uid()))
    or (public.admin_mode_active() and public.has_role('platform',null,array['super_admin']))
$$;
alter table public.venue_fields enable row level security;
alter table public.venue_pitches enable row level security;
alter table public.venue_camera_spots enable row level security;
alter table public.recording_calibrations enable row level security;
create policy map_fields_read on public.venue_fields for select to authenticated using (true);
create policy map_fields_write on public.venue_fields for all to authenticated
  using (public.can_edit_venue(venue_id)) with check (public.can_edit_venue(venue_id));
do $$
declare t text; predicate text := 'exists(select 1 from public.venue_fields f where f.id=field_id and public.can_edit_venue(f.venue_id))';
begin
  foreach t in array array['venue_pitches','venue_camera_spots'] loop
    execute format('create policy map_read on public.%I for select to authenticated using (true)',t);
    execute format('create policy map_write on public.%I for all to authenticated using (%s) with check (%s)',t,predicate,predicate);
  end loop;
end $$;
create policy calibration_read on public.recording_calibrations for select to authenticated
  using (exists(select 1 from public.recordings r where r.id=recording_id and public.can_read_match(r.match_id)));
create policy calibration_write on public.recording_calibrations for all to authenticated
  using (exists(select 1 from public.recordings r where r.id=recording_id and public.can_write_match(r.match_id)))
  with check (created_by=(select auth.uid()) and exists(select 1 from public.recordings r where r.id=recording_id and public.can_write_match(r.match_id)));
grant select, insert, update, delete on public.venue_fields, public.venue_pitches, public.venue_camera_spots,
  public.recording_calibrations to authenticated, service_role;

-- La saisie tactile est publiée en une transaction. Les droits sont ceux de l'appelant.
create function public.save_venue_map(v_id uuid, v_name text, v_lat numeric, v_lon numeric,
  field jsonb, pitches jsonb, spots jsonb) returns uuid language plpgsql security invoker set search_path='' as $$
declare fid uuid; p jsonb;
begin
  if trim(v_name)='' or (v_lat is null) <> (v_lon is null) or v_lat not between -90 and 90
      or v_lon not between -180 and 180 or jsonb_array_length(pitches) not between 1 and 6 then
    raise check_violation using message='Complexe ou nombre de terrains invalide';
  end if;
  insert into public.venues(id,name,lat,lon,created_by) values(v_id,trim(v_name),v_lat,v_lon,auth.uid());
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
revoke all on function public.save_venue_map(uuid,text,numeric,numeric,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.save_venue_map(uuid,text,numeric,numeric,jsonb,jsonb,jsonb) to authenticated;

update storage.buckets set allowed_mime_types=array_append(allowed_mime_types,'application/json')
where id='segments' and allowed_mime_types is not null and not ('application/json'=any(allowed_mime_types));
