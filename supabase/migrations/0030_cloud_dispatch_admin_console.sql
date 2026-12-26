-- =====================================================================
-- SUNU MATCH — 0030_cloud_dispatch_admin_console (Lot 5A)
-- 1. RunPod Cloud devient le moteur par défaut : tout responsable du match
--    (can_write_match) ou le Super Admin peut lancer le calcul en ligne,
--    sans « mode admin » préalable. Les tiers et anon restent refusés.
-- 2. Le Super Admin garde le choix Local PC : il peut rebasculer une
--    détection vers le worker local (admin_route_to_local).
-- 3. Console Super Admin : métriques, file GPU, annulation, utilisateurs,
--    crédits. Lecture = super_admin ; écriture = super_admin + mode admin.
-- =====================================================================

-- NB : la base contient déjà admin_cancel_job(bigint, text), admin_grant_credits(uuid,
-- numeric, text) et admin_platform_overview(), créées hors migration par une session
-- interrompue et jamais appelées par le code. On ne les supprime pas : les fonctions
-- du Lot 5A portent des noms distincts (admin_job_cancel, admin_credits_grant).

-- ---------- 1. Droit de lancer un calcul en ligne ----------
create or replace function public.can_launch_cloud_analysis(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and (public.can_write_match(p_match) or public.is_super_admin())
$$;
revoke all on function public.can_launch_cloud_analysis(uuid) from public, anon;
grant execute on function public.can_launch_cloud_analysis(uuid) to authenticated;

-- ---------- 2. Mise en file RunPod (remplace l'usage de queue_runpod_analysis) ----------
-- Idempotente : renvoie la tâche existante si l'enregistrement a déjà sa ligne
-- runpod_dispatch ; convertit une détection locale en attente (ex. #628) ;
-- annule l'ingestion locale inutile quand la vidéo est déjà sur R2.
create or replace function public.queue_cloud_analysis(p_recording_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  rec public.recordings;
  j public.jobs;
  v_existing bigint;
  v_existing_status public.job_status_t;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise' using errcode = 'insufficient_privilege';
  end if;

  select * into rec from public.recordings where id = p_recording_id for update;
  if not found then
    raise exception 'Enregistrement introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if not public.can_launch_cloud_analysis(rec.match_id) then
    raise exception 'Seuls les responsables du match peuvent lancer l’analyse' using errcode = 'insufficient_privilege';
  end if;
  -- Une vidéo R2 en échec reste exploitable : l'original est intact sur R2.
  if rec.raw_uri like 'r2://%' and rec.status = 'failed' then
    update public.recordings set status = 'uploaded' where id = rec.id;
    rec.status := 'uploaded';
  end if;
  if not (
    (rec.raw_uri like 'r2://%' and rec.status in ('uploaded', 'ingesting', 'ready'))
    or (rec.proxy_uri is not null and rec.status = 'ready')
  ) then
    raise exception 'La vidéo n’est pas encore disponible pour le calcul en ligne (envoi en cours)'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1 from public.jobs
     where recording_id = rec.id and type = 'detect' and status = 'running'
       and coalesce(provider, '') not like 'runpod%'
  ) then
    raise exception 'Une détection locale est déjà en cours sur le PC' using errcode = 'object_in_use';
  end if;

  -- La vidéo R2 est lue directement par RunPod : l'ingestion locale ne sert plus.
  if rec.raw_uri like 'r2://%' then
    update public.jobs
       set status = 'cancelled', finished_at = now(), locked_until = null,
           error = 'Remplacé par le calcul en ligne RunPod'
     where recording_id = rec.id and type = 'ingest' and status = 'queued';
  end if;

  select d.job_id into v_existing from public.runpod_dispatch d where d.recording_id = rec.id;
  if found then
    select status into v_existing_status from public.jobs where id = v_existing for update;
    -- Une tâche annulée redevient relançable par claim_runpod_dispatch (rerun).
    if v_existing_status = 'cancelled' then
      update public.jobs set status = 'failed', error = 'Relance demandée' where id = v_existing;
    elsif v_existing_status = 'queued' then
      update public.jobs set provider = 'runpod-pending' where id = v_existing;
    end if;
    update public.jobs
       set status = 'cancelled', finished_at = now(), error = 'Doublon remplacé par RunPod'
     where recording_id = rec.id and type = 'detect' and status = 'queued' and id <> v_existing;
    return v_existing;
  end if;

  select * into j from public.jobs
   where recording_id = rec.id and type = 'detect' and status = 'queued'
   order by id desc limit 1 for update;
  if found then
    update public.jobs
       set provider = 'runpod-pending', max_attempts = greatest(max_attempts, attempts + 1)
     where id = j.id;
    update public.jobs
       set status = 'cancelled', finished_at = now(), error = 'Doublon remplacé par RunPod'
     where recording_id = rec.id and type = 'detect' and status = 'queued' and id <> j.id;
  else
    insert into public.jobs (match_id, recording_id, type, provider, max_attempts)
    values (rec.match_id, rec.id, 'detect', 'runpod-pending', 1)
    returning * into j;
  end if;

  insert into public.runpod_dispatch (job_id, recording_id, requested_by)
  values (j.id, rec.id, auth.uid());

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'cloud_analysis.queue', 'jobs', j.id::text,
          jsonb_build_object('recording_id', rec.id, 'match_id', rec.match_id));
  return j.id;
end $$;
revoke all on function public.queue_cloud_analysis(uuid) from public, anon;
grant execute on function public.queue_cloud_analysis(uuid) to authenticated;

-- L'ancienne entrée admin-only devient un simple alias (compatibilité Studio/Admin).
create or replace function public.queue_runpod_analysis(p_recording_id uuid)
returns bigint language sql security definer set search_path = '' as $$
  select public.queue_cloud_analysis(p_recording_id)
$$;
revoke all on function public.queue_runpod_analysis(uuid) from public, anon;
grant execute on function public.queue_runpod_analysis(uuid) to authenticated;

-- ---------- 3. Super Admin : rebasculer une détection sur le PC local ----------
create or replace function public.admin_route_to_local(p_recording_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  rec public.recordings;
  v_job bigint;
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  select * into rec from public.recordings where id = p_recording_id for update;
  if not found then
    raise exception 'Enregistrement introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if exists (
    select 1 from public.jobs j join public.runpod_dispatch d on d.job_id = j.id
     where d.recording_id = rec.id and j.status = 'running' and d.remote_id is not null
  ) then
    raise exception 'Un calcul RunPod est en cours : annule-le d’abord' using errcode = 'object_in_use';
  end if;

  delete from public.runpod_dispatch where recording_id = rec.id;
  update public.jobs
     set status = 'cancelled', finished_at = now(), error = 'Rebasculé vers le PC local'
   where recording_id = rec.id and type = 'detect' and status = 'queued';

  -- Sans aperçu, le PC doit d'abord ingérer la vidéo : on remet l'ingestion en file.
  if rec.proxy_uri is null then
    update public.jobs set status = 'queued', error = null, finished_at = null, attempts = 0
     where id = (select id from public.jobs where recording_id = rec.id and type = 'ingest'
                  order by id desc limit 1)
    returning id into v_job;
    if v_job is null then
      insert into public.jobs (match_id, recording_id, type, max_attempts)
      values (rec.match_id, rec.id, 'ingest', 1) returning id into v_job;
    end if;
  else
    insert into public.jobs (match_id, recording_id, type, provider, max_attempts)
    values (rec.match_id, rec.id, 'detect', null, 1) returning id into v_job;
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'cloud_analysis.route_local', 'jobs', v_job::text,
          jsonb_build_object('recording_id', rec.id));
  return v_job;
end $$;
revoke all on function public.admin_route_to_local(uuid) from public, anon;
grant execute on function public.admin_route_to_local(uuid) to authenticated;

-- ---------- 4. Console : métriques plateforme ----------
create or replace function public.admin_platform_metrics()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Réservé au super administrateur' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'matches', (select count(*) from public.matches where deleted_at is null),
    'matches_7d', (select count(*) from public.matches where deleted_at is null and created_at > now() - interval '7 days'),
    'jobs_queued', (select count(*) from public.jobs where status = 'queued'),
    'jobs_running', (select count(*) from public.jobs where status = 'running'),
    'jobs_failed_24h', (select count(*) from public.jobs where status = 'failed' and finished_at > now() - interval '24 hours'),
    'jobs_done_7d', (select count(*) from public.jobs where status = 'done' and finished_at > now() - interval '7 days'),
    'runpod_done_7d', (select count(*) from public.jobs j join public.runpod_dispatch d on d.job_id = j.id
                       where j.status = 'done' and j.finished_at > now() - interval '7 days'),
    'local_waiting', (select count(*) from public.jobs j where j.status = 'queued'
                      and not exists (select 1 from public.runpod_dispatch d where d.job_id = j.id))
  );
