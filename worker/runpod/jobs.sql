-- SQL Lovable Cloud uniquement. La table jobs du dépôt historique a un autre contrat.
begin;
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  revision text not null check (revision ~ '^[a-f0-9]{64}$'),
  input jsonb not null check (jsonb_typeof(input) = 'object'),
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  provider text check (provider in ('local','runpod')),
  attempt int not null default 0,
  token uuid,
  lease_until timestamptz,
  available_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  result jsonb,
  unique (video_id, revision)
);
create index sunu_jobs_available on public.jobs (available_at, created_at)
  where status in ('queued','running');
alter table public.jobs enable row level security;
revoke all on public.jobs from public, anon, authenticated;
grant select, insert, update on public.jobs to service_role;

create function public.sunu_enqueue(p_video uuid, p_revision text, p_input jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  if p_input->>'source_key' is distinct from 'videos/' || p_video::text || '/' || p_revision || '/source' then
    raise exception 'Cle source inattendue';
  end if;
  insert into public.jobs (video_id, revision, input)
    values (p_video, p_revision, p_input)
    on conflict (video_id, revision) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.jobs where video_id = p_video and revision = p_revision;
  end if;
  return v_id;
end $$;

create table public.sunu_worker_route (
  singleton boolean primary key default true check (singleton),
  provider text not null check (provider in ('local','runpod'))
);
insert into public.sunu_worker_route (provider) values ('local');
alter table public.sunu_worker_route enable row level security;
revoke all on public.sunu_worker_route from public, anon, authenticated;
grant select, update on public.sunu_worker_route to service_role;

create function public.sunu_claim(p_provider text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_job public.jobs;
begin
  if (select provider from public.sunu_worker_route where singleton for share) is distinct from p_provider then
    return null;
  end if;
  update public.jobs set status = 'failed', token = null, lease_until = null
    where status = 'running' and lease_until <= now() and attempt >= 3;
  with picked as (
    select id from public.jobs
      where available_at <= now() and attempt < 3
        and (status = 'queued' or (status = 'running' and lease_until <= now()))
      order by available_at, created_at, id limit 1 for update skip locked
  )
  update public.jobs j set status = 'running', provider = p_provider, attempt = j.attempt + 1,
      token = gen_random_uuid(), lease_until = now() + interval '5 minutes', result = null
    from picked where j.id = picked.id returning j.* into v_job;
  if not found then return null; end if;
  return to_jsonb(v_job);
end $$;

create function public.sunu_lease(p_job uuid, p_token uuid, p_action text, p_result jsonb default null)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_action not in ('heartbeat','complete','retry') or p_action is null
    or (p_action = 'complete' and jsonb_typeof(p_result) is distinct from 'object') then
    raise exception 'Action invalide';
  end if;
  update public.jobs set
    status = case when p_action = 'complete' then 'done'
                  when p_action = 'retry' then case when attempt < 3 then 'queued' else 'failed' end
                  else status end,
    token = case when p_action = 'heartbeat' then token end,
    lease_until = case when p_action = 'heartbeat' then now() + interval '5 minutes' end,
    available_at = case when p_action = 'retry'
      then now() + make_interval(secs => 30 * attempt * attempt) else available_at end,
    result = case when p_action = 'complete' then p_result else result end
  where id = p_job and token = p_token and status = 'running' and lease_until > now();
  return found;
end $$;
revoke all on function public.sunu_enqueue(uuid,text,jsonb),
  public.sunu_claim(text), public.sunu_lease(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.sunu_enqueue(uuid,text,jsonb),
  public.sunu_claim(text), public.sunu_lease(uuid,uuid,text,jsonb) to service_role;
commit;
