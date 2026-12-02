-- C12 (D-38) : résultats d'analyse sur la fiche du match en ligne.
-- AJOUTS SEULEMENT. Les migrations 0001 à 0020 restent intactes (M1) ; les
-- fonctions remplacées gardent leur signature et leurs droits.
-- La base est unique (préview et production) : tout ce qui suit reste
-- compatible avec le code actuel de main.

-- ─── a) Le worker GPU local prend aussi les jobs 'stats' ────────────────────
-- Recalcul des statistiques après une correction d'équipe, sans refaire la
-- détection. Corps identique à 0017, sauf la liste des types du provider
-- 'local-gpu'.
create or replace function public.claim_next_job(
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
      -- 'local-gpu' : détection et recalcul des statistiques (C12).
      p_provider is distinct from 'local-gpu'
      or type in ('detect', 'stats')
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
revoke all on function public.claim_next_job(text, int, public.job_type_t[]) from public, anon, authenticated;

-- ─── b) Corrections d'équipe faites dans le lecteur ─────────────────────────
-- Une ligne par piste corrigée. Elles priment sur la couleur des maillots,
-- avec la source « validated » (AGENTS.md). Écriture par la RPC seulement.
create table public.analysis_team_overrides (
  recording_id uuid not null references public.recordings on delete cascade,
  track_id int not null check (track_id >= 0),
  team text not null check (team in ('A', 'B', 'autres')),
  set_by uuid default auth.uid() references public.profiles on delete set null,
  set_at timestamptz not null default now(),
  primary key (recording_id, track_id)
);
alter table public.analysis_team_overrides enable row level security;
create policy team_overrides_read on public.analysis_team_overrides for select to authenticated
  using (exists (select 1 from public.recordings r
                 where r.id = recording_id and public.can_read_match(r.match_id)));
grant select on public.analysis_team_overrides to authenticated;
grant select, insert, update, delete on public.analysis_team_overrides to service_role;

-- p_overrides : {"<piste>": "A" | "B" | "autres" | "auto"} ; « auto » efface
-- la correction. Réservé aux responsables du match (can_write_match, D-13),
-- journalisé, puis un job 'stats' est mis en file (un seul en attente).
create function public.set_team_overrides(p_recording_id uuid, p_overrides jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_match uuid;
  v_job bigint;
  k text;
  v text;
  n int := 0;
begin
  if p_overrides is null or jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'Corrections invalides' using errcode = 'invalid_parameter_value';
  end if;
  select match_id into v_match from public.recordings where id = p_recording_id;
  if not found then
    raise exception 'Enregistrement introuvable' using errcode = 'invalid_parameter_value';
  end if;
  if not public.can_write_match(v_match) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;
  if (select count(*) from jsonb_object_keys(p_overrides)) > 200 then
    raise exception 'Trop de corrections en une fois' using errcode = 'invalid_parameter_value';
  end if;

  for k, v in select key, value #>> '{}' from jsonb_each(p_overrides) loop
    if k !~ '^[0-9]{1,9}$' then
      raise exception 'Piste invalide : %', k using errcode = 'invalid_parameter_value';
    end if;
    if v = 'auto' then
      delete from public.analysis_team_overrides
       where recording_id = p_recording_id and track_id = k::int;
    elsif v in ('A', 'B', 'autres') then
      insert into public.analysis_team_overrides (recording_id, track_id, team, set_by, set_at)
      values (p_recording_id, k::int, v, auth.uid(), now())
      on conflict (recording_id, track_id)
      do update set team = excluded.team, set_by = excluded.set_by, set_at = excluded.set_at;
    else
      raise exception 'Équipe invalide : %', v using errcode = 'invalid_parameter_value';
    end if;
    n := n + 1;
  end loop;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'analysis.team_overrides', 'recording', p_recording_id::text,
          jsonb_build_object('match_id', v_match, 'count', n));

  select id into v_job from public.jobs
   where recording_id = p_recording_id and type = 'stats' and status = 'queued'
   order by id limit 1;
  if v_job is null then
    insert into public.jobs (match_id, recording_id, type, max_attempts)
    values (v_match, p_recording_id, 'stats', 2)
    returning id into v_job;
  end if;
  return v_job;
end $$;
revoke all on function public.set_team_overrides(uuid, jsonb) from public, anon;
grant execute on function public.set_team_overrides(uuid, jsonb) to authenticated;

-- ─── c) Repères à plusieurs instants (E-050, D-31) ──────────────────────────
-- Un repère peut porter « t_ms » (instant dans l'aperçu, en millisecondes) ;
-- sans t_ms il vaut pour reference_ms. Jusqu'à 64 repères. La règle D-31
-- (3 repères si le poste est connu, 4 sinon, jamais trois alignés) est
-- vérifiée PAR INSTANT.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.recording_calibrations'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%jsonb_array_length(landmarks)%'
  loop
    execute format('alter table public.recording_calibrations drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.recording_calibrations add constraint recording_calibrations_landmarks_max64
  check (jsonb_typeof(landmarks) = 'array' and jsonb_array_length(landmarks) <= 64);

create or replace function public.check_recording_landmarks() returns trigger
language plpgsql set search_path = '' as $$
declare
  spot uuid;
  p jsonb;
  axes text;
  collinear boolean;
  inst bigint;
  cnt int;
begin
  for p in select value from jsonb_array_elements(new.landmarks) loop
    if not public.map_point_valid(p->'image') or not public.map_point_valid(p->'ground') then
      raise check_violation using message = 'Couple image et terrain invalide';
    end if;
    if p ? 't_ms' and (jsonb_typeof(p->'t_ms') <> 'number' or (p->>'t_ms')::numeric < 0) then
      raise check_violation using message = 'Instant de repère invalide';
    end if;
  end loop;

  if new.method = 'landmarks' then
    select m.camera_spot_id into spot
      from public.matches m join public.recordings r on r.match_id = m.id
     where r.id = new.recording_id;
    if jsonb_array_length(new.landmarks) = 0 then
      raise check_violation using message = 'Nombre de repères insuffisant (D-31)';
    end if;
    for inst, cnt in
      select coalesce(round((value->>'t_ms')::numeric)::bigint, new.reference_ms::bigint), count(*)
        from jsonb_array_elements(new.landmarks)
       group by 1
    loop
      if cnt < (case when spot is null then 4 else 3 end) then
        raise check_violation using message = format('Nombre de repères insuffisant à %s ms (D-31)', inst);
      end if;
      if spot is null then
        foreach axes in array array['ground', 'image'] loop
          with pts as (
            select e.value as pt, e.ordinality as i
              from jsonb_array_elements(new.landmarks) with ordinality e
             where coalesce(round((e.value->>'t_ms')::numeric)::bigint, new.reference_ms::bigint) = inst
          )
          select exists (
            select 1 from pts a join pts b on b.i > a.i join pts c on c.i > b.i
             where abs(((b.pt->axes->>0)::numeric - (a.pt->axes->>0)::numeric)
                      * ((c.pt->axes->>1)::numeric - (a.pt->axes->>1)::numeric)
                     - ((c.pt->axes->>0)::numeric - (a.pt->axes->>0)::numeric)
                      * ((b.pt->axes->>1)::numeric - (a.pt->axes->>1)::numeric)) < 0.00000001
          ) into collinear;
          if collinear then
            raise check_violation using message = format('Trois repères alignés à %s ms (D-31)', inst);
          end if;
        end loop;
      end if;
    end loop;
  end if;
  return new;
end $$;
