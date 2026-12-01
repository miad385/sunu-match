# ADR-002 — Exceptions assumées aux conseillers Supabase

**Statut :** adoptée · **Date :** 2026-11-30

## Contexte
Après le premier `db push`, les règles des conseillers officiels (sécurité et
performance) ont été appliquées au schéma réel. Ce qui relevait de nos
migrations a été corrigé dans `0006_advisors.sql` (search_path des fonctions
utilitaires, index sur les clés étrangères). Trois alertes restantes ne sont
**pas** des défauts : ce sont des choix.

## Décisions et justifications

1. **Vues `profiles_public` et `my_provider_keys` en droits du définisseur**
   (alerte « security_definer_view »). C'est le mécanisme voulu : la RLS de
   `profiles` ne laisse lire que sa propre ligne, or l'interface doit afficher
   les noms des autres joueurs d'un match. La vue n'expose que des colonnes non
   sensibles (nom d'affichage, handle, avatar, poste, pied). Même logique pour
   `my_provider_keys`, qui ne montre que les libellés des clés, jamais les clés.
2. **`audit_log` : RLS activée sans aucune politique** (alerte
   « rls_enabled_no_policy »). Intentionnel : la table n'est accessible qu'à la
   service_role, qui contourne la RLS. Aucun client ne doit lire le journal.
3. **`pgcrypto` dans le schéma `public`** (alerte « extension_in_public_schema »,
   niveau info). Le déplacer dans le schéma `extensions` changerait la
   résolution de `gen_random_uuid()` selon le search_path de chaque rôle ;
   le risque de casser toutes les insertions dépasse le gain. À réévaluer
   lors d'une maintenance, avec tests.

## Ajout sprint 2 (phase B)

4. **Fonctions utilitaires security definer exécutables via l'API** (alertes
   « anon/authenticated_security_definer_function_executable » sur
   `has_role`, `can_read_match`, `is_org_member`, `admin_mode_active`, etc.).
   Intentionnel et sans fuite : ces fonctions sont appelées **par les
   politiques RLS**, ce qui exige le privilège EXECUTE pour le rôle qui
   interroge ; elles ne renvoient que des booléens ou le niveau de
   l'appelant, jamais de données d'autrui. Les vraies RPC métier sont
   accordées explicitement (`grant execute ... to authenticated`), et les
   fonctions de déclencheurs ont été verrouillées en `0014` (revoke sur
   `anon, authenticated` — les `revoke from public` seuls étaient
   inopérants à cause des DEFAULT PRIVILEGES de Supabase, qui accordent
   EXECUTE directement à `anon` et `authenticated`).
5. **`auth_leaked_password_protection`** (alerte, réglage Auth) : reste un
   réglage dashboard à activer manuellement, listé ci-dessous.

## Reste hors SQL (réglages dashboard, pas de migration)
- Authentication : activer la protection contre les mots de passe compromis
  (HaveIBeenPwned) et régler la durée d'expiration OTP.
- Storage : porter la limite globale de fichier à 5 Go dès le passage en Pro
  (l'offre gratuite plafonne à 50 Mo, ce qui bloque les vidéos de match).

## Conséquences
- Les vérifications futures des conseillers afficheront ces trois alertes :
  elles sont connues et documentées ici, ne pas les « corriger ».
- Les alertes réglages dashboard ci-dessus sont des actions manuelles à tracer
  dans `docs/00-ETAT-DU-PROJET.md`.
