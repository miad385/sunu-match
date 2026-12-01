-- C5 : une ingestion active par enregistrement, sur la file existante.
create unique index jobs_one_active_ingest_per_recording
  on public.jobs (recording_id, type)
  where type = 'ingest' and recording_id is not null and status in ('queued', 'running');

-- Les vignettes et les pics suivent exactement la même RLS que le proxy.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime
  from unnest(allowed_mime_types || array['image/jpeg', 'application/json']) as m(mime)
  order by mime
)
where id = 'proxies' and allowed_mime_types is not null;

create or replace function public.enqueue_job(
  p_match_id uuid,
  p_type public.job_type_t,
  p_recording_id uuid default null,
  p_payload jsonb default '{}'::jsonb,
  p_priority int default 5
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_status text;
  v_max_attempts int := 3;
begin
  if not public.can_write_match(p_match_id) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  if p_type = 'ingest' then
    select status into v_status from public.recordings
    where id = p_recording_id and match_id = p_match_id
    for update;
    if not found then
      raise exception 'Enregistrement absent de ce match' using errcode = 'invalid_parameter_value';
    end if;

    -- Une réponse réseau perdue après la prise ou la fin du job peut être rejouée.
    if v_status in ('ingesting', 'ready', 'failed') then
      select id into v_id from public.jobs
      where recording_id = p_recording_id and type = 'ingest'
      order by id desc limit 1;
      if found then return v_id; end if;
    end if;

    if v_status <> 'uploaded'
       or not exists (select 1 from public.recording_segments where recording_id = p_recording_id)
       or exists (
         select 1 from public.recording_segments
         where recording_id = p_recording_id and (not uploaded or uri is null)
       ) then
      raise exception 'Attends la fin de l’envoi des segments' using errcode = 'invalid_parameter_value';
    end if;
    -- Un nouvel essai doit être déclenché explicitement après un échec C5.
    v_max_attempts := 1;
  end if;

  insert into public.jobs (match_id, recording_id, type, payload, priority, max_attempts)
  values (p_match_id, p_recording_id, p_type, p_payload, p_priority, v_max_attempts)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.claim_next_job(
  p_provider text default 'modal',
  p_lease_seconds int default 1800
) returns public.jobs language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select jobs.* into j
  from public.jobs
  where status = 'queued'
    and (locked_until is null or locked_until < now())
    and attempts < max_attempts
    and (
      p_provider is distinct from 'local'
      or (type = 'ingest' and exists (
        select 1 from public.recordings r
        where r.id = jobs.recording_id and r.match_id = jobs.match_id and r.status = 'uploaded'
      ))
    )
  order by priority desc, queued_at
  limit 1
  for update skip locked;

  if not found then return null; end if;

  update public.jobs
     set status = 'running',
         attempts = attempts + 1,
         started_at = coalesce(started_at, now()),
         provider = p_provider,
         locked_until = now() + make_interval(secs => p_lease_seconds)
   where id = j.id
  returning * into j;
  return j;
end $$;

revoke all on function public.claim_next_job(text, int) from public, anon, authenticated;
