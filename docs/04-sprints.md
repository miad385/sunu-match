<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 4 — PLAN D'EXÉCUTION KIMI : 9 SPRINTS (0 À 8), 9 PROMPTS À COLLER

## Mode opératoire pour chaque sprint

```bash
cd ~/projets/eafrica-vision
kimi                      # lance l'agent dans le dossier
# puis dans la session :
#   1. tu colles le prompt du sprint (bloc ci-dessous)
#   2. tu lis le PLAN proposé, tu corriges s'il faut, tu dis "exécute"
#   3. tu lances les tests toi-même, tu ne colles que les erreurs
#   4. /usage  → tu notes le coût dans docs/credits.md
#   5. git commit + push, puis tu fermes la session
```
À la fin de chaque sprint, pose la question du Factory OS : **« Souhaites-tu que je continue avec le sprint suivant ? »** — et ne la saute pas : c'est là que tu arbitres entre avancer et corriger.

---

### SPRINT 0 — Fondations du dépôt (durée : 1 à 2 h · budget agent : ~2 $ HT 🟡 · modèle : `kimi-k2.7-code`)

**À coller :**
```
Tu es l'agent de développement du projet eAfrica Vision. Lis d'abord AGENTS.md à la racine
(je viens de le créer) et respecte-le intégralement.

OBJECTIF DU SPRINT 0 : créer le squelette du monorepo, la CI, et les gabarits de configuration.
Aucune fonctionnalité métier dans ce sprint.

Livre exactement cette arborescence :

eafrica-vision/
├─ AGENTS.md                  (déjà présent, ne pas modifier)
├─ README.md                  (démarrage en 10 lignes maximum)
├─ .gitignore                 (node, python, .env, data/, *.mp4, *.parquet)
├─ .env.example               (toutes les variables, sans aucune valeur)
├─ package.json               (workspaces: apps/*, packages/*)
├─ netlify.toml
├─ docs/                      (vide, j'y déposerai les spécifications)
├─ apps/web/                  Vite + React 18 + TypeScript + Tailwind + shadcn/ui
│   ├─ src/lib/supabase.ts    client typé
│   ├─ src/routes/            Home, Login, Match, Player, Admin (pages vides)
│   └─ vite.config.ts         avec vite-plugin-pwa (manifeste + Workbox)
├─ packages/shared/           types TypeScript partagés + schémas zod
├─ supabase/
│   ├─ migrations/            (vide pour l'instant)
│   ├─ functions/_shared/     utilitaires Deno (auth, réponses, journalisation)
│   └─ config.toml
├─ worker/
│   ├─ pyproject.toml         python 3.12
│   ├─ Dockerfile             base CUDA + ffmpeg
│   ├─ modal_app.py           squelette d'application Modal
│   ├─ src/eav/__init__.py
│   ├─ src/eav/pipeline.py    run(job: dict) -> dict  (lève NotImplementedError)
│   └─ tests/
├─ scripts/
│   ├─ sync-drive.sh          rclone : docs/ + releases/ -> Google Drive
│   └─ dev.sh                 lance web + supabase en local
└─ .github/workflows/ci.yml   lint + typecheck + tests JS + tests Python + build

CONTRAINTES
- TypeScript en mode strict. ESLint + Prettier. Ruff + mypy côté Python.
- Pre-commit : gitleaks (détection de secrets) + format automatique.
- Aucune dépendance inutile. Pas de framework CSS en plus de Tailwind.
- Les fichiers de configuration doivent fonctionner tels quels, sans retouche.

MÉTHODE
1. Donne-moi d'abord le PLAN (liste des fichiers, 20 lignes maximum). N'écris aucun code.
2. J'approuve, puis tu écris tout d'un coup.
3. Termine par les commandes exactes que je dois lancer pour vérifier que tout démarre.
```

**DoD du sprint 0 :** `npm install && npm run dev` démarre ; `cd worker && pytest` passe (0 test, 0 erreur) ; la CI est verte sur GitHub ; `gitleaks` bloque un faux secret de test.

---

### SPRINT 1 — Base de données, authentification, conformité (3 à 5 h · ~6 $ HT 🟡 · plan avec `k3.1-pro`, code avec `k2.7-code`)

