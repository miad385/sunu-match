-- =====================================================================
-- SUNU MATCH — 0002_rls
-- Sécurité au niveau des lignes sur TOUTES les tables + fonctions d'accès.
--
-- CORRECTION IMPORTANTE par rapport au cahier des charges initial :
-- la visibilité 'link' n'est PAS accordée par une politique RLS. Une
-- politique ne peut pas vérifier que l'appelant « connaît le lien » : un
-- simple `select * from matches` lui renverrait alors tous les matchs
-- partagés par lien de toute la plateforme. Le partage par lien passe donc
-- par la fonction match_by_code() ci-dessous, qui ne renvoie que le match
-- dont le code exact est fourni.
-- =====================================================================

-- ---------- Fonctions d'accès (security definer, search_path verrouillé) ----------
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.profile_id = auth.uid()
  )
$$;

create or replace function public.is_org_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.profile_id = auth.uid()
      and m.role in ('owner','admin')
  )
$$;

create or replace function public.is_my_lineup(p_lineup uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.match_lineups l
    where l.id = p_lineup and l.profile_id = auth.uid()
  )
$$;

-- Lecture d'un match : public, ou propriétaire, ou membre de l'organisation,
-- ou joueur aligné, ou membre d'une équipe alignée.
create or replace function public.can_read_match(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m
    where m.id = p_match
      and (
        m.visibility = 'public'
        or m.owner_id = auth.uid()
        or (m.owner_org_id is not null and public.is_org_member(m.owner_org_id))
        or exists (select 1 from public.match_lineups l
                   where l.match_id = m.id and l.profile_id = auth.uid())
        or exists (select 1 from public.match_teams mt
                   join public.team_members tm on tm.team_id = mt.team_id
                   where mt.match_id = m.id and tm.profile_id = auth.uid())
      )
  )
$$;

-- Écriture d'un match : propriétaire ou administrateur de l'organisation.
create or replace function public.can_write_match(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m
    where m.id = p_match
      and (
        m.owner_id = auth.uid()
        or (m.owner_org_id is not null and public.is_org_admin(m.owner_org_id))
      )
  )
$$;

-- Partage par lien : le code exact, et rien d'autre.
create or replace function public.match_by_code(p_code text)
returns setof public.matches language sql stable security definer set search_path = '' as $$
  select * from public.matches
  where join_code = p_code and visibility in ('link','public')
  limit 1
$$;
revoke all on function public.match_by_code(text) from public;
grant execute on function public.match_by_code(text) to anon, authenticated;

-- ---------- Profils publics (expose uniquement les champs non sensibles) ----------
create view public.profiles_public with (security_invoker = off) as
  select id, display_name, handle, avatar_url, position, preferred_foot
  from public.profiles;
grant select on public.profiles_public to anon, authenticated;

create view public.my_provider_keys with (security_invoker = off) as
  select id, provider, label, is_default, created_at
  from public.provider_keys
  where owner_id = auth.uid();
grant select on public.my_provider_keys to authenticated;

-- ---------- Activation de la RLS sur toutes les tables ----------
alter table public.profiles            enable row level security;
alter table public.organizations       enable row level security;
alter table public.org_members         enable row level security;
alter table public.teams               enable row level security;
alter table public.team_members        enable row level security;
alter table public.pitch_profiles      enable row level security;
alter table public.venues              enable row level security;
alter table public.competitions        enable row level security;
alter table public.matches             enable row level security;
alter table public.match_teams         enable row level security;
alter table public.match_lineups       enable row level security;
alter table public.recordings          enable row level security;
alter table public.recording_segments  enable row level security;
alter table public.calibrations        enable row level security;
alter table public.jobs                enable row level security;
alter table public.tracking_artifacts  enable row level security;
alter table public.player_identities   enable row level security;
alter table public.events              enable row level security;
alter table public.possession_segments enable row level security;
alter table public.player_match_stats  enable row level security;
alter table public.match_stats         enable row level security;
alter table public.clips               enable row level security;
alter table public.live_sessions       enable row level security;
alter table public.subscriptions       enable row level security;
alter table public.credits_ledger      enable row level security;
alter table public.provider_keys       enable row level security;
alter table public.consents            enable row level security;
alter table public.blur_requests       enable row level security;
alter table public.audit_log           enable row level security;

-- ---------- Profils ----------
create policy profiles_select_self on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_insert_self on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy profiles_update_self on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- ---------- Organisations ----------
create policy orgs_select_all on public.organizations
  for select to anon, authenticated using (true);
