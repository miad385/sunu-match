# ÉTAT DU PROJET — SUNU MATCH / eAfrica Vision
**Dernière mise à jour :** 30/11/2026, 20 h (Dakar) · **Dépôt :** `miad385/sunu-match` · **Branche :** `main`

> Ce fichier est la source de vérité sur l'avancement. **Tout agent qui reprend
> le projet le lit en premier, avant AGENTS.md.** Il est à mettre à jour à la fin
> de chaque session de travail.

---

## 1. Ce qui existe et fonctionne

### Base de données — écrite, validée, **pas encore appliquée**
`supabase/migrations/` — 5 fichiers, 1 122 lignes, **validés par le parseur officiel
PostgreSQL** (`pglast`) : 181 instructions acceptées, 0 erreur de syntaxe.

| Fichier | Contenu |
|---------|---------|
| `0001_init.sql` | 29 tables, 13 énumérations, index, contraintes, fonction `is_minor()` |
| `0002_rls.sql` | RLS sur les 29 tables, 62 politiques, 6 fonctions d'accès, déclencheur de protection des mineurs |
| `0003_jobs.sql` | file de travaux atomique (`FOR UPDATE SKIP LOCKED`), crédits, création de profil à l'inscription, code de rattachement |
| `0004_storage.sql` | 8 buckets + politiques d'accès aux médias |
| `0005_manual_events.sql` | saisie humaine pendant le match (bouton But, annulation) |

### Application web (PWA) — écrite, compile, **non testée contre une vraie base**
`src/` — 1 856 lignes. `npm run build` passe, service worker généré, 528 Ko en pré-cache.

- `src/lib/capture.ts` — capture segmentée toutes les 5 min, voie native iOS automatique
- `src/lib/upload.ts` — file persistée en IndexedDB, reprise TUS par morceaux de 6 Mo, mode Wi-Fi seulement
- `src/lib/geometry` *(côté worker)*, `src/lib/formats.ts` — profils de terrain du 1v1 au 11v11
- `src/routes/` — Accueil, Connexion (OTP téléphone), Nouveau match, Filmer, Match, Rejoindre
- `src/components/StatValue.tsx` — **règle produit : toute statistique affiche sa confiance**
- `src/components/PitchRadar.tsx` — radar 2D aux dimensions réelles du terrain

### Worker d'analyse — écrit et **testé : 39 tests verts**
`worker/` — utilisable **sans GPU et sans poids de modèle** :

| Module | État | Testé |
|--------|------|-------|
| `ingest.py` | recollage, proxy 720p, HLS 480p/720p, vignettes, **énergie audio**, indice de stabilité | ✅ 7 tests sur vrais fichiers ffmpeg |
| `geometry.py` | homographie RANSAC, lissage temporel, échelle anthropométrique, Kalman, distances | ✅ 13 tests (reprojection < 50 cm) |
| `events.py` | porteur, possession, passes, tirs, buts à triple confirmation, xG | ✅ 11 tests |
| `render.py` | temps forts, clips 16:9 / 9:16 / 1:1, habillage | ✅ 8 tests sur vrais fichiers |
| `detect.py` | RF-DETR, fenêtre glissante pour le ballon | structure écrite, **non exécutée** (poids + GPU) |
| `track.py` | association au plus proche voisin, rejet hors terrain | vérifié à la main, pas de test formel |
| `storage.py`, `jobs.py`, `pipeline.py`, `cli.py` | stockage 3 niveaux, client de file, orchestration | import vérifié |
| `Dockerfile`, `modal_app.py` | image CUDA, application Modal GPU L4 | **non déployé** |

Commande utilisable immédiatement :
```bash
cd worker && pip install -e ".[dev]"
python -m eav.cli ingest -i match.mp4 -o ./sortie --pitch 105x68
```

