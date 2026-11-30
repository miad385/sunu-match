# CONTINUER LE PROJET SUR KIMI (sur ton ordinateur)
**Projet :** SUNU MATCH / eAfrica Vision · **Dépôt :** `miad385/sunu-match`

> Tout ce qu'il faut pour reprendre le travail sur ta machine avec Kimi Code,
> exactement là où la session Claude s'est arrêtée. Les prompts sont faits pour
> être **copiés tels quels**.

---

## 1. Installer le projet sur ton ordinateur (15 minutes)

```bash
# 1. Le code
git clone https://github.com/miad385/sunu-match.git
cd sunu-match

# 2. L'application web
npm install

# 3. Le worker d'analyse (Python 3.12 requis)
cd worker && pip install -e ".[dev]" && cd ..

# 4. Vérifier que tout va bien AVANT de demander quoi que ce soit à Kimi
npm run build                              # doit finir par « built in … »
cd worker && PYTHONPATH=src:. pytest -q    # doit afficher « 39 passed »
cd ..

# 5. Les clés
cp .env.example .env    # puis remplis-le (voir §2)

# 6. Kimi Code
curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash
kimi                    # lance l'agent dans le dossier du projet
```

Si `pytest` affiche 39 tests verts et que `npm run build` passe, **le projet est
sain** : tout écart constaté plus tard vient de ce que tu auras changé après.

---

## 2. Débloquer Supabase — à faire en premier, rien n'avance sans ça

Le projet `sunu-match` existe dans ton organisation « miad bis », mais les
migrations n'ont jamais été appliquées. Trois façons de le faire, de la plus
simple à la plus manuelle.

### Voie A — depuis ton terminal avec la CLI Supabase (recommandé)
```bash
# installer la CLI (une fois)
npm install -g supabase

supabase login
supabase link --project-ref <REF_DU_PROJET>   # la chaîne dans l'URL du tableau de bord
supabase db push                              # applique les 5 migrations dans l'ordre

# générer les types TypeScript à partir du schéma réel
supabase gen types typescript --linked > src/lib/db.types.ts
```

### Voie B — copier-coller dans l'éditeur SQL
Tableau de bord Supabase → **SQL Editor** → coller le contenu des fichiers
**dans cet ordre strict** (chacun dépend du précédent) :
`0001_init.sql` → `0002_rls.sql` → `0003_jobs.sql` → `0004_storage.sql` → `0005_manual_events.sql`

### Voie C — laisser Kimi le faire
Colle le prompt « SPRINT 1b » du §4. Kimi te donnera les commandes exactes et
corrigera les erreurs de retour.

### Puis configure les clés
Tableau de bord → **Project Settings → API** :
```bash
# dans .env
VITE_SUPABASE_URL=https://<REF>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=...        # JAMAIS côté client, jamais commité
```
Puis **Authentication → Sign In / Providers** : activer **Phone** (il faut un
fournisseur SMS) et, en secours pour les tests, **Email**.

