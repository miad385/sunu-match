-- =====================================================================
-- SUNU MATCH — 0025_alpha_security_hardening
-- Sous-lot 1A : durcissement sécurité pré-ouverture Alpha SaaS :
--   1. Révocation des droits EXECUTE laissés à anon (DEFAULT PRIVILEGES)
--      et contrôle d'appartenance dans credits_balance / disable_admin_mode.
--   2. Fermeture de l'auto-déclaration profile_guardians (invitation signée).
--   3. Exclusion des mineurs de la vue publique profiles_public.
--   4. Restriction par colonne des UPDATE directs sur public.matches.
--   5. Passage du bucket Storage `clips` en privé (ADR-005).
--   6. Politiques admin/support sur tables 0018..0024 et garde blur_requests.
--   7. Verrou atomique anti-double facturation sur runpod_dispatch.
-- =====================================================================

-- ---------- 1. Révocation anon et garde RPC ----------

-- Garde d'accès dans credits_balance : un utilisateur authentifié ne lit que son
-- propre solde ou celui d'une organisation dont il est membre (ou en mode admin).
create or replace function public.credits_balance(p_owner uuid default null, p_org uuid default null)
returns numeric language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
  then
    if (p_owner is null and p_org is null)
       or (p_owner is not null and p_owner <> auth.uid() and not public.admin_mode_active())
       or (p_org is not null and not public.is_org_member(p_org) and not public.admin_mode_active())
    then
      raise exception 'Accès au solde refusé' using errcode = 'insufficient_privilege';
    end if;
  end if;

  return (
    select coalesce(sum(delta), 0)
    from public.credits_ledger
    where (p_owner is not null and owner_id = p_owner)
       or (p_org is not null and owner_org_id = p_org)
  );
end $$;

revoke all on function public.credits_balance(uuid, uuid) from public, anon;
grant execute on function public.credits_balance(uuid, uuid) to authenticated, service_role;

-- Empêche un appel anonyme d'écrire actor = null dans audit_log.
create or replace function public.disable_admin_mode()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;
  update public.admin_sessions
     set revoked_at = now()
   where profile_id = auth.uid() and revoked_at is null and expires_at > now();
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'admin_mode.disable', 'admin_sessions', null, null);
  return true;
end $$;

revoke all on function public.disable_admin_mode() from public, anon;
grant execute on function public.disable_admin_mode() to authenticated;

-- Révocation systématique de `anon` sur toutes les RPC client (DEFAULT PRIVILEGES).
revoke all on function public.enqueue_job(uuid, public.job_type_t, uuid, jsonb, int) from public, anon;
grant execute on function public.enqueue_job(uuid, public.job_type_t, uuid, jsonb, int) to authenticated;

revoke all on function public.enable_admin_mode(text) from public, anon;
grant execute on function public.enable_admin_mode(text) to authenticated;

revoke all on function public.create_invitation(text, uuid, text, text, int, int) from public, anon;
grant execute on function public.create_invitation(text, uuid, text, text, int, int) to authenticated;

revoke all on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;

revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

revoke all on function public.propose_score(uuid, int, int) from public, anon;
grant execute on function public.propose_score(uuid, int, int) to authenticated;

revoke all on function public.validate_score(uuid, int, int) from public, anon;
grant execute on function public.validate_score(uuid, int, int) to authenticated;

revoke all on function public.soft_delete_match(uuid) from public, anon;
grant execute on function public.soft_delete_match(uuid) to authenticated;

revoke all on function public.soft_delete_team(uuid) from public, anon;
grant execute on function public.soft_delete_team(uuid) to authenticated;

revoke all on function public.soft_delete_competition(uuid) from public, anon;
grant execute on function public.soft_delete_competition(uuid) to authenticated;

revoke all on function public.soft_delete_organization(uuid) from public, anon;
grant execute on function public.soft_delete_organization(uuid) to authenticated;

revoke all on function public.add_manual_event(uuid, bigint, public.event_t, char, uuid, int) from public, anon;
grant execute on function public.add_manual_event(uuid, bigint, public.event_t, char, uuid, int) to authenticated;

revoke all on function public.undo_last_manual_event(uuid) from public, anon;
grant execute on function public.undo_last_manual_event(uuid) to authenticated;

