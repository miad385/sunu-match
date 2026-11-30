-- =====================================================================
-- SUNU MATCH / eAfrica Vision — 0001_init
-- Schéma initial : identité, équipes, compétitions, matchs, captation,
-- file de travaux, résultats d'analyse, médias, comptes et conformité.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Énumérations ----------
create type sport_t          as enum ('football','futsal','basket','handball','rugby','efootball','other');
create type match_format_t   as enum ('11v11','9v9','8v8','7v7','6v6','5v5','4v4','3v3','2v2','1v1','other');
create type pitch_marking_t  as enum ('full','half','small','none');
create type team_kind_t      as enum ('fixed','adhoc');
create type org_kind_t       as enum ('club','organization','school','academy','federation','other');
create type visibility_t     as enum ('private','team','org','link','public');
create type rec_source_t     as enum ('phone_app','phone_upload','action_cam','panoramic','veo','drone','rtmp','screen_capture');
create type rec_position_t   as enum ('sideline_center','sideline_offset','behind_goal','corner','elevated','handheld','unknown');
create type job_type_t       as enum ('ingest','calibrate','detect','track','identify','events','stats','render','live','export','purge');
create type job_status_t     as enum ('queued','running','done','failed','cancelled');
create type event_t          as enum ('goal','shot','shot_on_target','save','pass','pass_failed','cross','header','drive',
                                      'tackle','interception','block','foul','card_yellow','card_red','throw_in','corner',
                                      'offside_hint','free_kick','penalty','out','kickoff','half_start','half_end','sub');
create type src_quality_t    as enum ('auto','assisted','validated','manual');
create type consent_kind_t   as enum ('image_rights','minor_guardian','appearance_embedding','marketing');

-- ---------- Minorité : fonction, et non colonne générée ----------
-- now() n'est pas immutable : une colonne générée serait refusée par Postgres.
create or replace function public.is_minor(p_birth_year int)
returns boolean language sql immutable as $$
  select p_birth_year is not null
     and p_birth_year > (extract(year from current_date)::int - 18)
$$;

-- ---------- Identité ----------
create table public.profiles (
  id             uuid primary key references auth.users on delete cascade,
  display_name   text not null,
  handle         text unique,
  phone          text,
  country        text default 'SN',
  avatar_url     text,
  birth_year     int check (birth_year is null or (birth_year > 1920 and birth_year <= extract(year from current_date)::int)),
  preferred_foot text check (preferred_foot in ('left','right','both')),
  position       text,
  created_at     timestamptz not null default now()
);

