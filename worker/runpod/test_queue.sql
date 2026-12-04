-- Exécuter sur une base isolée. Dans la même session, donner un ID vidéo synthétique :
-- select set_config('sunu.test_video', 'UUID', false);
begin;
do $$
declare
  v_video uuid := current_setting('sunu.test_video')::uuid;
  v_revision text := repeat('a',64);
  v_job uuid;
  first_claim jsonb;
  second_claim jsonb;
  v_input jsonb := jsonb_build_object('source_key', 'videos/' || v_video || '/' || v_revision || '/source');
begin
  if has_table_privilege('anon', 'public.jobs', 'SELECT')
    or has_table_privilege('authenticated', 'public.jobs', 'SELECT')
    or has_function_privilege('anon', 'public.sunu_claim(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.sunu_claim(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.sunu_lease(uuid,uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.sunu_enqueue(uuid,text,jsonb)', 'EXECUTE')
    or not (select relrowsecurity from pg_class where oid = 'public.jobs'::regclass)
  then
    raise exception 'La file interne est accessible depuis le navigateur';
  end if;
  if exists (select 1 from public.jobs where status in ('queued','running')) then
    raise exception 'Utiliser une file de test vide';
  end if;
  update public.sunu_worker_route set provider = 'local';
  v_job := public.sunu_enqueue(v_video, v_revision, v_input);
  if v_job is null or v_job is distinct from public.sunu_enqueue(v_video, v_revision, v_input) then
    raise exception 'Enqueue non idempotent';
  end if;
  if public.sunu_claim('runpod') is not null then raise exception 'Routage contourné'; end if;
  first_claim := public.sunu_claim('local');
  if (first_claim->>'id')::uuid is distinct from v_job or public.sunu_claim('local') is not null then
    raise exception 'Réservation incorrecte';
  end if;
  if not public.sunu_lease(v_job, (first_claim->>'token')::uuid, 'heartbeat') then
    raise exception 'Bail valide rejeté';
  end if;
  update public.jobs set lease_until = now() - interval '1 minute' where id = v_job;
  update public.sunu_worker_route set provider = 'runpod';
  second_claim := public.sunu_claim('runpod');
  if (second_claim->>'attempt')::int is distinct from 2
    or first_claim->>'token' is not distinct from second_claim->>'token'
    or public.sunu_lease(v_job, (first_claim->>'token')::uuid, 'complete', '{}')
    or not public.sunu_lease(v_job, (second_claim->>'token')::uuid, 'complete', '{}')
  then
    raise exception 'Reprise ou publication incorrecte';
  end if;
end $$;
rollback;