create policy orgs_insert_own on public.organizations
  for insert to authenticated with check (owner_id = auth.uid());
create policy orgs_update_admin on public.organizations
  for update to authenticated using (public.is_org_admin(id)) with check (public.is_org_admin(id));

create policy org_members_select on public.org_members
  for select to authenticated using (profile_id = auth.uid() or public.is_org_member(org_id));
create policy org_members_write_admin on public.org_members
  for all to authenticated using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));

-- ---------- Équipes ----------
create policy teams_select_all on public.teams
  for select to anon, authenticated using (true);
create policy teams_insert_auth on public.teams
  for insert to authenticated with check (created_by = auth.uid());
create policy teams_update_owner on public.teams
  for update to authenticated
  using (created_by = auth.uid() or (org_id is not null and public.is_org_admin(org_id)))
  with check (created_by = auth.uid() or (org_id is not null and public.is_org_admin(org_id)));

create policy team_members_select on public.team_members
  for select to authenticated using (
    profile_id = auth.uid()
    or exists (select 1 from public.teams t
               where t.id = team_id
                 and (t.created_by = auth.uid()
                      or (t.org_id is not null and public.is_org_member(t.org_id))))
  );
create policy team_members_write on public.team_members
  for all to authenticated using (
    exists (select 1 from public.teams t
            where t.id = team_id
              and (t.created_by = auth.uid()
                   or (t.org_id is not null and public.is_org_admin(t.org_id))))
  ) with check (
    exists (select 1 from public.teams t
            where t.id = team_id
              and (t.created_by = auth.uid()
                   or (t.org_id is not null and public.is_org_admin(t.org_id))))
  );

-- ---------- Terrains et lieux (référentiel partagé) ----------
create policy pitch_select_all on public.pitch_profiles
  for select to anon, authenticated using (true);
create policy pitch_insert_auth on public.pitch_profiles
  for insert to authenticated with check (created_by = auth.uid() or created_by is null);
create policy pitch_update_own on public.pitch_profiles
  for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

create policy venues_select_all on public.venues
  for select to anon, authenticated using (true);
create policy venues_insert_auth on public.venues
  for insert to authenticated with check (created_by = auth.uid() or created_by is null);
create policy venues_update_own on public.venues
  for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

-- ---------- Compétitions ----------
create policy competitions_select on public.competitions
  for select to anon, authenticated using (
    visibility = 'public' or (org_id is not null and public.is_org_member(org_id))
  );
create policy competitions_write_admin on public.competitions
  for all to authenticated
  using (org_id is not null and public.is_org_admin(org_id))
  with check (org_id is not null and public.is_org_admin(org_id));

-- ---------- Matchs ----------
create policy matches_select on public.matches
  for select to anon, authenticated using (public.can_read_match(id));
create policy matches_insert_own on public.matches
  for insert to authenticated with check (owner_id = auth.uid());
create policy matches_update_owner on public.matches
  for update to authenticated using (public.can_write_match(id)) with check (public.can_write_match(id));
create policy matches_delete_owner on public.matches
  for delete to authenticated using (owner_id = auth.uid());

create policy match_teams_select on public.match_teams
  for select to anon, authenticated using (public.can_read_match(match_id));
create policy match_teams_write on public.match_teams
  for all to authenticated using (public.can_write_match(match_id)) with check (public.can_write_match(match_id));

create policy match_lineups_select on public.match_lineups
  for select to anon, authenticated using (public.can_read_match(match_id) or profile_id = auth.uid());
create policy match_lineups_write on public.match_lineups
  for all to authenticated using (public.can_write_match(match_id)) with check (public.can_write_match(match_id));

-- ---------- Captation ----------
create policy recordings_select on public.recordings
  for select to anon, authenticated using (public.can_read_match(match_id));
create policy recordings_write on public.recordings
  for all to authenticated using (public.can_write_match(match_id)) with check (public.can_write_match(match_id));

create policy segments_select on public.recording_segments
  for select to authenticated using (
    exists (select 1 from public.recordings r where r.id = recording_id and public.can_read_match(r.match_id))
  );
create policy segments_write on public.recording_segments
  for all to authenticated using (
    exists (select 1 from public.recordings r where r.id = recording_id and public.can_write_match(r.match_id))
  ) with check (
    exists (select 1 from public.recordings r where r.id = recording_id and public.can_write_match(r.match_id))
  );

create policy calibrations_select on public.calibrations
  for select to authenticated using (
    exists (select 1 from public.recordings r where r.id = recording_id and public.can_read_match(r.match_id))
  );