create table public.organizations (
  id        uuid primary key default gen_random_uuid(),
  kind      org_kind_t not null default 'club',
  name      text not null,
  slug      text unique not null,
  logo_url  text,
  city      text,
  country   text default 'SN',
  owner_id  uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.org_members (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role       text not null default 'member' check (role in ('owner','admin','coach','analyst','member')),
  created_at timestamptz not null default now(),
  primary key (org_id, profile_id)
);

create table public.teams (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations(id) on delete set null,
  name       text not null,
  kind       team_kind_t not null default 'adhoc',
  colors     jsonb not null default '{"primary":"#000000","secondary":"#ffffff","gk":"#ffcc00"}'::jsonb,
  logo_url   text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id      uuid not null references public.teams(id) on delete cascade,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  shirt_number int check (shirt_number between 1 and 99),
  position     text,
  status       text not null default 'active' check (status in ('active','inactive')),
  primary key (team_id, profile_id)
);

-- ---------- Lieu et géométrie ----------
create table public.pitch_profiles (
  id          uuid primary key default gen_random_uuid(),
  label       text,
  length_m    numeric(5,2) not null default 105 check (length_m between 10 and 130),
  width_m     numeric(5,2) not null default 68  check (width_m between 5 and 100),
  marking     pitch_marking_t not null default 'full',
  surface     text not null default 'grass' check (surface in ('grass','artificial','sand','dirt','concrete','indoor','other')),
  goal_w_m    numeric(4,2) not null default 7.32,
  goal_h_m    numeric(4,2) not null default 2.44,
  is_estimated boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.venues (
  id   uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  lat  numeric(9,6),
  lon  numeric(9,6),
  default_pitch_profile uuid references public.pitch_profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------- Compétition et match ----------
create table public.competitions (
  id        uuid primary key default gen_random_uuid(),
  org_id    uuid references public.organizations(id) on delete cascade,
  name      text not null,
  slug      text unique,
  sport     sport_t not null default 'football',
  format    text,
  season    text,
  branding  jsonb not null default '{}'::jsonb,
  visibility visibility_t not null default 'public',
  created_at timestamptz not null default now()
);

create table public.matches (
  id               uuid primary key default gen_random_uuid(),
  competition_id   uuid references public.competitions(id) on delete set null,
  venue_id         uuid references public.venues(id) on delete set null,
  pitch_profile_id uuid references public.pitch_profiles(id) on delete set null,
  sport            sport_t not null default 'football',
  format           match_format_t not null default '11v11',
  pipeline_profile text not null default 'football_v1',
  kickoff_at       timestamptz,
  halves           int not null default 2 check (halves between 1 and 4),
  half_minutes     int not null default 45 check (half_minutes between 1 and 60),
  status           text not null default 'draft'
                   check (status in ('draft','recording','uploaded','processing','ready','failed','archived')),
  score_a          int not null default 0 check (score_a >= 0),
  score_b          int not null default 0 check (score_b >= 0),
  score_source     src_quality_t not null default 'auto',
  visibility       visibility_t not null default 'link',
  join_code        text unique,
  owner_id         uuid references public.profiles(id) on delete set null,
  owner_org_id     uuid references public.organizations(id) on delete set null,
  confidence       numeric(3,2) check (confidence is null or confidence between 0 and 1),
  created_at       timestamptz not null default now()
);
create index matches_owner_idx on public.matches (owner_id, created_at desc);
create index matches_competition_idx on public.matches (competition_id, kickoff_at);
create index matches_status_idx on public.matches (status) where status <> 'archived';

create table public.match_teams (
  id       uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  side     char(1) not null check (side in ('A','B')),
  team_id  uuid references public.teams(id) on delete set null,
  label    text not null,
  color    text,
  score    int not null default 0 check (score >= 0),
  unique (match_id, side)
);

create table public.match_lineups (
  id            uuid primary key default gen_random_uuid(),
  match_id      uuid not null references public.matches(id) on delete cascade,
  match_team_id uuid not null references public.match_teams(id) on delete cascade,
  profile_id    uuid references public.profiles(id) on delete set null,
  guest_name    text,
  shirt_number  int check (shirt_number between 1 and 99),
  role          text not null default 'player' check (role in ('player','gk','coach','referee','staff')),
  minute_in     int not null default 0,
  minute_out    int,
  constraint lineup_identified check (profile_id is not null or guest_name is not null)
);
create index match_lineups_match_idx on public.match_lineups (match_id);
create index match_lineups_profile_idx on public.match_lineups (profile_id) where profile_id is not null;

-- ---------- Captation ----------
create table public.recordings (
  id          uuid primary key default gen_random_uuid(),
  match_id    uuid not null references public.matches(id) on delete cascade,
  source      rec_source_t not null default 'phone_app',
  position    rec_position_t not null default 'unknown',
  device_label text,
  width       int,
  height      int,
  fps         numeric(5,2),
  started_at  timestamptz,
  duration_ms bigint,
  offset_ms   bigint not null default 0,
  master_uri  text,
  proxy_uri   text,
  hls_uri     text,
  bytes       bigint,
  status      text not null default 'pending'
              check (status in ('pending','uploading','uploaded','ingesting','ready','failed')),
  created_at  timestamptz not null default now()
);
create index recordings_match_idx on public.recordings (match_id);

create table public.recording_segments (
  id           uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.recordings(id) on delete cascade,
  idx          int not null,
  uri          text,
  bytes        bigint,
  started_at   timestamptz,
  duration_ms  int,
  checksum     text,
  uploaded     boolean not null default false,
  unique (recording_id, idx)
);

create table public.calibrations (
  id           uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.recordings(id) on delete cascade,
  frame_idx    int not null,
  homography   double precision[] not null,
  keypoints    jsonb,
  method       src_quality_t not null default 'auto',
  confidence   numeric(3,2),
  created_at   timestamptz not null default now(),
  unique (recording_id, frame_idx),
  constraint homography_is_3x3 check (array_length(homography, 1) = 9)
);

-- ---------- File de travaux ----------
create table public.jobs (
  id            bigserial primary key,
  match_id      uuid references public.matches(id) on delete cascade,
  recording_id  uuid references public.recordings(id) on delete cascade,
  type          job_type_t not null,
  status        job_status_t not null default 'queued',
  priority      int not null default 5,
  payload       jsonb not null default '{}'::jsonb,
  provider      text,
  attempts      int not null default 0,
  max_attempts  int not null default 3,
  cost_cents    numeric(10,4) not null default 0,
  gpu_seconds   numeric(10,2) not null default 0,
  error         text,
  locked_until  timestamptz,
  queued_at     timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);
create index jobs_queue_idx on public.jobs (status, priority desc, queued_at);
create index jobs_match_idx on public.jobs (match_id);

-- ---------- Résultats d'analyse ----------
-- Le tracking brut vit en Parquet dans l'object storage, jamais ici.
create table public.tracking_artifacts (
  id           uuid primary key default gen_random_uuid(),
  match_id     uuid not null references public.matches(id) on delete cascade,
  recording_id uuid references public.recordings(id) on delete cascade,
  kind         text not null check (kind in ('tracks_parquet','ball_parquet','homography_parquet','events_raw')),
  uri          text not null,
  rows         bigint,
  bytes        bigint,
  created_at   timestamptz not null default now()
);

create table public.player_identities (
  id           uuid primary key default gen_random_uuid(),
  match_id     uuid not null references public.matches(id) on delete cascade,
  track_id     int not null,
  side         char(1) check (side in ('A','B')),
  shirt_number int,
  lineup_id    uuid references public.match_lineups(id) on delete set null,
  method       src_quality_t not null default 'auto',
  confidence   numeric(3,2),
  unique (match_id, track_id)
);

create table public.events (
  id           bigserial primary key,
  match_id     uuid not null references public.matches(id) on delete cascade,
  t_ms         bigint not null,
  half         int not null default 1,
  type         event_t not null,
  side         char(1) check (side in ('A','B')),
  lineup_id    uuid references public.match_lineups(id) on delete set null,
  track_id     int,
  x_m          numeric(6,2),
  y_m          numeric(6,2),
  end_x_m      numeric(6,2),
  end_y_m      numeric(6,2),
  outcome      text,
  xg           numeric(4,3),
  confidence   numeric(3,2),
  source       src_quality_t not null default 'auto',
  validated_by uuid references public.profiles(id) on delete set null,
  meta         jsonb not null default '{}'::jsonb
);
create index events_match_time_idx on public.events (match_id, t_ms);
create index events_match_type_idx on public.events (match_id, type);

create table public.possession_segments (
  id        bigserial primary key,
  match_id  uuid not null references public.matches(id) on delete cascade,
  start_ms  bigint not null,
  end_ms    bigint not null,
  side      char(1) check (side in ('A','B')),
  lineup_id uuid references public.match_lineups(id) on delete set null,
  confidence numeric(3,2)
);
create index possession_match_idx on public.possession_segments (match_id, start_ms);

create table public.player_match_stats (
  match_id      uuid not null references public.matches(id) on delete cascade,
  lineup_id     uuid not null references public.match_lineups(id) on delete cascade,
  minutes       numeric(5,1),
  distance_m    numeric(8,1),
  sprints       int,
  top_speed_kmh numeric(4,1),
  touches       int,
  passes        int,
  passes_ok     int,
  key_passes    int,
  shots         int,
  shots_on      int,
  goals         int,
  assists       int,
  duels         int,
  duels_won     int,
  tackles       int,
  interceptions int,
  fouls         int,
  possession_s  numeric(7,1),
  avg_x_m       numeric(6,2),
  avg_y_m       numeric(6,2),
  heatmap_uri   text,
  rating        numeric(3,1),
  confidence    numeric(3,2),
  primary key (match_id, lineup_id)
);

create table public.match_stats (
  match_id    uuid primary key references public.matches(id) on delete cascade,
  possession_a numeric(4,1),
  possession_b numeric(4,1),
  passes_a    int,
  passes_b    int,
  pass_acc_a  numeric(4,1),
  pass_acc_b  numeric(4,1),
  shots_a     int,
  shots_b     int,
  xg_a        numeric(4,2),
  xg_b        numeric(4,2),
  formation_a text,
  formation_b text,
  pass_network_uri text,
  shotmap_uri text,
  intensity_uri text,
  confidence  numeric(3,2),
  computed_at timestamptz not null default now()
);

-- ---------- Médias produits ----------
create table public.clips (
  id          uuid primary key default gen_random_uuid(),
  match_id    uuid not null references public.matches(id) on delete cascade,
  kind        text not null check (kind in ('goal','shot','skill','save','highlights','full','player_reel','intro','teaser')),
  lineup_id   uuid references public.match_lineups(id) on delete set null,
  start_ms    bigint,
  end_ms      bigint,
  aspect      text not null default '16:9' check (aspect in ('16:9','9:16','1:1','4:5')),
  uri         text,
  thumb_uri   text,
  duration_ms int,
  template    text,
  status      text not null default 'pending' check (status in ('pending','rendering','ready','failed')),
  views       int not null default 0,
  created_at  timestamptz not null default now()
);
create index clips_match_idx on public.clips (match_id);
create index clips_lineup_idx on public.clips (lineup_id) where lineup_id is not null;

create table public.live_sessions (
  id        uuid primary key default gen_random_uuid(),
  match_id  uuid not null references public.matches(id) on delete cascade,
  cf_live_input_id text,
  whep_url  text,
  hls_url   text,
  status    text not null default 'idle' check (status in ('idle','live','ended','failed')),
  started_at timestamptz,
  ended_at  timestamptz,
  peak_viewers int not null default 0,
  minutes_delivered numeric(10,2) not null default 0
);

-- ---------- Comptes, crédits, conformité ----------
create table public.subscriptions (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid references public.profiles(id) on delete cascade,
  owner_org_id uuid references public.organizations(id) on delete cascade,
  plan         text not null default 'free'
               check (plan in ('free','player','team','club','competition','pro')),
  status       text not null default 'active' check (status in ('active','past_due','cancelled')),
  seats        int not null default 1,
  renews_at    timestamptz,
  provider     text,
  provider_ref text,
  constraint subscription_has_owner check (owner_id is not null or owner_org_id is not null)
);

create table public.credits_ledger (
  id           bigserial primary key,
  owner_id     uuid references public.profiles(id) on delete cascade,
  owner_org_id uuid references public.organizations(id) on delete cascade,
  delta        numeric(10,2) not null,
  reason       text not null,
  ref_match    uuid references public.matches(id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint ledger_has_owner check (owner_id is not null or owner_org_id is not null)
);
create index credits_owner_idx on public.credits_ledger (owner_id, created_at desc);

create table public.provider_keys (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid references public.profiles(id) on delete cascade,
  owner_org_id uuid references public.organizations(id) on delete cascade,
  provider     text not null,
  key_encrypted bytea not null,
  label        text,
  is_default   boolean not null default false,
  created_at   timestamptz not null default now()
);

create table public.consents (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  kind            consent_kind_t not null,
  granted         boolean not null,
  guardian_name   text,
  guardian_contact text,
  evidence_uri    text,
  granted_at      timestamptz not null default now(),
  revoked_at      timestamptz,
  unique (profile_id, kind)
);

create table public.blur_requests (
  id         uuid primary key default gen_random_uuid(),
  match_id   uuid not null references public.matches(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  lineup_id  uuid references public.match_lineups(id) on delete cascade,
  status     text not null default 'queued' check (status in ('queued','processing','done','failed')),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id        bigserial primary key,
  actor     uuid,
  action    text not null,
  entity    text,
  entity_id text,
  meta      jsonb,
  created_at timestamptz not null default now()
);
