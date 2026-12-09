-- Notifications en temps réel (analyse serverless / locale terminée ou interrompue).
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  match_id uuid references public.matches(id) on delete cascade,
  job_id bigint references public.jobs(id) on delete set null,
  kind text not null default 'info',
  title text not null,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_profile_created_idx
  on public.notifications (profile_id, created_at desc);

alter table public.notifications enable row level security;

create policy notifications_select_own on public.notifications
  for select to authenticated using (profile_id = auth.uid());

create policy notifications_insert_own on public.notifications
  for insert to authenticated with check (profile_id = auth.uid());

create policy notifications_update_own on public.notifications
  for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy notifications_delete_own on public.notifications
  for delete to authenticated using (profile_id = auth.uid());

create policy notifications_admin_all on public.notifications
  for all to authenticated using (public.admin_mode_active()) with check (public.admin_mode_active());

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when duplicate_object or undefined_object then null;
end $$;

create or replace function public.notify_on_job_finish()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_requester uuid;
  v_deleted timestamptz;
  v_teams text;
  v_kind text;
  v_title text;
  v_body text;
begin
  if new.status not in ('done', 'failed') or old.status is not distinct from new.status then
    return new;
  end if;

  select m.owner_id, m.deleted_at into v_owner, v_deleted
    from public.matches m where m.id = new.match_id;
  if v_deleted is not null then
    return new;
  end if;

  select d.requested_by into v_requester
    from public.runpod_dispatch d where d.job_id = new.id;

  select string_agg(mt.label, ' – ' order by mt.side) into v_teams
    from public.match_teams mt where mt.match_id = new.match_id;

  if new.status = 'failed' then
    v_kind := case when new.type = 'ingest' then 'ingest_failed' else 'analysis_failed' end;
    v_title := case when new.type = 'ingest' then 'Préparation vidéo interrompue' else 'Analyse IA interrompue' end;
    v_body := coalesce(nullif(v_teams, '') || ' · ', '') || coalesce(new.error, 'Le traitement a échoué.');
  elsif new.type = 'ingest' then
    v_kind := 'ingest_done';
    v_title := 'Vidéo prête pour l’analyse';
    v_body := coalesce(nullif(v_teams, '') || ' · ', '') || 'La préparation vidéo est terminée.';
  else
    v_kind := 'analysis_done';
    v_title := 'Analyse IA terminée';
    v_body := coalesce(nullif(v_teams, '') || ' · ', '') || 'Les statistiques et le suivi 2D sont disponibles.';
  end if;

  insert into public.notifications (profile_id, match_id, job_id, kind, title, body)
  select recipient, new.match_id, new.id, v_kind, v_title, v_body
  from (
    select v_owner as recipient
    union
    select v_requester as recipient
  ) r
  where recipient is not null;

  return new;
end $$;

drop trigger if exists trg_jobs_notify_finish on public.jobs;
create trigger trg_jobs_notify_finish
  after update of status on public.jobs
  for each row execute function public.notify_on_job_finish();

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;
  update public.notifications
     set read_at = coalesce(read_at, now())
   where profile_id = auth.uid()
     and read_at is null
     and (p_ids is null or id = any(p_ids));
end $$;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Permet au propriétaire du match (et au Studio connecté avec son compte) de publier les résultats JSON dans analyse/.
create policy "proxies analyse depot proprietaire" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'proxies'
    and (storage.foldername(name))[3] = 'analyse'
    and public.can_write_match(public.safe_uuid((storage.foldername(name))[1]))
  );
create policy "proxies analyse maj proprietaire" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'proxies'
    and (storage.foldername(name))[3] = 'analyse'
    and public.can_write_match(public.safe_uuid((storage.foldername(name))[1]))
  );
