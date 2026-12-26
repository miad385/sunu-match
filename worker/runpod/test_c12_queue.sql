-- À jouer dans une base jetable avec 0001 à 0022. Toute la recette est transactionnelle.
begin;

insert into auth.users (id, email, raw_user_meta_data)
values ('11110000-0000-0000-0000-000000000001', 'alpha-owner@test.invalid', '{}'),
       ('11110000-0000-0000-0000-000000000002', 'alpha-admin@test.invalid', '{}');
insert into public.platform_roles(profile_id, role)
values ('11110000-0000-0000-0000-000000000002', 'super_admin');
insert into public.admin_sessions(profile_id, kind, expires_at)
values ('11110000-0000-0000-0000-000000000002', 'admin', now() + interval '20 minutes');
insert into public.matches(id, owner_id, visibility)
values ('11110000-0000-0000-0000-000000000003', '11110000-0000-0000-0000-000000000001', 'private');
insert into public.recordings(id, match_id, status, proxy_uri)
values ('11110000-0000-0000-0000-000000000004', '11110000-0000-0000-0000-000000000003', 'ready', 'proxies/fixture/proxy.mp4');
insert into public.jobs(type, match_id, recording_id, provider, payload)
values ('detect', '11110000-0000-0000-0000-000000000003', '11110000-0000-0000-0000-000000000004',
        'runpod-pending', '{"provider":"runpod"}');

do $$ begin
  if has_function_privilege('anon','public.queue_runpod_analysis(uuid)','execute')
      or has_table_privilege('authenticated','public.runpod_dispatch','insert')
      or has_function_privilege('authenticated','public.claim_next_job(text,integer,public.job_type_t[])','execute')
  then raise exception 'Droits client trop larges'; end if;
  if (public.claim_next_job('runpod')).id is not null
  then raise exception 'RunPod a accepté un job non approuvé'; end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
do $$ begin
  begin
    perform public.queue_runpod_analysis('11110000-0000-0000-0000-000000000004');
    raise exception 'Le propriétaire ordinaire peut déclencher RunPod';
  exception when insufficient_privilege then null;
  end;
end $$;

set local request.jwt.claim.sub = '11110000-0000-0000-0000-000000000002';
do $$ declare j bigint; k bigint; begin
  j := public.queue_runpod_analysis('11110000-0000-0000-0000-000000000004');
  k := public.queue_runpod_analysis('11110000-0000-0000-0000-000000000004');
  if j is null or j <> k then raise exception 'Double envoi'; end if;
end $$;
reset role;

do $$ declare j public.jobs; resumed public.jobs; begin
  if (public.claim_next_job('local-gpu')).id is not null
  then raise exception 'La demande distante a été prise par le GPU local'; end if;
  j := public.claim_next_job('runpod');
  if j.id is null or j.attempts <> 1 then raise exception 'Demande distante non prise'; end if;
  if (public.claim_next_job('runpod')).id is not null then raise exception 'Bail non respecté'; end if;
  update public.runpod_dispatch set remote_id = 'remote-fixture' where job_id = j.id;
  update public.jobs set locked_until = now() - interval '1 second' where id = j.id;
  perform public.expire_stale_jobs();
  resumed := public.claim_next_job('runpod');
  if resumed.id is distinct from j.id or resumed.attempts <> 1
  then raise exception 'La reprise doit conserver la tentative et son identifiant'; end if;
end $$;
rollback;
