-- C6 : jobs « detect » sur le GPU local + reprise après interruption (E-031).
-- Seule migration du cycle. 0016 reste intacte : le provider 'local' garde
-- exactement la même restriction à l'ingestion.

-- a) claim_next_job : filtre optionnel de types (null = comportement actuel)
--    et provider 'local-gpu' limité aux jobs 'detect'.
--    La signature change (3e paramètre) : l'ancienne surcharge est supprimée.
drop function public.claim_next_job(text, int);

create function public.claim_next_job(
  p_provider text default 'modal',
  p_lease_seconds int default 1800,
  p_types public.job_type_t[] default null
) returns public.jobs language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select jobs.* into j
  from public.jobs
  where status = 'queued'
    and (locked_until is null or locked_until < now())
    and attempts < max_attempts
    and (p_types is null or type = any(p_types))
    and (
      -- 'local' : ingestion seule, et seulement sur un envoi complet (0016).
      p_provider is distinct from 'local'
      or (type = 'ingest' and exists (
        select 1 from public.recordings r
        where r.id = jobs.recording_id and r.match_id = jobs.match_id and r.status = 'uploaded'
      ))
    )
    and (
      -- 'local-gpu' : détection seule.
      p_provider is distinct from 'local-gpu'
      or type = 'detect'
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

-- service_role seulement (workers). Les DEFAULT PRIVILEGES de Supabase
-- accordent EXECUTE à anon et authenticated directement : il faut les nommer.
revoke all on function public.claim_next_job(text, int, public.job_type_t[]) from public, anon, authenticated;

-- b) Bail court renouvelé par le worker pendant le calcul (180 s, toutes les
--    60 s côté worker) : un PC éteint est détecté en 3 minutes.
create or replace function public.renew_job_lease(
  p_job_id bigint,
  p_lease_seconds int default 180
) returns void language sql security definer set search_path = '' as $$
  update public.jobs
     set locked_until = now() + make_interval(secs => p_lease_seconds)
   where id = p_job_id and status = 'running'
$$;
revoke all on function public.renew_job_lease(bigint, int) from public, anon, authenticated;

-- b) E-031 : un job « running » dont le bail a expiré passe en « failed »,
--    et l'enregistrement avec lui. Appelée par le worker à chaque tour de
--    boucle. Renvoie le nombre de jobs expirés.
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
    returning id, recording_id
  )
  update public.recordings r
     set status = 'failed'
    from stale s
   where r.id = s.recording_id
     and r.status <> 'failed';

  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.expire_stale_jobs() from public, anon, authenticated;

-- b) E-031 : relance explicite, réservée aux responsables du match
--    (can_write_match, décision D-13). L'enregistrement doit être en échec ;
--    il repasse à « uploaded » et un nouveau job d'ingestion est mis en file.
--    L'index unique de 0016 empêche tout doublon actif.
create or replace function public.retry_analysis(p_recording_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_match uuid;
  v_job bigint;
begin
  select match_id into v_match from public.recordings where id = p_recording_id;
  if not found then
    raise exception 'Enregistrement introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if not public.can_write_match(v_match) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.recordings where id = p_recording_id and status = 'failed') then
    raise exception 'L''enregistrement n''est pas en échec' using errcode = 'invalid_parameter_value';
  end if;

  update public.recordings set status = 'uploaded' where id = p_recording_id;

  insert into public.jobs (match_id, recording_id, type, max_attempts)
  values (v_match, p_recording_id, 'ingest', 1)
  returning id into v_job;
  return v_job;
end $$;
revoke all on function public.retry_analysis(uuid) from public, anon;
grant execute on function public.retry_analysis(uuid) to authenticated;
