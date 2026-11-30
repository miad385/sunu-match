-- =====================================================================
-- SUNU MATCH — 0008_competitions
-- Sprint 2 phase B : types de compétition (ligue, coupe, tournoi,
-- navétanes, série amicale), phases, groupes, inscriptions d'équipes,
-- éligibilité paramétrable, classement calculé.
-- =====================================================================

-- ---------- Enrichissement de la table competitions ----------
alter table public.competitions
  add column kind text not null default 'tournament'
    check (kind in ('league','cup','tournament','navetanes','friendly_series')),
  add column starts_on date,
  add column ends_on date,
  -- Paramètres métier : éligibilité, points victoire/nul, etc.
  -- Ex. { "one_team_per_player": false } pour autoriser le cumul.
  add column settings jsonb not null default '{}'::jsonb;

-- ---------- Phases et groupes ----------
create table public.competition_phases (
  id             uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  name           text not null,
  idx            int not null default 1,
  kind           text not null default 'group' check (kind in ('league','group','knockout')),
  created_at     timestamptz not null default now(),
  unique (competition_id, idx)
);
create index competition_phases_comp_idx on public.competition_phases (competition_id);

create table public.competition_groups (
  id         uuid primary key default gen_random_uuid(),
  phase_id   uuid not null references public.competition_phases(id) on delete cascade,
  name       text not null,
  idx        int not null default 1,
  created_at timestamptz not null default now(),
  unique (phase_id, name)
);
create index competition_groups_phase_idx on public.competition_groups (phase_id);

-- ---------- Inscriptions d'équipes ----------
create table public.competition_teams (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  team_id        uuid not null references public.teams(id) on delete cascade,
  group_id       uuid references public.competition_groups(id) on delete set null,
  status         text not null default 'registered'
                 check (status in ('registered','confirmed','withdrawn','disqualified')),
  created_at     timestamptz not null default now(),
  primary key (competition_id, team_id)
);
create index competition_teams_team_idx on public.competition_teams (team_id);
create index competition_teams_group_idx on public.competition_teams (group_id);

-- ---------- Lecture d'une compétition (réutilisé par les politiques) ----------
create or replace function public.can_read_competition(p_comp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.competitions c
    where c.id = p_comp
      and c.deleted_at is null
      and (
        c.visibility = 'public'
        or (c.org_id is not null and public.is_org_member(c.org_id))
        or public.has_role('competition', c.id,
             array['organizer','admin','commissioner','referee','scorer','camera_operator','media']::text[])
      )
  )
$$;

-- ---------- Éligibilité paramétrable ----------
-- Par défaut, un joueur n'est aligné que dans UNE équipe d'une compétition
-- (règle des navétanes). Désactivable par compétition :
-- settings = {"one_team_per_player": false}.
create or replace function public.check_competition_team_eligibility()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_one_team boolean;
begin
  select coalesce((c.settings->>'one_team_per_player')::boolean, true)
    into v_one_team
    from public.competitions c
   where c.id = new.competition_id;

  if not coalesce(v_one_team, true) then
    return new;
  end if;

  if exists (
    select 1
    from public.team_members tm_new
    join public.team_members tm_other
      on tm_other.profile_id = tm_new.profile_id
     and tm_other.status = 'active'
    join public.competition_teams ct
      on ct.team_id = tm_other.team_id
     and ct.competition_id = new.competition_id
    where tm_new.team_id = new.team_id
      and tm_new.status = 'active'
      and ct.team_id <> new.team_id
      and ct.status in ('registered','confirmed')
  ) then
    raise exception 'Éligibilité : un joueur ne peut être inscrit que dans une seule équipe de cette compétition'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger trg_competition_team_eligibility
  before insert on public.competition_teams
  for each row execute function public.check_competition_team_eligibility();

-- ---------- RLS ----------
alter table public.competition_phases enable row level security;
alter table public.competition_groups enable row level security;
alter table public.competition_teams  enable row level security;

create policy competition_phases_select on public.competition_phases
  for select to anon, authenticated using (public.can_read_competition(competition_id));
create policy competition_phases_write on public.competition_phases
  for all to authenticated
  using (public.has_role('competition', competition_id, array['organizer','admin']::text[]))
  with check (public.has_role('competition', competition_id, array['organizer','admin']::text[]));

create policy competition_groups_select on public.competition_groups
  for select to anon, authenticated using (
    exists (select 1 from public.competition_phases p
            where p.id = phase_id and public.can_read_competition(p.competition_id))
  );
create policy competition_groups_write on public.competition_groups
  for all to authenticated
  using (
    exists (select 1 from public.competition_phases p
            where p.id = phase_id
              and public.has_role('competition', p.competition_id, array['organizer','admin']::text[]))
  )
  with check (
    exists (select 1 from public.competition_phases p
            where p.id = phase_id
              and public.has_role('competition', p.competition_id, array['organizer','admin']::text[]))
  );

create policy competition_teams_select on public.competition_teams
  for select to anon, authenticated using (public.can_read_competition(competition_id));
-- Inscription : le staff de la compétition, ou le manager/capitaine de
-- l'équipe qui s'inscrit elle-même (statut 'registered' à confirmer ensuite).
create policy competition_teams_insert on public.competition_teams
  for insert to authenticated with check (
    public.has_role('competition', competition_id, array['organizer','admin','commissioner']::text[])
    or public.has_role('team', team_id, array['manager','captain']::text[])
  );
create policy competition_teams_update on public.competition_teams
  for update to authenticated
  using (public.has_role('competition', competition_id, array['organizer','admin','commissioner']::text[]))
  with check (public.has_role('competition', competition_id, array['organizer','admin','commissioner']::text[]));
create policy competition_teams_delete on public.competition_teams
  for delete to authenticated
  using (public.has_role('competition', competition_id, array['organizer','admin','commissioner']::text[])
         or public.has_role('team', team_id, array['manager','captain']::text[]));

-- ---------- Classement calculé ----------
-- Basé sur les scores des matchs de la compétition. Les matchs 'cancelled'
-- (suppression logique d'un match de compétition, décision E) et les matchs
-- supprimés sont exclus. Barème 3/1/0 (paramétrage fin : à venir).
create view public.standings with (security_invoker = true) as
select
  m.competition_id,
  mt.team_id,
  min(mt.label)                                          as team_label,
  count(*)                                               as played,
  count(*) filter (where mt.score > opp.score)           as won,
  count(*) filter (where mt.score = opp.score)           as drawn,
  count(*) filter (where mt.score < opp.score)           as lost,
  coalesce(sum(mt.score), 0)                             as goals_for,
  coalesce(sum(opp.score), 0)                            as goals_against,
  coalesce(sum(mt.score), 0) - coalesce(sum(opp.score), 0) as goal_diff,
  3 * count(*) filter (where mt.score > opp.score)
    + count(*) filter (where mt.score = opp.score)       as points
from public.match_teams mt
join public.matches m on m.id = mt.match_id
join public.match_teams opp
  on opp.match_id = mt.match_id and opp.side <> mt.side
where m.competition_id is not null
  and m.status in ('ready','archived')
  and m.deleted_at is null
  and mt.team_id is not null
group by m.competition_id, mt.team_id;

grant select on public.standings to anon, authenticated;
