-- Une décision de facturation par enregistrement, avec droits serveur explicites.
create table public.runpod_dispatch (
  job_id bigint primary key references public.jobs(id) on delete cascade,
  recording_id uuid not null unique references public.recordings(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null,
  remote_id text,
  requested_at timestamptz not null default now()
);
alter table public.runpod_dispatch enable row level security;
revoke all on table public.runpod_dispatch from anon, authenticated;
grant select, update on table public.runpod_dispatch to service_role;

create function public.queue_runpod_analysis(p_recording_id uuid)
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
  if not found or rec.proxy_uri is null or rec.status <> 'ready' then
    raise exception 'Un aperçu prêt est requis' using errcode = 'invalid_parameter_value';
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

-- Tous les prestataires continuent à utiliser le même verrou Postgres.
create or replace function public.claim_next_job(
  p_provider text default 'modal',
  p_lease_seconds int default 1800,
  p_types public.job_type_t[] default null
) returns public.jobs language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select jobs.* into j from public.jobs
  where (locked_until is null or locked_until < now())
    and ( (status = 'queued' and attempts < max_attempts)
       or (status = 'running' and p_provider = 'runpod' and exists (
         select 1 from public.runpod_dispatch d where d.job_id = jobs.id and d.remote_id is not null
       )))
    and (p_types is null or type = any(p_types))
    and ((p_provider = 'runpod' and type = 'detect') or p_provider is distinct from 'runpod')
    and ((p_provider is not distinct from 'runpod') = exists (
      select 1 from public.runpod_dispatch d where d.job_id = jobs.id
      and d.recording_id = jobs.recording_id
    ))
    and (p_provider is distinct from 'local' or (type = 'ingest' and exists (
      select 1 from public.recordings r where r.id = jobs.recording_id and r.match_id = jobs.match_id
      and r.status = 'uploaded'
    )))
    and (p_provider is distinct from 'local-gpu' or type in ('detect', 'stats'))
  order by priority desc, queued_at limit 1 for update skip locked;

  if not found then return null; end if;
  update public.jobs set status = 'running', attempts = attempts + (case when j.status = 'queued' then 1 else 0 end),
         started_at = coalesce(started_at, now()), provider = p_provider,
         locked_until = now() + make_interval(secs => p_lease_seconds)
   where id = j.id returning * into j;
  return j;
end $$;
revoke all on function public.claim_next_job(text, int, public.job_type_t[]) from public, anon, authenticated;

-- Un travail distant identifié reste récupérable après redémarrage de l’orchestrateur.
create or replace function public.expire_stale_jobs()
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  with stale as (
    update public.jobs j
       set status = 'failed', error = 'Analyse interrompue : le worker s''est arrêté',
           locked_until = null, finished_at = now()
     where j.status = 'running' and j.locked_until < now()
       and not exists (
         select 1 from public.runpod_dispatch d where d.job_id = j.id and d.remote_id is not null
       )
    returning j.recording_id, j.provider
  )
  update public.recordings r set status = 'failed'
    from stale s where r.id = s.recording_id and r.status <> 'failed'
      and s.provider is distinct from 'runpod';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