**À coller :**
```
SPRINT 1 : schéma de base de données, politiques de sécurité, authentification, consentements.

ENTRÉE : le fichier docs/03-architecture.md contient le schéma SQL complet (section 3.4) et les
6 règles RLS. Lis-le. C'est la référence : ne réinvente rien, mais signale-moi toute incohérence
que tu détectes avant d'écrire.

À LIVRER
1. supabase/migrations/0001_init.sql        — tout le schéma (énums, tables, index, contraintes)
2. supabase/migrations/0002_rls.sql         — RLS activé sur TOUTES les tables + la fonction
                                              can_read_match(uuid) en security definer
3. supabase/migrations/0003_jobs.sql        — pg_cron toutes les minutes -> Edge Function
                                              job-dispatch ; fonction claim_next_job() atomique
                                              (SELECT ... FOR UPDATE SKIP LOCKED)
4. supabase/functions/job-dispatch/         — prend les jobs en file, appelle le worker, gère
                                              les reprises avec repli exponentiel
5. packages/shared/src/db.types.ts          — types générés (supabase gen types)
6. apps/web : authentification OTP par téléphone + Google, écran de profil, écran de
   consentement (droit à l'image, cas du mineur avec saisie du représentant légal)
7. tests/rls.spec.ts                        — 25 tentatives d'accès interdites, 25 refus attendus
8. scripts/seed.ts                          — jeu d'essai : 2 organisations, 4 équipes,
   30 joueurs dont 5 invités et 3 mineurs, 3 matchs de formats différents (11v11, 8v8, 5v5)

RÈGLES NON NÉGOCIABLES
- Aucune table sans RLS.
- Un joueur aligné dans un match privé doit TOUJOURS pouvoir lire ses propres clips et stats.
- provider_keys : aucune lecture possible côté client, même par son propriétaire.
- Un mineur sans consentement du représentant légal ne peut pas être sur un match public :
  contrainte vérifiée en base, pas seulement dans l'interface.

Commence par le PLAN. Ne lance aucune migration : donne-moi les commandes, je les exécute.
```

**DoD :** `supabase db push` passe ; `npm run test:rls` → 25/25 refus ; connexion par téléphone fonctionnelle ; `seed.ts` peuple la base ; les types TS sont générés et utilisés.

---

### SPRINT 2 — Capture, upload, création de match (4 à 6 h · ~8 $ HT 🟡 · `k2.7-code`)

**À coller :**
```
SPRINT 2 : le parcours "je crée un match et je le filme" de bout en bout, côté client.

À LIVRER
A. Création de match en moins de 60 secondes
   - formulaire minimal : format (1v1 à 11v11), durée, lieu, profil de terrain
   - profil de terrain : valeurs par défaut par format + saisie libre longueur/largeur en mètres
     + case "terrain sans marquage"
   - génération d'un join_code + QR code affichable (les joueurs le scannent pour se rattacher)
   - composition des équipes : réutiliser une équipe existante OU créer une équipe du jour ;
     ajout de joueurs invités par simple prénom ; attribution des numéros au clavier numérique

B. Capture vidéo (le point critique, lis docs/03-architecture.md section 3.10)
   - détection de la plateforme :
       * iOS  -> voie par défaut = capture native <input type="file" accept="video/*"
                 capture="environment">, avec explication à l'utilisateur
       * Android/Chrome -> MediaRecorder avec timeslice, UN SEGMENT TOUTES LES 5 MINUTES
   - chaque segment fermé part immédiatement en upload (TUS, morceaux de 6 Mo)
   - file d'attente persistée en IndexedDB, reprise automatique après coupure réseau,
     option "envoyer seulement en Wi-Fi"
   - wakeLock si disponible, gestion de visibilitychange (clôture propre du segment)
   - interface : chronomètre, minuteur de mi-temps, boutons But A / But B / Note,
     indicateur d'upload, avertissement batterie
   - écran de conseils avant le coup d'envoi : hauteur, position, téléphone branché

C. Upload d'une vidéo existante (galerie, GoPro, export Veo) avec les mêmes garanties de reprise

D. À la fin : création des lignes recordings + recording_segments, puis insertion d'un job
   de type 'ingest'. Aucun traitement vidéo côté client.

TESTS EXIGÉS
- un test qui simule une coupure réseau au milieu de l'upload et vérifie la reprise
- un test qui vérifie qu'un enregistrement de 3 segments produit bien 3 lignes et 1 job

Commence par le PLAN, en me disant explicitement comment tu gères le cas iOS.
```

**DoD :** une vidéo de 15 min filmée sur un vrai téléphone arrive complète dans le bucket ; coupure réseau volontaire → reprise sans perte ; le match apparaît en statut `uploaded` avec un job `ingest` en file.

---

### SPRINT 3 — Worker : ingest, calibration, détection, suivi (6 à 10 h · ~12 $ HT 🟡 · plan `k3.1-pro`, code `k2.7-code`)

