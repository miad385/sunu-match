-- =====================================================================
-- SUNU MATCH — 0003_jobs
-- File de travaux : mise en file, prise de job atomique, clôture, crédits.
-- Le worker GPU appelle ces fonctions avec la clé service_role.
-- =====================================================================

-- Mise en file d'un travail (appelée par le client ou par une Edge Function)
create or replace function public.enqueue_job(
  p_match_id uuid,
  p_type job_type_t,
  p_recording_id uuid default null,
  p_payload jsonb default '{}'::jsonb,
  p_priority int default 5
) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not public.can_write_match(p_match_id) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;
  insert into public.jobs (match_id, recording_id, type, payload, priority)
  values (p_match_id, p_recording_id, p_type, p_payload, p_priority)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.enqueue_job(uuid, job_type_t, uuid, jsonb, int) from public;
grant execute on function public.enqueue_job(uuid, job_type_t, uuid, jsonb, int) to authenticated;

-- Prise de job atomique : deux workers ne peuvent jamais prendre le même job.
create or replace function public.claim_next_job(
  p_provider text default 'modal',
  p_lease_seconds int default 1800
) returns public.jobs language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j
  from public.jobs
  where status = 'queued'
    and (locked_until is null or locked_until < now())
    and attempts < max_attempts
  order by priority desc, queued_at
  limit 1
  for update skip locked;

  if not found then
    return null;
  end if;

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

-- Clôture d'un job : succès
create or replace function public.complete_job(
  p_job_id bigint,
  p_cost_cents numeric default 0,
  p_gpu_seconds numeric default 0
) returns void language sql security definer set search_path = '' as $$
  update public.jobs
     set status = 'done', finished_at = now(), locked_until = null,
         cost_cents = cost_cents + coalesce(p_cost_cents, 0),
         gpu_seconds = gpu_seconds + coalesce(p_gpu_seconds, 0)
   where id = p_job_id
$$;
revoke all on function public.complete_job(bigint, numeric, numeric) from public, anon, authenticated;

-- Clôture d'un job : échec. Au-delà de max_attempts le job reste 'failed'.
-- Principe produit : l'échec d'une étape ne fait pas échouer le match.
create or replace function public.fail_job(
  p_job_id bigint,
  p_error text,
  p_cost_cents numeric default 0,
  p_gpu_seconds numeric default 0
) returns void language plpgsql security definer set search_path = '' as $$
declare v_attempts int; v_max int;
begin
  update public.jobs
     set error = p_error, locked_until = null, finished_at = now(),
         cost_cents = cost_cents + coalesce(p_cost_cents, 0),
         gpu_seconds = gpu_seconds + coalesce(p_gpu_seconds, 0)
   where id = p_job_id
  returning attempts, max_attempts into v_attempts, v_max;

  if v_attempts >= v_max then
    update public.jobs set status = 'failed' where id = p_job_id;
  else
    update public.jobs set status = 'queued' where id = p_job_id;
  end if;
end $$;
revoke all on function public.fail_job(bigint, text, numeric, numeric) from public, anon, authenticated;

-- Solde de crédits (1 crédit = 1 minute de vidéo analysable)
create or replace function public.credits_balance(p_owner uuid default null, p_org uuid default null)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(delta), 0)
  from public.credits_ledger
  where (p_owner is not null and owner_id = p_owner)
     or (p_org is not null and owner_org_id = p_org)
$$;

-- Débit de crédits avant lancement d'une analyse. Refuse si le solde est insuffisant :
-- on garde la vidéo, on ne lance pas le calcul.
create or replace function public.debit_credits(
  p_owner uuid,
  p_org uuid,
  p_minutes numeric,
  p_match uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_balance numeric;
begin
  v_balance := public.credits_balance(p_owner, p_org);
  if v_balance < p_minutes then
    return false;
  end if;
  insert into public.credits_ledger (owner_id, owner_org_id, delta, reason, ref_match)
  values (p_owner, p_org, -p_minutes, 'analyse_match', p_match);
  return true;
end $$;
revoke all on function public.debit_credits(uuid, uuid, numeric, uuid) from public, anon, authenticated;

-- Crédits offerts à l'inscription : 100 minutes (un match complet) pour que
-- le premier essai ne demande aucun paiement.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(coalesce(new.email, new.phone, 'joueur'), '@', 1)),
    new.phone
  )
  on conflict (id) do nothing;

  insert into public.credits_ledger (owner_id, delta, reason)
  values (new.id, 100, 'bienvenue');

  insert into public.subscriptions (owner_id, plan)
  values (new.id, 'free');

  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Génération du code de rattachement (QR) à la création d'un match
create or replace function public.set_join_code()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.join_code is null then
    new.join_code := upper(substring(encode(extensions.gen_random_bytes(5), 'hex') from 1 for 8));
  end if;
  return new;
end $$;

create trigger trg_join_code
  before insert on public.matches
  for each row execute function public.set_join_code();
