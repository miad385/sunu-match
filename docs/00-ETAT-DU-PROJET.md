# ÉTAT DU PROJET — SUNU MATCH / eAfrica Vision
**Dernière mise à jour :** 30/11/2026, 22 h (Dakar) · **Dépôt :** `miad385/sunu-match` · **Branche :** `sprint-1b-exec`

> Ce fichier est la source de vérité sur l'avancement. **Tout agent qui reprend
> le projet le lit en premier, avant AGENTS.md.** Il est à mettre à jour à la fin
> de chaque session de travail.

---

## 1. Ce qui existe et fonctionne

### Base de données — ✅ appliquée et **prouvée étanche**
6 migrations appliquées sur le projet `sunu-match` (ref `vxhxqqcsumbnazxourqe`,
org « miad bis », Ireland) : 0001 à 0005 du premier coup, sans erreur, puis
`0006_advisors.sql` (search_path verrouillé sur `is_minor`/`safe_uuid`, 32 index
de clés étrangères). `supabase db lint` : **aucune erreur**.

- `tests/rls.spec.ts` — **33/33 verts contre la vraie base** : 25 accès interdits
  refusés (dont ADR-001 : énumération des matchs « par lien » = 0 ligne),
  6 accès légitimes, 2 tests du déclencheur mineurs.
- `scripts/seed.ts` — base de démonstration en place : 2 organisations, 4 équipes,
  25 comptes + 5 invités, 3 mineurs, 3 matchs (11v11 / 8v8 / 5v5). Marque `[SEED]`
  et domaine `@seed.sunu-match.test` partout.
- `scripts/purge-seed.ts` — **testé** : supprime tout le seed, compteurs à 0.
- `src/lib/db.types.ts` — types générés depuis le schéma réel ; `src/lib/types.ts`
  ne fait plus que les réexporter (fini les types écrits à la main).
- `npm run build` — **vert** avec les types réels.

### Application web (PWA) — ✅ déployée en **prévisualisation**
`src/` — 1 856 lignes. Build vert, service worker généré, 528 Ko en pré-cache.
Prévisualisation : `https://6b0deef5c693949702c85c49--sunu-match.netlify.app`
⚠️ derrière le SSO d'équipe Netlify (voir §3, point 1). Bundle vérifié : URL
Supabase bien inlinée, **aucune clé service_role** côté client.
REST Supabase vérifié : répond 200 avec les données seed.
`netlify.toml` corrigé : `publish = "dist"` (était `apps/web/dist`, vestige
d'un monorepo qui n'existe pas — le build Netlify aurait publié du vide).

- `src/lib/capture.ts` — capture segmentée toutes les 5 min, voie native iOS automatique
- `src/lib/upload.ts` — file persistée en IndexedDB, reprise TUS par morceaux de 6 Mo, mode Wi-Fi seulement
- `src/lib/formats.ts` — profils de terrain du 1v1 au 11v11
- `src/components/StatValue.tsx` — **règle produit : toute statistique affiche sa confiance**
- `src/components/PitchRadar.tsx` — radar 2D aux dimensions réelles du terrain

### Worker d'analyse — écrit et **testé : 39 tests verts**
`worker/` — utilisable **sans GPU et sans poids de modèle** (venv local `.venv`) :

| Module | État | Testé |
|--------|------|-------|
| `ingest.py` | recollage, proxy 720p, HLS 480p/720p, vignettes, **énergie audio**, indice de stabilité | ✅ 7 tests sur vrais fichiers ffmpeg |
| `geometry.py` | homographie RANSAC, lissage temporel, échelle anthropométrique, Kalman, distances | ✅ 13 tests (reprojection < 50 cm) |
| `events.py` | porteur, possession, passes, tirs, buts à triple confirmation, xG | ✅ 11 tests |
| `render.py` | temps forts, clips 16:9 / 9:16 / 1:1, habillage | ✅ 8 tests sur vrais fichiers |
| `detect.py` | RF-DETR, fenêtre glissante pour le ballon | structure écrite, **non exécutée** (poids + GPU) |
| `track.py` | association au plus proche voisin, rejet hors terrain | vérifié à la main, pas de test formel |
| `Dockerfile`, `modal_app.py` | image CUDA, application Modal GPU L4 | **non déployé** |