Et **Storage → Settings** : porter la limite globale de taille de fichier à 5 Go
(l'offre gratuite plafonne à 50 Mo, ce qui bloque toute vidéo de match).

---

## 3. LE PROMPT DE BASCULE — à coller une fois au début de chaque session Kimi

```
Tu reprends un projet en cours : SUNU MATCH (eAfrica Vision), plateforme SaaS de
captation et d'analyse IA de matchs de football amateur, pour le Sénégal.

AVANT TOUTE CHOSE, lis dans cet ordre et ne me réponds qu'après :
1. docs/00-ETAT-DU-PROJET.md   — où en est le projet, ce qui est prouvé, ce qui ne l'est pas
2. AGENTS.md                    — les règles de ce dépôt, qui prévalent sur tes habitudes
3. docs/adr/                    — les décisions déjà prises, à ne pas refaire

Ce qui existe déjà et qu'il ne faut PAS réécrire :
- supabase/migrations/0001 à 0005 : schéma complet, 29 tables, 62 politiques RLS,
  validées par le parseur PostgreSQL. Si une migration échoue à l'exécution, tu
  CORRIGES la ligne fautive, tu ne régénères pas le schéma.
- src/lib/capture.ts et src/lib/upload.ts : capture segmentée et upload reprenable.
  C'est la partie la plus délicate du projet (instabilité de MediaRecorder sur iOS,
  réseau sénégalais irrégulier). N'y touche pas sans raison précise.
- worker/src/eav/ : ingestion, géométrie, événements, montage. 39 tests passent.
  Avant toute modification d'un de ces fichiers, lance les tests ; après, relance-les.

Les trois principes du produit, qui prévalent sur toute optimisation technique :
1. DÉGRADATION GRACIEUSE : on ne refuse jamais une vidéo. On produit ce qu'on peut
   avec une confiance affichée. Une statistique « indicative » vaut mieux qu'une erreur.
2. LE TERRAIN N'EST PAS STANDARD : dimensions, marquage et nombre de joueurs sont
   des données d'entrée, jamais des constantes.
3. L'ÉQUIPE N'EST PAS STABLE : le modèle est centré sur la composition par match.

Interdits absolus (relis AGENTS.md pour la liste complète) :
- Ultralytics / YOLO en production : AGPL-3.0, incompatible avec un SaaS propriétaire.
  Le détecteur est RF-DETR (Apache 2.0).
- Tracking brut dans Postgres : les trajectoires vont en Parquet.
- Traitement vidéo dans une fonction Netlify.
- IA génératrice sur le contenu du match.
- Reconnaissance faciale.
- Prix affichés autrement qu'en HT.

Méthode que j'attends de toi :
- Tu commences par un PLAN de 20 lignes maximum, sans code. J'approuve, puis tu écris.
- Tu ne lis jamais une vidéo, un Parquet ou un journal complet : tu écris un script.
- Tu ne lances ni migration ni déploiement : tu me donnes la commande exacte.
- Si une spécification de docs/ te paraît fausse, tu me le dis AVANT de coder.
- À la fin de la session, tu mets à jour docs/00-ETAT-DU-PROJET.md et docs/credits.md.

Réponds-moi simplement par : l'état où tu trouves le projet en 5 lignes, et les
3 prochaines actions que tu recommandes. N'écris aucun code dans cette réponse.
```

---

## 4. Les prompts des sprints restants, dans l'ordre

### SPRINT 1b — Appliquer la base et prouver son étanchéité
```
Objectif : la base de données est en ligne et prouvée étanche.

1. Donne-moi la suite de commandes exacte pour appliquer supabase/migrations/0001
   à 0005 sur mon projet, et pour générer src/lib/db.types.ts. Je les exécute et je
   te colle les erreurs s'il y en a. Tu corriges la ligne fautive dans la migration
   concernée, tu ne régénères pas le schéma.

2. Écris tests/rls.spec.ts (vitest) : crée trois utilisateurs factices — un
   propriétaire de match, un joueur aligné dans ce match, un tiers sans lien — et
   tente 25 accès interdits. Les 25 doivent être refusés. Au minimum :
   - le tiers lit un match privé, ses événements, ses statistiques, ses clips
   - le tiers écrit dans events, jobs, player_match_stats, match_stats
   - le tiers liste les matchs partagés par lien (doit renvoyer 0 ligne : la
     visibilité 'link' ne passe PAS par la RLS, voir docs/adr/001)
   - n'importe qui lit provider_keys, y compris son propriétaire
   - le joueur aligné lit SES clips et SES statistiques sur un match privé : AUTORISÉ,
     c'est la règle n°3 du produit, ce cas doit passer
   - un match alignant un mineur sans consentement du représentant légal passe en
     visibilité 'public' : doit être refusé par le déclencheur
3. Ajoute scripts/seed.ts : 2 organisations, 4 équipes, 30 joueurs dont 5 invités et
   3 mineurs, 3 matchs de formats différents (11v11, 8v8, 5v5).

PLAN d'abord.
```

### SPRINT 2b — Premier déploiement
```
Objectif : l'application est en ligne et je peux créer un match depuis mon téléphone.

1. Vérifie que .env est complet et que src/lib/supabase.ts lit les bonnes variables.
2. Donne-moi les commandes pour régler les variables d'environnement sur Netlify
   (site « sunu-match », équipe Pro) et pour déployer.
3. Écris une page /diagnostic (accessible seulement connecté) qui vérifie et affiche :
   connexion Supabase, session, solde de crédits, buckets accessibles, service worker
   enregistré, mode de capture détecté sur cet appareil, état de la file d'upload.
   C'est la page que j'ouvrirai sur mon téléphone au bord du terrain quand ça ne
   marchera pas.
4. Rappelle-moi de désactiver l'obligation de connexion SSO sur le site Netlify avant
   de faire tester des joueurs.

PLAN d'abord.
```

### SPRINT 5 — Rattachement des dossards (le plus gros gain d'usage)
```
Objectif : rattacher 22 joueurs à leur dossard en moins de 3 minutes, au pouce.

Écris src/routes/Identify.tsx :
- grille des pistes non identifiées (table player_identities, method='auto' et
  confidence basse), avec pour chacune son meilleur crop
- l'utilisateur tape sur une vignette puis choisit un joueur dans la composition
  (match_lineups) ; grosses cibles tactiles, pas de menu déroulant
- propagation : après 3 attributions, propose les suivantes par similarité et
  permets de tout annuler d'un geste
- progression affichée en clair : « 18 / 22 joueurs identifiés »
- écriture via une fonction RPC security definer (la table est en lecture seule
  côté client) : écris aussi la migration 0006 qui l'ajoute, sur le modèle de
  add_manual_event dans 0005

Contrainte : ça doit marcher sur un téléphone d'entrée de gamme, hors ligne une fois
les crops chargés. PLAN d'abord.
```

### SPRINT 6b — Brancher le montage sur la file de travaux
```
Objectif : après l'analyse, les clips apparaissent sans que je fasse rien.

worker/src/eav/render.py existe et est testé (8 tests). Il faut le brancher :
1. ajoute une étape 'render' dans pipeline.py : lit les événements du match depuis
   Postgres, appelle select_highlights(), produit la bobine 16:9 et un clip 9:16 par
   but, envoie les fichiers dans le bucket clips, insère les lignes dans la table clips
2. enchaîne les jobs : ingest -> (detect/track si GPU dispo) -> events -> stats -> render
3. côté application : page de clip partageable avec balises Open Graph correctes pour
   que l'aperçu WhatsApp s'affiche, bouton de partage natif, téléchargement
4. filigrane uniquement sur l'offre gratuite

PLAN d'abord.
```

### SPRINT 3b — Inférence réelle (nécessite un compte Modal)
```
Objectif : detect.py et track.py tournent vraiment sur ma vidéo de match.

1. Guide-moi pour créer le compte Modal, le secret « sunu-match-env » et déployer
   modal_app.py. Donne les commandes, je les lance.
2. Fais tourner le pipeline complet sur worker/tests/fixtures/ puis sur ma vidéo
   réelle. Je te colle les erreurs.
3. Écris worker/src/eav/truth.py : compare les événements produits à un fichier de
   vérité terrain (CSV : minute, type, dossard) et produit un rapport de précision et
   de rappel par type d'événement. Consigne le résultat dans docs/bench.md.
4. Cibles de la V1 (docs/07-tests.md) : buts rappel >= 80 %, possession a +/- 8 points,
   dossards lisibles >= 70 %, coût par match <= 0,35 $ HT.

Rappel : RF-DETR uniquement. Pas d'Ultralytics dans le chemin de production.
PLAN d'abord.
```

### SPRINT 7 — Direct · SPRINT 8 — Multi-caméra, BYOK, administration
Les prompts complets sont dans `docs/04-sprints.md`, §Sprint 7 et §Sprint 8.
La synchronisation multi-téléphones par **empreinte audio** y est décrite : c'est le
différenciateur le plus défendable du projet, et `ingest.audio_energy()` fournit déjà
la brique de base.

---

## 5. Économie de crédits — les règles qui comptent vraiment

| Tâche | Modèle |
|-------|--------|
| Architecture, revue, arbitrage, bug difficile | `kimi-k3.1-pro` (contexte 1 M) |
| Écriture de code, 90 % du temps | `kimi-k2.7-code` / `kimi-for-coding` |
| Renommage, tests, docstrings, traductions | `kimi-k2.5` |

1. **Un sprint = une session.** On ferme et on rouvre : l'historique coûte à chaque tour.
2. **Plan d'abord, code ensuite.** « Plan uniquement, pas de code », puis « exécute ».
3. **Jamais de vidéo, de Parquet ou de journal complet dans le chat.** Un chemin de
   fichier et un script.
4. **Logs : 50 lignes maximum.** `tail -n 30 logs/err.txt > /tmp/x` puis « lis /tmp/x ».
5. **Les tests, c'est toi qui les lances**, pas le modèle qui les raconte.
6. **`/usage` à chaque fin de sprint**, noté dans `docs/credits.md`. Si un sprint
   dépasse deux fois l'estimation, arrête et redécoupe.
7. **AGENTS.md sous 200 lignes** : il est relu à chaque tour.

Budget indicatif pour terminer la V1 : **40 à 80 $ HT** si ces règles sont tenues.

---

## 6. Ne jamais perdre le projet

```bash
# Sauvegarde complète de l'historique en UN fichier (à copier sur Drive et sur le serveur)
git bundle create sunu-match-$(date +%F).bundle --all

# Miroir des livrables vers Google Drive
./scripts/sync-drive.sh

# Restauration depuis un bundle, si GitHub devient inaccessible
git clone sunu-match-2026-11-30.bundle sunu-match-restaure
```

Trois copies, trois endroits : **GitHub** (source de vérité), **Google Drive**
(archive et documents), **serveur SSK 3 To** (masters vidéo et sauvegardes de base).
Une sauvegarde jamais restaurée n'existe pas : teste `git clone` depuis le bundle
une fois, maintenant, pendant que c'est facile.