end $$;
revoke all on function public.admin_platform_metrics() from public, anon;
grant execute on function public.admin_platform_metrics() to authenticated;

-- ---------- 5. Console : file GPU (toutes les tâches) ----------
create or replace function public.admin_list_jobs(p_limit int default 60)
returns table (
  id bigint, match_id uuid, recording_id uuid, type text, status text, provider text,
  attempts int, error text, queued_at timestamptz, started_at timestamptz,
  finished_at timestamptz, remote_id text, engine text
) language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Réservé au super administrateur' using errcode = 'insufficient_privilege';
  end if;
  return query
    select j.id, j.match_id, j.recording_id, j.type::text, j.status::text, j.provider,
           j.attempts, j.error, j.queued_at, j.started_at, j.finished_at, d.remote_id,
           case when d.job_id is not null then 'runpod' else 'local' end
      from public.jobs j
      left join public.runpod_dispatch d on d.job_id = j.id
     order by j.id desc
     limit least(greatest(coalesce(p_limit, 60), 1), 200);
end $$;
revoke all on function public.admin_list_jobs(int) from public, anon;
grant execute on function public.admin_list_jobs(int) to authenticated;

-- ---------- 6. Console : annuler une tâche ----------
create or replace function public.admin_job_cancel(p_job_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  update public.jobs
     set status = 'cancelled', finished_at = now(), locked_until = null,
         error = coalesce(error, 'Annulée par le super administrateur')
   where id = p_job_id and status in ('queued', 'running');
  if not found then
    raise exception 'Tâche #% introuvable ou déjà terminée', p_job_id using errcode = 'invalid_parameter_value';
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'job.cancel', 'jobs', p_job_id::text, null);
end $$;
revoke all on function public.admin_job_cancel(bigint) from public, anon;
grant execute on function public.admin_job_cancel(bigint) to authenticated;