### Infrastructure
| Service | État |
|---------|------|
| **GitHub** | ✅ `miad385/sunu-match` ; branche `sprint-1b-exec`, PR à ouvrir en fin de session |
| **Netlify** | ✅ site `sunu-match` lié, variables `VITE_*` définies, **prévisualisation en ligne**. 🔴 SSO d'équipe actif : la page exige une connexion Netlify — bloque tout test joueur (décision utilisateur, voir §3). |
| **Supabase** | ✅ **débloqué** — 6 migrations appliquées, RLS prouvée, seed en place. CLI passée en v3.4.0 (`--remote` désormais requis pour `db push`/`migration list`). |
| **Modal (GPU)** | ❌ compte non créé. Bloquant seulement pour l'inférence. |
| **Cloudflare R2 / Stream** | ❌ non configuré. Bloquant pour la diffusion et le live. |
| **Serveur SSK 3 To** | ❌ tunnel non configuré. Le code a un repli automatique vers R2. |

---

## 2. Décisions d'architecture prises en cours de route

| # | Décision | Pourquoi |
|---|----------|----------|
| ADR-001 | **La visibilité « par lien » ne passe pas par une politique RLS** mais par la fonction `match_by_code()` | Voir `docs/adr/001-*.md`. Prouvée par test sur la vraie base (33/33). |
| ADR-002 | **Exceptions assumées aux conseillers Supabase** : vues définisseur (`profiles_public`, `my_provider_keys`), `audit_log` sans politique, pgcrypto en `public` | Voir `docs/adr/002-*.md`. Ne pas « corriger » ces trois alertes. |
| — | Colonne générée `is_minor` remplacée par une **fonction immuable** | `now()` n'est pas immutable : PostgreSQL refuse une colonne générée qui l'utilise. |
| — | Un tir exige une **signature de frappe** (porteur récent ou accélération nette) | Sans ça, un dégagement de gardien de 80 m était compté comme un tir dès son entrée dans la zone des 40 m. |
| — | Textes incrustés : **échappement drawtext** obligatoire | Une apostrophe droite ouvre une chaîne dans la syntaxe des filtres ffmpeg. Et `drawtext` utilise `W`/`H`/`text_w`, pas `iw`/`ih`. |
| — | **R2 pour la VOD, Cloudflare Stream réservé au live** | L'egress R2 est gratuit ; via Stream, 10 vues d'un match coûteraient 10 fois le reste du traitement. |
| — | **Supabase Pro requis** dès les uploads vidéo | L'offre gratuite plafonne à 50 Mo par fichier. Les buckets 0004 déclarent 5 Go : acceptés, mais la limite globale du projet reste à relever (manuel, dashboard). |
| — | PostgREST aligne les inserts groupés sur l'union des clés | Une clé absente devient `null`, pas la valeur par défaut SQL : toujours renseigner les colonnes `not null` dans chaque objet d'un insert groupé (bug seed corrigé). |

---

## 3. La prochaine action, dans l'ordre

1. **Décision SSO Netlify** (utilisateur) : désactiver l'obligation de connexion
   de l'équipe sur le site `sunu-match` (Site settings → Access control), sinon
   aucun joueur ne peut ouvrir la prévisualisation. Point d'arrêt du mandat.
2. **Réglages dashboard Supabase** (manuels, non scriptables) : Storage → limite
   globale 5 Go ; Authentication → Phone (+ Email en secours), protection mots de
   passe compromis, expiration OTP.
3. Merger la PR `sprint-1b-exec` → `main`, puis déploiement **production**
   (point d'arrêt du mandat : attendre le go).
4. Écran de rattachement des dossards (sprint 5 : 22 joueurs en moins de 3 minutes).
5. Brancher `render.py` sur la file de travaux → clips automatiques après analyse (sprint 6b).
6. Compte Modal + exécution réelle de `detect.py` et `track.py` (sprint 3b).
7. Protocole de mesure sur un vrai match (`docs/07-tests.md`), consigné dans `docs/bench.md`.
8. 🔴 Validation juridique (droit à l'image, mineurs, conformité CDP) avant toute
   ouverture publique.

---

## 4. Ce qui n'a jamais été vérifié et reste à prouver

- ✅ ~~Aucune migration n'a tourné sur une vraie base~~ — prouvé le 30/11 (33/33).
- 🔵 La capture mobile n'a jamais tourné sur un vrai téléphone. Le comportement iOS est le risque principal.
- 🔵 `detect.py` et `track.py` n'ont jamais vu une image de match réel.
- 🔵 La prévisualisation Netlify n'a pas été ouverte dans un navigateur réel
  (mur SSO) : erreurs console non vérifiées.
- 🟡 Les seuils des règles d'événements sont des hypothèses raisonnées, pas des valeurs calibrées sur des données sénégalaises.
- 🔴 Aucune validation juridique : droit à l'image, mineurs, conformité CDP. **Obligatoire avant toute mise en ligne publique.**
