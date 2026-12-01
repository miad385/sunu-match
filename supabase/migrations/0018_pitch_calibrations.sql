-- C7 : E-034 (un job detect interrompu préserve l'aperçu) et D-21
-- (délimitation du terrain par enregistrement). Seule migration du cycle.
-- 0017 reste intacte : les deux fonctions sont remplacées, pas modifiées.

-- ─── a) E-034 : l'expiration ne touche l'enregistrement que pour 'ingest' ───
-- Un job 'detect' interrompu laisse l'enregistrement à 'ready' : l'aperçu
-- existe et doit rester visible. Seul le job passe en 'failed'.
create or replace function public.expire_stale_jobs()
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  with stale as (
    update public.jobs
       set status = 'failed',
           error = 'Analyse interrompue : le worker s''est arrêté',
           locked_until = null,
           finished_at = now()
     where status = 'running'
       and locked_until is not null
       and locked_until < now()
    returning id, recording_id, type
  ), failed_recordings as (
    update public.recordings r
       set status = 'failed'
      from stale s
     where r.id = s.recording_id
       and s.type = 'ingest'        -- l'aperçu n'existe pas encore : tout est perdu
       and r.status <> 'failed'
  )
  select count(*) into v_count from stale;  -- nombre de JOBS expirés
  return v_count;
end $$;
-- Les grants de 0017 sont conservés par create or replace (service_role only).

-- ─── a) E-034 : retry_analysis relance le TYPE qui a échoué ───
-- Enregistrement 'failed' : l'ingestion est refaite (comportement C6).
-- Job 'detect' en échec avec aperçu présent : la détection seule est relancée.
create or replace function public.retry_analysis(p_recording_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_match uuid;
  v_status text;
  v_proxy text;
  v_job bigint;
begin
  select match_id, status, proxy_uri into v_match, v_status, v_proxy
    from public.recordings where id = p_recording_id;
  if not found then
    raise exception 'Enregistrement introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if not public.can_write_match(v_match) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  -- Cas 1 : l'ingestion a échoué (l'enregistrement est 'failed') — on la refait.
  if v_status = 'failed' then
    update public.recordings set status = 'uploaded' where id = p_recording_id;
    insert into public.jobs (match_id, recording_id, type, max_attempts)
    values (v_match, p_recording_id, 'ingest', 1)
    returning id into v_job;
    return v_job;
  end if;

  -- Cas 2 : la détection a échoué mais l'aperçu existe — on ne relance qu'elle.
  if v_proxy is not null and exists (
    select 1 from public.jobs
     where recording_id = p_recording_id and type = 'detect' and status = 'failed'
  ) then
    if exists (
      select 1 from public.jobs
       where recording_id = p_recording_id and type = 'detect' and status in ('queued', 'running')
    ) then
      raise exception 'Une détection est déjà en file ou en cours'
        using errcode = 'invalid_parameter_value';
    end if;
    insert into public.jobs (match_id, recording_id, type, max_attempts)
    values (v_match, p_recording_id, 'detect', 1)
    returning id into v_job;
    return v_job;
  end if;

  raise exception 'L''enregistrement n''est pas en échec'
    using errcode = 'invalid_parameter_value';
end $$;
-- Grants de 0017 conservés : authenticated exécute, can_write_match décide.

-- ─── b) D-21 : délimitation du terrain par enregistrement ───
-- Polygone valide : tableau d'au moins 4 points [x, y], normalisés dans
-- [0, 1] (coordonnées relatives à l'image de référence, jamais de pixels).
create or replace function public.is_valid_pitch_polygon(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) >= 4
     and (select coalesce(bool_and(
            jsonb_typeof(pt) = 'array'
            and jsonb_array_length(pt) = 2
            and jsonb_typeof(pt -> 0) = 'number'
            and jsonb_typeof(pt -> 1) = 'number'
            and (pt ->> 0)::float8 between 0 and 1
            and (pt ->> 1)::float8 between 0 and 1
          ), false)
          from jsonb_array_elements(p) as pt)
$$;

create table public.pitch_calibrations (
  recording_id uuid primary key references public.recordings(id) on delete cascade,
  polygon jsonb not null check (public.is_valid_pitch_polygon(polygon)),
  reference_ms int not null check (reference_ms >= 0),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
comment on table public.pitch_calibrations is
  'D-21 : contour de l''aire de jeu visible, tracé par un responsable. '
  'Seules les personnes dont les pieds sont dans ce contour comptent.';

alter table public.pitch_calibrations enable row level security;

create policy "pitch_calibrations lecture par l'équipe du match"
  on public.pitch_calibrations for select to authenticated
  using (exists (
    select 1 from public.recordings r
    where r.id = pitch_calibrations.recording_id
      and public.can_read_match(r.match_id)
  ));

create policy "pitch_calibrations écriture par les responsables du match"
  on public.pitch_calibrations for insert to authenticated
  with check (exists (
    select 1 from public.recordings r
    where r.id = pitch_calibrations.recording_id
      and public.can_write_match(r.match_id)
  ));

create policy "pitch_calibrations mise à jour par les responsables du match"
  on public.pitch_calibrations for update to authenticated
  using (exists (
    select 1 from public.recordings r
    where r.id = pitch_calibrations.recording_id
      and public.can_write_match(r.match_id)
  ))
  with check (exists (
    select 1 from public.recordings r
    where r.id = pitch_calibrations.recording_id
      and public.can_write_match(r.match_id)
  ));

create policy "pitch_calibrations suppression par les responsables du match"
  on public.pitch_calibrations for delete to authenticated
  using (exists (
    select 1 from public.recordings r
    where r.id = pitch_calibrations.recording_id
      and public.can_write_match(r.match_id)
  ));