### Infrastructure
| Service | État |
|---------|------|
| **GitHub** | ✅ `miad385/sunu-match`, 3 commits poussés |
| **Netlify** | ✅ site `sunu-match` créé sur l'équipe Pro → `sunu-match.netlify.app`. **Pas encore déployé.** ⚠️ L'équipe impose la connexion SSO pour voir les sites : à désactiver avant de faire tester des joueurs. |
| **Supabase** | ❌ **BLOQUANT** — projet `sunu-match` créé par Miad dans une organisation « miad bis », non visible par le connecteur. Migrations jamais appliquées. |
| **Modal (GPU)** | ❌ compte non créé. Bloquant seulement pour l'inférence. |
| **Cloudflare R2 / Stream** | ❌ non configuré. Bloquant pour la diffusion et le live. |
| **Serveur SSK 3 To** | ❌ tunnel non configuré. Le code a un repli automatique vers R2. |

---

## 2. Décisions d'architecture prises en cours de route

| # | Décision | Pourquoi |
|---|----------|----------|
| ADR-001 | **La visibilité « par lien » ne passe pas par une politique RLS** mais par la fonction `match_by_code()` | Une politique ne peut pas vérifier qu'on connaît le lien : un `select * from matches` aurait renvoyé tous les matchs partagés par lien de la plateforme. Fuite grave sur des vidéos de mineurs. Voir `docs/adr/001-*.md`. |
| — | Colonne générée `is_minor` remplacée par une **fonction immuable** | `now()` n'est pas immutable : PostgreSQL refuse une colonne générée qui l'utilise. La migration aurait échoué à la première application. |
| — | Un tir exige une **signature de frappe** (porteur récent ou accélération nette) | Sans ça, un dégagement de gardien de 80 m était compté comme un tir dès son entrée dans la zone des 40 m. |
| — | Textes incrustés : **échappement drawtext** obligatoire | Une apostrophe droite ouvre une chaîne dans la syntaxe des filtres ffmpeg et avale les virgules suivantes. Et `drawtext` utilise `W`/`H`/`text_w`, pas `iw`/`ih`. |
| — | **R2 pour la VOD, Cloudflare Stream réservé au live** | L'egress R2 est gratuit ; via Stream, 10 vues d'un match coûteraient 10 fois le reste du traitement. |
| — | **Supabase Pro requis** dès les uploads vidéo | L'offre gratuite plafonne à 50 Mo par fichier. |

---

## 3. La prochaine action, dans l'ordre

1. **Débloquer Supabase** (5 min) — voir `docs/CONTINUER-SUR-KIMI.md` §2. Rien d'autre ne peut avancer côté application sans ça.
2. Appliquer les 5 migrations, générer les types, créer les buckets.
3. Écrire et faire passer `tests/rls.spec.ts` : **25 tentatives d'accès interdites, 25 refus attendus.**
4. Premier déploiement Netlify avec les variables d'environnement.
5. Écran de rattachement des dossards (objectif : 22 joueurs en moins de 3 minutes).
6. Brancher `render.py` sur la file de travaux → clips automatiques après analyse.
7. Compte Modal + exécution réelle de `detect.py` et `track.py` sur la vidéo de test.
8. Protocole de mesure sur un vrai match (`docs/07-tests.md`), et consignation dans `docs/bench.md`.

---

## 4. Ce qui n'a jamais été vérifié et reste à prouver

- 🔵 Aucune migration n'a tourné sur une vraie base. Les erreurs de **sémantique** (une politique trop permissive, un déclencheur qui bloque un cas légitime) ne se voient qu'à l'exécution.
- 🔵 La capture mobile n'a jamais tourné sur un vrai téléphone. Le comportement iOS est le risque principal.
- 🔵 `detect.py` et `track.py` n'ont jamais vu une image de match réel.
- 🟡 Les seuils des règles d'événements sont des hypothèses raisonnées, pas des valeurs calibrées sur des données sénégalaises.
- 🔴 Aucune validation juridique : droit à l'image, mineurs, conformité CDP. **Obligatoire avant toute mise en ligne publique.**