revoke all on function public.moderate_unpublish_match(uuid) from public, anon;
grant execute on function public.moderate_unpublish_match(uuid) to authenticated;

revoke all on function public.moderate_unpublish_competition(uuid) from public, anon;
grant execute on function public.moderate_unpublish_competition(uuid) to authenticated;

-- Fonctions internes & déclencheurs ajoutés après 0014 : jamais appelables par client.
revoke all on function public.expire_stale_jobs() from public, anon, authenticated;
revoke all on function public.check_rental_polygon() from public, anon, authenticated;
revoke all on function public.check_match_map() from public, anon, authenticated;
revoke all on function public.check_recording_landmarks() from public, anon, authenticated;
revoke all on function public.notify_on_job_finish() from public, anon, authenticated;

-- ---------- 2. Fermeture usurpation tuteur légal (`profile_guardians`) ----------

drop policy if exists guardians_insert on public.profile_guardians;
-- Un utilisateur ne peut plus s'auto-déclarer tuteur d'un tiers : seul le titulaire
-- du profil peut attacher son propre représentant (ou via invitation vérifiée ci-dessous).
create policy guardians_insert_self_only on public.profile_guardians
  for insert to authenticated
  with check (profile_id = auth.uid() and guardian_id <> auth.uid());

create policy guardians_admin_all on public.profile_guardians
  for all to authenticated
  using (public.admin_mode_active())
  with check (public.admin_mode_active());

create table if not exists public.guardian_invitations (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  expires_at  timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.guardian_invitations enable row level security;

create policy guardian_invitations_select_own on public.guardian_invitations
  for select to authenticated
  using (profile_id = auth.uid() or accepted_by = auth.uid() or public.admin_mode_active() or public.support_mode_active());

create or replace function public.create_guardian_invitation(p_ttl_hours int default 168)
returns table (id uuid, token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;
  if p_ttl_hours < 1 or p_ttl_hours > 720 then
    raise exception 'Durée d''invitation invalide' using errcode = 'invalid_parameter_value';
  end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.guardian_invitations (token_hash, profile_id, expires_at)
  values (
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    auth.uid(),
    now() + make_interval(hours => p_ttl_hours)
  )
  returning guardian_invitations.id into v_id;

  insert into public.audit_log (actor, action, entity, entity_id)
  values (auth.uid(), 'guardian_invitation.create', 'profile', auth.uid()::text);

  return query select v_id, v_token;
end $$;
revoke all on function public.create_guardian_invitation(int) from public, anon;
grant execute on function public.create_guardian_invitation(int) to authenticated;

create or replace function public.accept_guardian_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.guardian_invitations;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;
  select * into v_inv
    from public.guardian_invitations
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
   for update;
  if not found then
    raise exception 'Invitation représentant invalide' using errcode = 'no_data_found';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'Invitation déjà utilisée' using errcode = 'raise_exception';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'Invitation expirée' using errcode = 'raise_exception';
  end if;
  if v_inv.profile_id = auth.uid() then
    raise exception 'Un compte ne peut pas être son propre représentant légal' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.profile_guardians (profile_id, guardian_id)
  values (v_inv.profile_id, auth.uid())
  on conflict do nothing;

  update public.guardian_invitations
     set accepted_at = now(), accepted_by = auth.uid()
   where id = v_inv.id;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'guardian_invitation.accept', 'profile', v_inv.profile_id::text,
          jsonb_build_object('guardian_id', auth.uid()));

  return v_inv.profile_id;
end $$;
revoke all on function public.accept_guardian_invitation(text) from public, anon;
grant execute on function public.accept_guardian_invitation(text) to authenticated;

-- ---------- 3. Exclusion des mineurs de `profiles_public` ----------

create or replace view public.profiles_public with (security_invoker = off) as
  select id, display_name, handle, avatar_url, position, preferred_foot
  from public.profiles
  where not public.is_minor(birth_year);
grant select on public.profiles_public to anon, authenticated;

-- ---------- 4. Verrouillage des colonnes sensibles sur `matches` ----------

revoke update on public.matches from public, anon, authenticated;
grant update (
  competition_id,
  venue_id,
  pitch_profile_id,
  venue_pitch_id,
  camera_spot_id,
  sport,
  format,
  pipeline_profile,
  kickoff_at,
  halves,
  half_minutes,
  status,
  visibility
) on public.matches to authenticated;

-- ---------- 5. Passage du bucket `clips` en privé (ADR-005) ----------

update storage.buckets set public = false where id = 'clips';

drop policy if exists "clips lecture publique" on storage.objects;
create policy "thumbs et avatars lecture publique" on storage.objects
  for select to anon, authenticated
  using (bucket_id in ('thumbs', 'avatars'));

create policy "clips lecture autorisee" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'clips'
    and (
      public.can_read_match(public.safe_uuid((storage.foldername(name))[1]))
      or exists (
        select 1 from public.clips c
        where c.uri in (name, 'clips/' || name)
          and c.lineup_id is not null
          and public.is_my_lineup(c.lineup_id)
      )
    )
  );

