-- =============================================================================
-- SUNU MATCH — 0033_alpha_access
-- Liste des comptes autorisés à lancer l'analyse IA pendant l'alpha privée,
-- gérée par le super admin depuis la console (onglet Utilisateurs).
-- Règle : liste vide = ouvert à tout compte connecté ; liste non vide = seuls les
-- e-mails listés (et tout super admin, toujours) lancent du calcul GPU.
-- Les super admins et les comptes ayant déjà un match sont inscrits d'office.
-- =============================================================================
create table if not exists public.alpha_access (
  email      text primary key check (email = lower(trim(email)) and email like '%_@_%._%'),
  note       text,
  added_by   uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.alpha_access is
  'Alpha privée : e-mails autorisés à lancer l''analyse IA (GPU). Lecture/écriture par RPC super admin uniquement.';
alter table public.alpha_access enable row level security;
-- Aucune politique : accès uniquement via les fonctions security definer ci-dessous.

insert into public.alpha_access (email, note)
select lower(u.email), 'Super admin (ajouté automatiquement)'
  from public.platform_roles r
  join auth.users u on u.id = r.profile_id
 where r.role = 'super_admin' and u.email is not null
on conflict (email) do nothing;

-- Les comptes qui ont déjà créé un match gardent leur accès (testeurs en cours).
insert into public.alpha_access (email, note)
select distinct lower(u.email), 'Testeur existant (ajouté automatiquement)'
  from public.matches m
  join auth.users u on u.id = m.owner_id
 where u.email is not null
on conflict (email) do nothing;

-- Un super admin nommé plus tard rejoint aussi la liste automatiquement.
create or replace function public.alpha_access_add_super_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'super_admin' then
    insert into public.alpha_access (email, note)
    select lower(u.email), 'Super admin (ajouté automatiquement)'
      from auth.users u where u.id = new.profile_id and u.email is not null
    on conflict (email) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.alpha_access_add_super_admin() from public, anon, authenticated;
drop trigger if exists alpha_access_super_admin on public.platform_roles;
create trigger alpha_access_super_admin after insert on public.platform_roles
  for each row execute function public.alpha_access_add_super_admin();

-- Accès d'un utilisateur (appelé par dispatch-runpod avec la clé de service).
create or replace function public.alpha_access_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.alpha_access)
      or exists (select 1 from public.platform_roles r where r.profile_id = p_user and r.role = 'super_admin')
      or exists (
        select 1 from public.alpha_access a
          join auth.users u on lower(u.email) = a.email
         where u.id = p_user
      )
$$;
revoke all on function public.alpha_access_allowed(uuid) from public, anon, authenticated;
grant execute on function public.alpha_access_allowed(uuid) to service_role;

-- L'utilisateur connecté peut savoir s'il a accès (message clair avant l'envoi).
create or replace function public.my_alpha_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.alpha_access_allowed(auth.uid())
$$;
revoke all on function public.my_alpha_access() from public, anon;
grant execute on function public.my_alpha_access() to authenticated;

-- Console super admin : lister, ajouter, retirer.
create or replace function public.admin_alpha_list()
returns table (email text, note text, created_at timestamptz, has_account boolean, display_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Réservé au super administrateur' using errcode = 'insufficient_privilege';
  end if;
  return query
    select a.email, a.note, a.created_at, (u.id is not null), p.display_name
      from public.alpha_access a
      left join auth.users u on lower(u.email) = a.email
      left join public.profiles p on p.id = u.id
     order by a.created_at desc;
end $$;
revoke all on function public.admin_alpha_list() from public, anon;
grant execute on function public.admin_alpha_list() to authenticated;

create or replace function public.admin_alpha_add(p_email text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail invalide' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.alpha_access (email, note, added_by)
  values (v_email, nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (email) do update set note = coalesce(excluded.note, public.alpha_access.note);
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'alpha.add', 'alpha_access', v_email, jsonb_build_object('note', p_note));
end $$;
revoke all on function public.admin_alpha_add(text, text) from public, anon;
grant execute on function public.admin_alpha_add(text, text) to authenticated;

create or replace function public.admin_alpha_remove(p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if auth.uid() is null or not public.is_super_admin() or not public.admin_mode_active() then
    raise exception 'Mode administrateur requis' using errcode = 'insufficient_privilege';
  end if;
  delete from public.alpha_access where email = v_email;
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'alpha.remove', 'alpha_access', v_email, '{}'::jsonb);
end $$;
revoke all on function public.admin_alpha_remove(text) from public, anon;
grant execute on function public.admin_alpha_remove(text) to authenticated;
