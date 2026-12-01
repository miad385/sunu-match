# ÉTAT DU PROJET — SUNU MATCH / eAfrica Vision
**Dernière mise à jour :** 30/11/2026, 23 h 45 (Dakar) · **Dépôt :** `miad385/sunu-match` · **Branche :** `sprint-2-roles`

> Ce fichier est la source de vérité sur l'avancement. **Tout agent qui reprend
> le projet le lit en premier, avant AGENTS.md.** Il est à mettre à jour à la fin
> de chaque session de travail.

---

## 1. Ce qui existe et fonctionne

### Base de données — ✅ appliquée et **prouvée étanche** (sprints 1b + 2 phases B/C)
15 migrations appliquées sur le projet `sunu-match` (ref `vxhxqqcsumbnazxourqe`,
org « miad bis », Ireland) : 0001 à 0006 (sprint 1b), 0007 à 0014 (sprint 2
phase B — rôles, compétitions, invitations, scores, mode admin), puis 0015
(sprint 2 phase C — `handle_new_user` lit `full_name`/`name` et
`avatar_url`/`picture` des métadonnées Google, vérifiée par un test réel avec
création puis suppression d'un profil « Moussa Diop Test » + avatar).

- `tests/rls.spec.ts` — **33/33 verts** (sprint 1b, inchangés, toujours verts
  après les `create or replace` de `can_read_match` / `can_write_match`).
- `tests/rls-roles.spec.ts` — **24/24 verts** (sprint 2) : super admin hors
  mode = tiers, mode admin actif/expiré/journalisé, invitations expirée /
  révoquée / épuisée / acceptée, escalade à deux contrôles, équipes privées,
  et un test par décision validée A–G (capitaines, score, héritage,
  suppression logique, stats coéquipiers, représentant légal).
- `scripts/seed.ts` / `scripts/purge-seed.ts` — seed de démonstration et purge
  prouvée (sprint 1b).
- `src/lib/db.types.ts` — types régénérés depuis le schéma réel (0007+ compris) ;
  `npm run build` et `npm run lint` **verts**.

**Sprint 2 phase B — livré en base :**
- `docs/09-roles-et-permissions.md` **validée** (décisions A–G intégrées) :
  matrice rôles × portées faisant foi.
- Rôles par portée : `platform_roles`, `competition_staff`, `match_staff`,
  `org_members.role` élargi (+ manager, media), `team_members.roles text[]`
  (droits = UNION, ADR-004), capitaines uniques (équipe et match).
- Mode admin : `admin_sessions` (2 h), RPC `enable_admin_mode` /
  `disable_admin_mode`, journalisation dans `audit_log` ; politiques
  `admin_mode_active()` (jamais `is_super_admin()`) + mode support lecture
  seule sur les 38 tables.
- `has_role(scope, id, rôles[])` unique, avec héritage org → compétition ;
  compétitions sans organisation créables (créateur = organizer par trigger).
- Compétitions : type (ligue/coupe/tournoi/navétanes/série amicale), phases,
  groupes, `competition_teams`, éligibilité paramétrable (un joueur = une
  équipe par défaut), vue `standings` calculée (matchs `cancelled` exclus).
- Invitations : jeton **haché** (sha256), `create_invitation` /
  `accept_invitation` / `revoke_invitation`, journalisées ; escalade =
  2 contrôles cumulatifs (capacité matrice + niveau).
- Score : hiérarchie `validated > manual > assisted > auto`, `score_set_by`,
  jamais valider sa propre saisie, amical validé à 2 capitaines
  (`match_score_confirmations`), RPC `propose_score` / `validate_score`.
- Suppression logique : `deleted_at` × 4 tables ; match de compétition →
  statut `cancelled` (reste au calendrier, sort du classement) ; RPC
  `soft_delete_*` journalisées.
- Représentants légaux : `profile_guardians` + politiques consentements.
- Terrains : conception seulement, **rien en base** (ADR-003).

**Corrections de phase B (lignes fautives corrigées, jamais de régénération) :**
- `0011` : `has_role` / `my_role_level` passés en VOLATILE (snapshot STABLE).
- `0012` : `competitions.created_by` + politique SELECT — l'INSERT ...
  RETURNING ne voit pas la ligne staff créée par le déclencheur dans le même
  statement (vérifié empiriquement) ; la politique devait reposer sur la
  ligne elle-même.
- `0013` : `propose_score` — la validation à 2 capitaines aligne désormais le
  score sur le score confirmé (incohérence détectée par les tests).
- `0014` : revoke EXECUTE des fonctions de déclencheurs sur
  `anon, authenticated` (les DEFAULT PRIVILEGES de Supabase accordent
  EXECUTE directement : `revoke from public` seul est inopérant).

### Application web (PWA) — ✅ déployée en **prévisualisation** (phases C/D/E livrées)
Prévisualisation : `https://6b0e0827eaddac90a12dec32--sunu-match.netlify.app`
⚠️ derrière le SSO d'équipe Netlify (décision utilisateur en attente).
Bundle vérifié : aucune clé service_role côté client.
`src/lib/capture.ts` et `src/lib/upload.ts` : non touchés (partie délicate).

**Sprint 2 phases C/D/E — livré côté front :**
- **Phase C (auth)** : écran de connexion à 3 onglets — Google (OAuth,
  prêt côté code ; reste la configuration console Google §10.1), lien
  magique e-mail, téléphone OTP (note « en attente du fournisseur »).
  `docs/10-authentification.md` : procédure Google OAuth (~15 min),
  dette SMTP, 2 options SMS avec prix HT (Vonage 0,41934 € HT/SMS ;
  Twilio 0,5506 $ HT/SMS), partage wa.me, liaison d'identités.
- **Phase D** : `scripts/bootstrap-admin.ts` (idempotent) écrit — dotera
  le compte Mohamed (super_admin, owner SN Boys, organizer Coupe SN Boys
  2026, manager+captain, joueur ×2, camera_operator + scorer, crédits).
  **Non exécutable tant que Mohamed ne s'est pas connecté une fois par
  Google** (le script refuse de créer le compte).
- **Phase E** : sélecteur d'espace (`src/lib/roles.ts` + `src/routes/Spaces.tsx`)
  avec 4 tableaux de bord (joueur / équipe / organisation / compétition
  avec classement `standings`), écran Inviter (`Invite.tsx` : création de
  lien `/inviter/<jeton>` + bouton WhatsApp wa.me, liste et révocation),
  page d'acceptation (`AcceptInvite.tsx`), console admin (`Admin.tsx` :
  sessions + audit), bandeau mode admin/support (`AdminBanner.tsx`,
  rafraîchi 30 s). Navigation : Espaces · Inviter · Déconnexion.
  **Lint + build + 57/57 tests verts après ces ajouts.**