create policy calibrations_write_manual on public.calibrations
  for insert to authenticated with check (
    method in ('manual','assisted')
    and exists (select 1 from public.recordings r where r.id = recording_id and public.can_write_match(r.match_id))
  );

-- ---------- File de travaux : lecture seule pour le propriétaire du match ----------
create policy jobs_select_owner on public.jobs
  for select to authenticated using (match_id is not null and public.can_write_match(match_id));
-- Aucune politique d'écriture : seul le service_role (qui contourne la RLS) écrit ici.

create policy artifacts_select on public.tracking_artifacts
  for select to authenticated using (public.can_write_match(match_id));

-- ---------- Résultats ----------
create policy identities_select on public.player_identities
  for select to anon, authenticated using (public.can_read_match(match_id));
create policy identities_update_assisted on public.player_identities
  for update to authenticated using (public.can_write_match(match_id)) with check (public.can_write_match(match_id));

create policy events_select on public.events
  for select to anon, authenticated using (public.can_read_match(match_id));

create policy possession_select on public.possession_segments
  for select to anon, authenticated using (public.can_read_match(match_id));

-- Règle n°3 : un joueur accède TOUJOURS à ses propres statistiques.
create policy player_stats_select on public.player_match_stats
  for select to anon, authenticated using (public.can_read_match(match_id) or public.is_my_lineup(lineup_id));

create policy match_stats_select on public.match_stats
  for select to anon, authenticated using (public.can_read_match(match_id));

-- Règle n°3 : un joueur accède TOUJOURS à ses propres clips.
create policy clips_select on public.clips
  for select to anon, authenticated using (
    public.can_read_match(match_id) or (lineup_id is not null and public.is_my_lineup(lineup_id))
  );

create policy live_select on public.live_sessions
  for select to anon, authenticated using (public.can_read_match(match_id));
create policy live_write on public.live_sessions
  for all to authenticated using (public.can_write_match(match_id)) with check (public.can_write_match(match_id));

-- ---------- Comptes et crédits ----------
create policy subs_select_own on public.subscriptions
  for select to authenticated using (
    owner_id = auth.uid() or (owner_org_id is not null and public.is_org_member(owner_org_id))
  );

create policy credits_select_own on public.credits_ledger
  for select to authenticated using (
    owner_id = auth.uid() or (owner_org_id is not null and public.is_org_admin(owner_org_id))
  );

-- provider_keys : AUCUNE politique de lecture, même pour le propriétaire.
-- La liste des clés passe par la vue my_provider_keys (libellés seulement).
create policy keys_insert_own on public.provider_keys
  for insert to authenticated with check (
    owner_id = auth.uid() or (owner_org_id is not null and public.is_org_admin(owner_org_id))
  );
create policy keys_delete_own on public.provider_keys
  for delete to authenticated using (
    owner_id = auth.uid() or (owner_org_id is not null and public.is_org_admin(owner_org_id))
  );

-- ---------- Conformité ----------
create policy consents_select_own on public.consents
  for select to authenticated using (profile_id = auth.uid());
create policy consents_insert_own on public.consents
  for insert to authenticated with check (profile_id = auth.uid());
create policy consents_update_own on public.consents
  for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy blur_insert_self on public.blur_requests
  for insert to authenticated with check (
    profile_id = auth.uid() or public.is_my_lineup(lineup_id)
  );
create policy blur_select on public.blur_requests
  for select to authenticated using (profile_id = auth.uid() or public.can_write_match(match_id));

-- audit_log : aucune politique. Service_role uniquement.

-- ---------- Protection des mineurs ----------
-- Un match ne peut pas devenir public s'il aligne un mineur sans consentement
-- du représentant légal. Vérifié en base, pas seulement dans l'interface.
create or replace function public.check_minor_consent_before_public()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_blocked int;
begin
  if new.visibility = 'public' and (old.visibility is distinct from 'public') then
    select count(*) into v_blocked
    from public.match_lineups l
    join public.profiles p on p.id = l.profile_id
    where l.match_id = new.id
      and public.is_minor(p.birth_year)
      and not exists (
        select 1 from public.consents c
        where c.profile_id = p.id
          and c.kind = 'minor_guardian'
          and c.granted
          and c.revoked_at is null
      );
    if v_blocked > 0 then
      raise exception 'Visibilité publique refusée : % mineur(s) aligné(s) sans consentement du représentant légal', v_blocked
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;

create trigger trg_minor_consent
  before update of visibility on public.matches
  for each row execute function public.check_minor_consent_before_public();