**À coller :**
```
SPRINT 3 : le worker Python, étapes 1 à 4 du pipeline (ingest, calibration, détection, suivi).
Référence : docs/03-architecture.md section 3.5. Respecte le contrat run(job) -> dict.

CONTRAINTE DE LICENCE ABSOLUE
Le détecteur de production doit être RF-DETR (Apache 2.0). Il est INTERDIT d'embarquer
Ultralytics/YOLO dans le chemin de production : c'est de l'AGPL-3.0, incompatible avec un
SaaS propriétaire. Si tu veux un YOLO pour comparer, mets-le derrière un drapeau
EAV_DEV_ONLY=1 et dans un module séparé, jamais importé par pipeline.py.

À LIVRER
worker/src/eav/
  ingest.py     recollage des segments (ffmpeg concat), métadonnées, proxy 720p25,
                HLS 480p+720p (segments 4 s), vignettes, envoi du master vers le stockage froid
  calibrate.py  points-clés du terrain à 2 fps -> homographie RANSAC -> lissage temporel ;
                score de confiance par frame ; si confiance médiane < 0.5, renvoie 4 images
                pour calibration manuelle et marque le job comme "needs_manual"
  detect.py     RF-DETR par lots, 5 fps, classes player/goalkeeper/referee/ball -> Parquet
  track.py      ByteTrack + interpolation + projection par homographie -> coordonnées en mètres
                + filtre de Kalman + rejet géométrique des pistes hors terrain
  storage.py    client S3 unifié (R2 chaud / SSK froid) avec repli : si le serveur froid ne
                répond pas, écrire dans R2 avec le marqueur pending_cold_move
  jobs.py       prise de job, mise à jour du statut, mesure des secondes GPU et du coût
  pipeline.py   orchestration, journalisation structurée, reprise sur erreur par étape
modal_app.py    déploiement : GPU L4 par défaut, timeout 30 min, concurrence 3, montage de volume
tests/          tests unitaires sur un extrait de 30 secondes versionné dans tests/fixtures/

EXIGENCES
- Une étape qui échoue ne fait pas échouer le match : on persiste ce qui a été produit et on
  continue. Chaque artefact est écrit avant de passer à la suite.
- Toutes les sorties en Parquet (pyarrow), JAMAIS de tracking brut dans Postgres.
- Mesure et journalisation du temps et du coût par étape dans jobs.cost_cents.
- Le profil de terrain (longueur/largeur en mètres) vient du job, pas de constantes.

Commence par le PLAN, avec le format exact de chaque fichier Parquet (colonnes et types).
```

**DoD :** `python -m eav.cli --video tests/fixtures/clip30s.mp4 --profile 105x68` produit proxy + HLS + 3 Parquet + une confiance ; déployé sur Modal ; un job réel passe de `queued` à `done` ; le coût GPU est enregistré.

---

### SPRINT 4 — Équipes, dossards, ballon, événements, statistiques (8 à 12 h · ~15 $ HT 🟡)

**À coller :**
```
SPRINT 4 : étapes 5 à 9 du pipeline (équipes, identités, ballon, événements, statistiques).
Référence : docs/03-architecture.md section 3.5 et le catalogue de statistiques (section 2.4).

À LIVRER
teams.py     embeddings SigLIP des crops de torse -> UMAP -> KMeans 2 groupes ; gardiens traités
             à part ; vote majoritaire par piste ; association des groupes aux côtés A/B via les
             couleurs déclarées
identify.py  sélection des meilleurs crops de dos (netteté + taille) -> OCR de dossard
             (PARSeq ou TrOCR) -> vote pondéré par piste -> réconciliation avec match_lineups ;
             sortie : player_identities avec méthode et confiance ; les pistes non résolues sont
             marquées pour validation humaine
ball.py      détection par fenêtre glissante (tuiles avec recouvrement) + Kalman balistique +
             interpolation des occlusions + détection du porteur (joueur le plus proche sous
             seuil) ; si le ballon est perdu plus de 2 s, bascule sur le proxy de possession
             (barycentre du jeu) avec confiance abaissée
events.py    règles géométriques documentées pour : possession, passe, perte de balle, tir, but
             (triple confirmation : franchissement + arrêt du jeu + retour au centre), sortie,
             touche, corner, hors-jeu indicatif. Chaque événement porte une confiance et une
             source. xG = modèle logistique distance+angle, étiqueté "estimation".
stats.py     agrégation Polars -> player_match_stats, match_stats, possession_segments ;
             images générées : heatmap par joueur, réseau de passes, carte des tirs, intensité ;
             calcul de la confiance globale du match

RÈGLE DE PRODUIT À RESPECTER DANS LE CODE
Toute statistique sort avec un champ confidence. Aucune valeur n'est inventée : si une donnée
n'est pas calculable (ballon perdu, joueur hors champ), on écrit NULL, pas une approximation
silencieuse.

Écris aussi worker/src/eav/truth.py : un comparateur qui prend un fichier de vérité terrain
(CSV annoté à la main : minute, type d'événement, dossard) et produit un rapport de précision
et de rappel par type d'événement. C'est l'outil de mesure du Sprint 7.

PLAN d'abord. Pour events.py, donne-moi les seuils numériques que tu proposes et pourquoi.
```