### Worker d'analyse — **39 tests verts** (dont 15 avec ffmpeg réel)
`worker/` : ingestion, géométrie, événements, rendu — inchangés en phase B.
`detect.py`/`track.py` : non exécutés (poids + GPU). Modal : non déployé.

### Infrastructure
| Service | État |
|---------|------|
| **GitHub** | ✅ `miad385/sunu-match` ; sprint 1b mergé (PR #1) ; branche `sprint-2-roles` active |
| **Netlify** | ✅ prévisualisation en ligne. 🔴 SSO d'équipe actif (décision utilisateur, §3). |
| **Supabase** | ✅ 14 migrations appliquées, 57 tests RLS verts. CLI v3.4.0 (`--remote`). |
| **Modal (GPU)** | ❌ compte non créé. Bloquant seulement pour l'inférence. |
| **Cloudflare R2 / Stream** | ❌ non configuré. |
| **Serveur SSK 3 To** | ❌ tunnel non configuré. |

---

## 2. Décisions d'architecture

| # | Décision | Pourquoi |
|---|----------|----------|
| ADR-001 | Visibilité « par lien » hors RLS, via `match_by_code()` | Prouvée par test (33/33). |
| ADR-002 | Exceptions assumées aux conseillers Supabase (+ ajout sprint 2 : fonctions utilitaires exécutables, grants déclencheurs) | Voir `docs/adr/002-*.md`. |
| ADR-003 | **Terrains : conception seulement, rien en base au sprint 2** | Modèle venues/pitches/slots/bookings arrêté ; vigilances double réservation (contrainte d'exclusion) et prix HT. |
| ADR-004 | **Rôles d'équipe en `text[]`, droits = UNION** | Pas de « rôle le plus haut » ; `roles = '{}'` = joueur simple ; capitaines uniques par index partiels. |
| ADR-005 | **Clips des matchs non publics par URL signée ≤ 15 min** | Le bucket `clips` est public aujourd'hui : faille latente. Tant que la Edge Function de signature n'existe pas, aucun clip de match privé n'est envoyé (le match SN Boys reste local). |
| Décisions A–G | Voir `docs/09-roles-et-permissions.md` §5 | Validées au point d'arrêt A du sprint 2. |

---

## 3. La prochaine action, dans l'ordre

1. **Phase F (en cours)** : worker local sur la vidéo du match SN Boys
   (dimensions non confirmées : ingestion lancée en 105×68 **estimé**,
   principe n°2) → `docs/bench.md` ; match créé en PRIVÉ ; ADR clips non
   publics par URL signée. Note : la copie `data/raw/snboys-match.mp4`
   avait été tronquée (948 Mo / 1 533 Mo, « moov atom not found ») —
   recopiée et vérifiée complète (556 s, h264 2332×1080 @ 60 i/s, AAC).
2. 🔴 **Décision SMS** (utilisateur) : (a) pas de SMS au lancement ;
   (b) Vonage 0,41934 € HT/SMS ; (c) Twilio 0,5506 $ HT/SMS
   (`docs/10-authentification.md` §3).
3. 🔴 **Google OAuth** (utilisateur, ~15 min) : procédure
   `docs/10-authentification.md` §1, puis connexion une fois, puis
   exécution de `scripts/bootstrap-admin.ts`.
4. **Décision SSO Netlify** (utilisateur) : sinon aucun joueur ne peut
   ouvrir la prévisualisation.
5. **Réglages dashboard Supabase** (manuels) : Storage → 5 Go (au passage
   Pro) ; Auth → protection mots de passe compromis, expiration OTP.
6. 🔴 Validation juridique (droit à l'image, mineurs, CDP) avant ouverture
   publique.

---

## 4. Ce qui n'a jamais été vérifié et reste à prouver

- ✅ ~~Migrations sur une vraie base~~ — prouvé (57/57 dont 33 sprint 1b).
- 🔵 La capture mobile n'a jamais tourné sur un vrai téléphone (risque iOS).
- 🔵 `detect.py` et `track.py` n'ont jamais vu une image de match réel.
- 🔵 La prévisualisation Netlify n'a pas été ouverte dans un navigateur réel
  (mur SSO) : erreurs console non vérifiées.
- 🔵 Les invitations et le mode admin sont câblés à l'interface (phase E) ;
  les RPC `propose_score` / `validate_score` restent prouvées par tests
  d'intégration mais sans écran de saisie de score.
- 🟡 Les seuils des règles d'événements sont des hypothèses raisonnées.
- 🔴 Aucune validation juridique. **Obligatoire avant mise en ligne publique.**