-- ---------- 6. Cohérence blur_requests & couverture admin/support 0018..0024 ----------

drop policy if exists blur_insert_self on public.blur_requests;
create policy blur_insert_self on public.blur_requests
  for insert to authenticated
  with check (
    (profile_id = auth.uid() and public.can_read_match(match_id))
    or (
      lineup_id is not null
      and exists (
        select 1 from public.match_lineups l
        where l.id = blur_requests.lineup_id
          and l.match_id = blur_requests.match_id
          and l.profile_id = auth.uid()
      )
    )
  );

do $$
declare
  t text;
begin
  foreach t in array array[
    'pitch_calibrations',
    'venue_fields',
    'venue_pitches',
    'venue_camera_spots',
    'recording_calibrations',
    'analysis_team_overrides'
  ] loop
    execute format('create policy %I on public.%I for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active())', t || '_admin_all', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.support_mode_active())', t || '_support_select', t);
  end loop;
end $$;

create policy notifications_support_select on public.notifications
  for select to authenticated using (public.support_mode_active());
create policy role_assignments_support_select on public.role_assignments
  for select to authenticated using (public.support_mode_active());

-- ---------- 7. Verrou atomique anti-double facturation sur runpod_dispatch ----------

alter table public.runpod_dispatch
  add column if not exists dispatch_started_at timestamptz;

create or replace function public.claim_runpod_dispatch(p_job_id bigint)
returns table (
  outcome text,
  attempt int,
  remote_id text,
  job_status text,
  match_id uuid,
  recording_id uuid
)
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_disp public.runpod_dispatch;
  v_rerun boolean;
  v_next_attempt int;
begin
  select * into v_job from public.jobs where id = p_job_id for update;
  if not found then
    raise exception 'Tâche #% introuvable', p_job_id using errcode = 'no_data_found';
  end if;

  select * into v_disp from public.runpod_dispatch where job_id = p_job_id for update;
  if not found then
    -- Assure une ligne d'arbitrage même si la tâche existait sans file RunPod préalable.
    insert into public.runpod_dispatch (job_id, recording_id)
    values (v_job.id, v_job.recording_id)
    on conflict (recording_id) do update set job_id = excluded.job_id
    returning * into v_disp;
  end if;

  v_rerun := v_job.status in ('done', 'failed');
  if v_disp.remote_id is not null and not v_rerun then
    return query select
      'already_dispatched'::text,
      v_job.attempts,
      v_disp.remote_id,
      v_job.status::text,
      v_job.match_id,
      v_job.recording_id;
    return;
  end if;

  if v_disp.dispatch_started_at is not null
     and v_disp.dispatch_started_at > now() - interval '60 seconds'
  then
    return query select
      'in_progress'::text,
      v_job.attempts,
      v_disp.remote_id,
      v_job.status::text,
      v_job.match_id,
      v_job.recording_id;
    return;
  end if;

  v_next_attempt := case when v_rerun then coalesce(v_job.attempts, 0) + 1 else coalesce(v_job.attempts, 0) end;

  update public.runpod_dispatch
     set dispatch_started_at = now(),
         remote_id = case when v_rerun then null else v_disp.remote_id end
   where job_id = p_job_id;

  return query select
    'claimed'::text,
    v_next_attempt,
    null::text,
    v_job.status::text,
    v_job.match_id,
    v_job.recording_id;
end $$;

revoke all on function public.claim_runpod_dispatch(bigint) from public, anon, authenticated;
grant execute on function public.claim_runpod_dispatch(bigint) to service_role;
