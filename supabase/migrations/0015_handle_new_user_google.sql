-- =====================================================================
-- SUNU MATCH — 0015_handle_new_user_google
-- Sprint 2 phase C : Google OAuth n'envoie PAS « display_name » mais
-- « full_name » (ou « name ») et « avatar_url » (ou « picture »).
-- Sans cette correction, un compte créé via Google hérite d'un nom
-- d'affichage dérivé de l'e-mail et d'aucun avatar.
-- Les fournisseurs couverts : Google, Facebook (name/picture),
-- et l'inscription par e-mail (display_name), par ordre de priorité.
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, phone, avatar_url)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data->>'display_name',
      new.raw_user_meta_data->>'full_name',
      new.raw_user_meta_data->>'name',
      split_part(coalesce(new.email, new.phone, 'joueur'), '@', 1)
    ),
    new.phone,
    coalesce(
      new.raw_user_meta_data->>'avatar_url',
      new.raw_user_meta_data->>'picture'
    )
  )
  on conflict (id) do nothing;

  insert into public.credits_ledger (owner_id, delta, reason)
  values (new.id, 100, 'bienvenue');

  insert into public.subscriptions (owner_id, plan)
  values (new.id, 'free');

  return new;
end $$;

-- Fonction de déclencheur : jamais appelable via l'API (cf. 0014 —
-- les DEFAULT PRIVILEGES de Supabase accordent EXECUTE à anon et
-- authenticated ; create or replace conserve les privilèges, on
-- ré-applique par sécurité).
revoke execute on function public.handle_new_user() from public, anon, authenticated;