-- ---------- 7. Console : utilisateurs (email lu côté serveur uniquement) ----------
create or replace function public.admin_list_users(p_search text default null, p_limit int default 60)
returns table (
  id uuid, display_name text, email text, created_at timestamptz,
  credits numeric, platform_roles text[], matches_count bigint
) language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(trim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Réservé au super administrateur' using errcode = 'insufficient_privilege';
  end if;
  return query
    select p.id, p.display_name, u.email::text, p.created_at,
           coalesce((select sum(c.delta) from public.credits_ledger c where c.owner_id = p.id), 0),
           coalesce((select array_agg(r.role::text order by r.role) from public.platform_roles r where r.profile_id = p.id), '{}'),
           (select count(*) from public.matches m where m.owner_id = p.id and m.deleted_at is null)
      from public.profiles p
      left join auth.users u on u.id = p.id
     where v_q is null
        or p.display_name ilike '%' || v_q || '%'
        or u.email ilike '%' || v_q || '%'
     order by p.created_at desc
     limit least(greatest(coalesce(p_limit, 60), 1), 200);
end $$;
revoke all on function public.admin_list_users(text, int) from public, anon;
grant execute on function public.admin_list_users(text, int) to authenticated;

-- ---------- 8. Console : attribuer ou retirer des crédits ----------
create or replace function public.admin_credits_grant(p_profile uuid, p_delta numeric, p_reason text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare v_balance numeric;
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then
    raise exception 'Montant de crédits invalide' using errcode = 'invalid_parameter_value';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Motif obligatoire (3 caractères minimum)' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    raise exception 'Utilisateur introuvable' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.credits_ledger (owner_id, delta, reason)
  values (p_profile, p_delta, 'admin: ' || trim(p_reason));
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'credits.grant', 'profiles', p_profile::text,
          jsonb_build_object('delta', p_delta, 'reason', trim(p_reason)));
  select coalesce(sum(delta), 0) into v_balance from public.credits_ledger where owner_id = p_profile;
  return v_balance;
end $$;
revoke all on function public.admin_credits_grant(uuid, numeric, text) from public, anon;
grant execute on function public.admin_credits_grant(uuid, numeric, text) to authenticated;