**DoD :** sur le clip de test, ≥ 90 % des pistes sont affectées à la bonne équipe ; les dossards lisibles sont lus ; possession et passes calculées ; `truth.py` produit un rapport.

---

### SPRINT 5 — Page match, radar 2D, fiche joueur, validation humaine (5 à 8 h · ~10 $ HT 🟡)

**À coller :**
```
SPRINT 5 : toute la restitution côté utilisateur.

A. Page match
   - lecteur HLS (hls.js) avec timeline d'événements cliquable (clic = saut à l'instant)
   - radar 2D en canvas : positions des joueurs projetées sur un terrain dessiné aux dimensions
     réelles du pitch_profile, synchronisé à la lecture vidéo, lecture des Parquet via un
     endpoint qui renvoie du JSON échantillonné (1 à 5 Hz, jamais le Parquet brut au navigateur)
   - panneaux : score, possession, passes, tirs, heatmaps, carte des tirs, intensité
   - CHAQUE valeur affiche son niveau de confiance ; sous 0.7 -> gris + mention "indicatif" +
     lien "comment améliorer" qui explique le palier matériel supérieur
   - bouton de correction : l'utilisateur peut rectifier un score, un but, un buteur
     -> l'événement passe en source='validated' et l'auteur est journalisé

B. Écran de rattachement des dossards (objectif : moins de 3 minutes pour 22 joueurs)
   - grille des pistes non identifiées avec leur meilleur crop
   - l'utilisateur tape sur un visage/maillot et choisit le joueur dans la composition
   - propagation automatique par similarité aux pistes voisines, avec annulation possible
   - progression affichée : "18/22 joueurs identifiés"

C. Fiche joueur
   - historique des matchs, cumuls, graphique d'évolution
   - carte de joueur partageable (image générée, style carte à collectionner, sobre)
   - ses clips, téléchargeables en 16:9 et 9:16

D. Page compétition : calendrier, classement calculé, buteurs, meilleurs clips

PERFORMANCE : la page match doit s'afficher en moins de 2,5 s sur un téléphone d'entrée de
gamme en 3G. Pas de JSON de plus de 400 Ko. Chargement différé du radar.

PLAN d'abord.
```

**DoD :** page match utilisable sur un téléphone réel en 3G ; rattachement de 22 joueurs chronométré sous 3 min ; corrections persistées ; carte joueur générée.

---

### SPRINT 6 — Montage automatique, partage, offres et crédits (5 à 7 h · ~10 $ HT 🟡)

**À coller :**
```
SPRINT 6 : production des médias partageables et monétisation.

A. render.py (worker)
   - sélection des moments : buts (-8 s / +12 s), tirs, arrêts, séquences de forte intensité
   - montage FFmpeg : temps forts 16:9 de 3 à 5 min ; un clip 9:16 de 20 à 30 s par but ;
     une bobine par joueur à la demande
   - habillage par templates SVG/Lottie versionnés dans worker/templates/ : score, nom du
     joueur, minute, logo de la compétition, transitions ; un template par défaut + un par
     compétition
   - sortie : lignes clips + vignettes + envoi vers R2
   - OPTION commentaire : génération d'un script à partir de la timeline (modèle texte, prompt
     court et contraint, 120 mots maximum) puis synthèse vocale via la clé ElevenLabs de
     l'utilisateur si elle existe ; mixage sous la piste d'ambiance ; désactivable

B. Partage
   - page publique du clip, avec balises Open Graph correctes (prévisualisation WhatsApp)
   - bouton de partage natif (Web Share API), téléchargement, copie du lien
   - filigrane sur l'offre gratuite uniquement

C. Offres, crédits et paiements
   - table credits_ledger alimentée : débit à chaque job d'analyse (1 crédit = 1 minute),
     crédit à l'achat ou au renouvellement
   - plafonds par offre, écran "il te reste X minutes", blocage propre quand le solde est nul
     (on garde la vidéo, on ne lance pas l'analyse, on propose de recharger)
   - paiement : Stripe en premier, et une interface d'abstraction PaymentProvider prête pour
     Wave et Orange Money (implémentation ultérieure)
   - TOUS LES PRIX AFFICHÉS SONT HORS TAXES, libellés "HT", en FCFA avec équivalent en euro

D. Génératif optionnel (Higgsfield) pour l'intro de compétition et l'affiche de match, avec mise
   en cache : une intro générée est réutilisée toute la saison. Jamais sur le contenu du match.

PLAN d'abord.
```

