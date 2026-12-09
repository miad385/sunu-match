-- QA-11 : l'année de naissance est figée une fois saisie.
-- Sinon un mineur pourrait se déclarer majeur et sortir des protections
-- (annuaire recruteurs, demandes de contact, validation du tuteur).
-- Correction possible seulement par un tuteur rattaché ou le super admin,
-- via la fonction correct_birth_year (tracée dans audit_log).

create or replace function public.lock_birth_year()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.birth_year is not null
     and new.birth_year is distinct from old.birth_year
     and auth.uid() is not null                                  -- service_role / SQL admin : laissé passer
     and coalesce(current_setting('sunu.birth_year_fix', true), '') <> 'on' then
    raise exception 'L''année de naissance ne peut plus être modifiée. Demande à ton tuteur ou à l''équipe SUNU MATCH.'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
revoke all on function public.lock_birth_year() from public, anon, authenticated;

drop trigger if exists profiles_lock_birth_year on public.profiles;
create trigger profiles_lock_birth_year
  before update of birth_year on public.profiles
  for each row execute function public.lock_birth_year();

create or replace function public.correct_birth_year(p_profile uuid, p_year int)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old int;
begin
  if not (public.is_super_admin()
          or exists (select 1 from public.profile_guardians g
                      where g.profile_id = p_profile and g.guardian_id = auth.uid())) then
    raise exception 'Seul un tuteur rattaché ou le super admin peut corriger l''année de naissance'
      using errcode = 'insufficient_privilege';
  end if;
  if p_year is not null and (p_year < 1930 or p_year > extract(year from now())::int) then
    raise exception 'Année de naissance invalide' using errcode = 'check_violation';
  end if;
  select birth_year into v_old from public.profiles where id = p_profile for update;
  if not found then
    raise exception 'Profil introuvable' using errcode = 'no_data_found';
  end if;
  perform set_config('sunu.birth_year_fix', 'on', true);
  update public.profiles set birth_year = p_year where id = p_profile;
  perform set_config('sunu.birth_year_fix', '', true);
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'profile.birth_year_fix', 'profiles', p_profile::text,
          jsonb_build_object('old', v_old, 'new', p_year));
end $$;
revoke all on function public.correct_birth_year(uuid, int) from public, anon;
grant execute on function public.correct_birth_year(uuid, int) to authenticated;
