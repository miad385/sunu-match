-- BROUILLON (audit QA du 09/12/2026, défaut QA-06) — NE PAS APPLIQUER sans l'accord de Miad.
-- Ce fichier ne s'applique jamais tel quel : une fois accepté, le copier en
-- supabase/migrations/0039_profiles_public_age_inconnu.sql, l'appliquer, puis
-- verrouiller avec `node scripts/relais-check.mjs --update-lock`.
--
-- Constat (vérifié en base le 09/12/2026) :
--   * la vue public.profiles_public (security_invoker = off) est lisible par `anon`
--     avec la clé publique présente dans le site ;
--   * son filtre `not is_minor(birth_year)` considère une année de naissance INCONNUE
--     comme majeure : 28 profils sur 32 n'ont pas d'année et sont donc exposés ;
--   * aucun écran du site n'interroge cette vue (grep src/ : seulement db.types.ts).
--
-- Correction proposée : protection des mineurs par défaut.
--   1. une année inconnue ne vaut pas majorité ;
--   2. plus d'accès anonyme (seuls les comptes connectés lisent la vue).
-- Conséquence : tests/rls.spec.ts « profiles_public masque les profils mineurs… »
-- doit renseigner une année de naissance adulte pour le compte « owner » (fixture),
-- et ajouter : anon refusé ; profil sans année non exposé.

create or replace view public.profiles_public with (security_invoker = off) as
  select id, display_name, handle, avatar_url, position, preferred_foot
  from public.profiles
  where birth_year is not null and not public.is_minor(birth_year);

revoke select on public.profiles_public from anon;
grant select on public.profiles_public to authenticated;

-- Contrôle après application (doit passer sans erreur) :
do $$
begin
  if has_table_privilege('anon', 'public.profiles_public', 'select') then
    raise exception 'QA-06 : anon lit encore profiles_public';
  end if;
  if exists (select 1 from public.profiles_public pp join public.profiles p using (id) where p.birth_year is null) then
    raise exception 'QA-06 : un profil sans année de naissance reste exposé';
  end if;
end $$;