**DoD :** un match produit un montage et des clips par but ; le partage WhatsApp affiche une vignette correcte ; un compte sans crédit est bloqué proprement ; un paiement de test aboutit.

---

### SPRINT 7 — Direct (live) (4 à 6 h · ~8 $ HT 🟡)

**À coller :**
```
SPRINT 7 : diffusion en direct.

- Edge Function qui crée un live_input Cloudflare Stream et renvoie UNIQUEMENT l'URL WHIP au
  diffuseur authentifié. L'URL WHIP est un secret : elle ne doit jamais apparaître côté
  spectateur ni dans les journaux.
- PWA côté diffuseur : publication WebRTC/WHIP depuis la caméra du téléphone, indicateur de
  qualité du lien, repli automatique vers l'enregistrement local si le débit s'effondre
  (le match doit être sauvé même si le direct échoue)
- Page spectateur : lecture WHEP si le navigateur le permet, sinon HLS ; score en incrustation
  mis à jour via Supabase Realtime ; chat avec modération simple ; compteur de spectateurs
- Score live : saisie manuelle en 2 tapes + proposition automatique "but détecté, confirmer ?"
  alimentée par un worker léger (1 frame/s, modèle nano)
- Comptabilisation : minutes livrées par session, plafond par offre, alerte de dépassement
- À la fin du direct : l'enregistrement devient un recording et déclenche l'analyse complète

PLAN d'abord, en me détaillant la gestion du secret WHIP.
```

**DoD :** un direct diffusé depuis un téléphone est visible sur un autre appareil avec moins de 2 s de latence réelle mesurée ; le score live se met à jour ; l'enregistrement est analysé ensuite.

---

### SPRINT 8 — Multi-caméra, BYOK, administration, mise en ligne (6 à 8 h · ~12 $ HT 🟡)

**À coller :**
```
SPRINT 8 : fusion multi-caméra, clés utilisateur, exploitation, mise en production.

A. Multi-caméra
   - synchronisation automatique par EMPREINTE AUDIO : corrélation croisée des pistes audio des
     différents enregistrements d'un même match pour déduire offset_ms (ffmpeg + numpy ; c'est
     plus robuste que les horodatages des téléphones, qui dérivent)
   - fusion des pistes : association des détections entre vues par proximité dans l'espace
     terrain (en mètres) après projection, résolution des conflits par confiance
   - sélection automatique de la meilleure vue par moment (celle où l'action est la plus
     centrée et la plus nette) pour le montage
   - support des vidéos de caméra panoramique (type Veo) : détection du format très large et
     recadrage intelligent suivant le ballon

B. BYOK
   - écran "Mes clés" ; chiffrement pgsodium ; chaîne de repli par capacité lue depuis
     config/providers.json ; affichage du coût estimé par opération ; test de validité de la clé
     avant activation

C. Administration et exploitation
   - tableau de bord : file d'attente, jobs échoués, coût du jour, top 10 des matchs coûteux,
     stockage par offre, confiance moyenne (détection de régression)
   - actions : relancer un job, annuler, forcer la calibration manuelle, purger un match
   - alertes par e-mail/webhook sur les seuils définis dans docs/03-architecture.md section 3.11

D. Mise en production
   - GitHub Actions : déploiement Netlify + modal deploy + migrations Supabase
   - domaine personnalisé, en-têtes de sécurité (CSP, HSTS), page de statut
   - script de restauration testé (base + médias) et consigné dans docs/dr.md
   - pages légales : CGU, politique de confidentialité, droit à l'image, mentions
     [À FAIRE VALIDER PAR UN JURISTE] en évidence

PLAN d'abord.
```

**DoD :** deux téléphones filmant le même match sont synchronisés automatiquement à moins de 100 ms ; une clé utilisateur est utilisée et son coût affiché ; le tableau de bord admin montre les coûts réels ; le site est en ligne sur le domaine avec les pages légales.

---
