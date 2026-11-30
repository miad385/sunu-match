<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 5 — FICHIERS À CRÉER À LA MAIN AVANT LE SPRINT 0

## 5.1 `AGENTS.md` — le cerveau du projet pour Kimi

Crée le dépôt vide, colle ce fichier à la racine, commit. **C'est le seul fichier que Kimi relit à chaque tour : garde-le court.**

```markdown
# AGENTS.md — eAfrica Vision

## Produit
PWA + SaaS qui transforme la vidéo d'un match de football amateur (téléphone ou caméra) en
statistiques, vue tactique 2D, clips partageables et diffusion. Marque publique : SUNU MATCH.
Marché principal : Sénégal / Afrique de l'Ouest. Langue de l'interface : français.

## Les 3 principes qui prévalent sur tout le reste
1. DÉGRADATION GRACIEUSE : on ne refuse jamais une vidéo. On produit ce qu'on peut, avec un
   score de confiance affiché. Mieux vaut une statistique "indicative" qu'un écran d'erreur.
2. LE TERRAIN N'EST PAS STANDARD : dimensions, marquages et nombre de joueurs sont des données
   d'entrée (pitch_profile), jamais des constantes.
3. L'ÉQUIPE N'EST PAS STABLE : le modèle de données est centré sur la composition par match
   (match_lineups), pas sur l'appartenance à un club.

## Stack imposée
- Front : React 18 + TypeScript strict + Vite + Tailwind + shadcn/ui + vite-plugin-pwa
- Back : Supabase (Postgres + RLS + Auth + Storage TUS + Realtime + Edge Functions Deno)
- Worker : Python 3.12, Docker, GPU serverless Modal (RunPod en secours)
- Médias : Cloudflare R2 (chaud, egress gratuit) · Cloudflare Stream (live uniquement) ·
  serveur maison 3 To (masters, archive froide)
- Hébergement : Netlify
- File de travaux : table `jobs` en Postgres + pg_cron. PAS de Redis, PAS de broker externe.

## Interdits absolus
- Ultralytics / YOLO dans le chemin de production (AGPL-3.0 incompatible avec notre SaaS).
  Détecteur de production : RF-DETR (Apache 2.0).
- Tracking brut dans Postgres. Les trajectoires vont en Parquet dans l'object storage.
- Traitement vidéo dans une fonction Netlify (10 s, 26 s en Pro ; 15 min en background mais
  charge utile d'entrée minuscule). Les fonctions orchestrent, le worker calcule.
- IA génératrice sur le contenu du match. Le génératif habille (intro, affiche), il ne
  fabrique pas d'action de jeu.
- Reconnaissance faciale. L'identification passe par le dossard + apparence limitée au match
  + validation humaine.
- Secrets dans le dépôt. service_role côté serveur uniquement.
- Prix affichés en TTC : TOUS LES PRIX SONT HORS TAXES, libellés "HT".

## Conventions
- Commits conventionnels (feat:, fix:, chore:). Branches courtes, PR obligatoire.
- Toute décision structurante -> une ADR dans docs/adr/NNN-titre.md (Contexte, Options,
  Décision, Conséquences).
- Toute fonction publique commentée en français. Noms de code en anglais.
- Toute statistique rendue porte `confidence` et `source` (auto | assisted | validated | manual).
- Tests : vitest côté JS, pytest côté Python. La CI doit rester verte.

## Méthode de travail avec moi
1. Tu commences TOUJOURS par un PLAN court (20 lignes maximum), sans code. J'approuve.
2. Tu écris ensuite le code complet, fichier par fichier.
3. Tu ne lances pas les migrations ni les déploiements : tu me donnes les commandes exactes.
4. Tu ne lis pas les fichiers vidéo, les Parquet ni les journaux complets. Tu écris des
   scripts qui les lisent.
5. Si une spécification de docs/ te semble fausse, tu le dis AVANT d'écrire le code.
6. Si une tâche dépasse 10 fichiers, tu me proposes de la découper.

## Documentation de référence (à lire à la demande, pas systématiquement)
- docs/02-prd.md            parcours, modèle de domaine, paliers matériels, statistiques
- docs/03-architecture.md   ADR, schéma SQL, pipeline IA, stockage, sécurité
- docs/07-tests.md          protocole de validation sur vidéos réelles
- docs/credits.md           consommation de crédits par sprint (tu l'alimentes à la fin)
```

## 5.2 `netlify.toml`

```toml
[build]
  command = "npm run build"
  publish = "apps/web/dist"
  functions = "netlify/functions"

[build.environment]
  NODE_VERSION = "22"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200

[[headers]]
  for = "/*"
  [headers.values]
    X-Frame-Options = "DENY"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Strict-Transport-Security = "max-age=31536000; includeSubDomains"
    Permissions-Policy = "camera=(self), microphone=(self), geolocation=(self)"

[[headers]]
  for = "/assets/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"

# Le service worker ne doit jamais être mis en cache
[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
```

## 5.3 `scripts/sync-drive.sh` (ta contrainte « continuer partout »)

```bash
#!/usr/bin/env bash
# Miroir des livrables vers Google Drive. Le code reste sur GitHub : on ne synchronise
# PAS node_modules, ni les vidéos, ni les Parquet.
set -euo pipefail
REMOTE="${RCLONE_REMOTE:-gdrive}:eAfricaVision"

rclone sync ./docs      "$REMOTE/docs"      --progress --exclude ".DS_Store"
rclone sync ./supabase  "$REMOTE/supabase"  --progress
git bundle create "/tmp/eav-$(date +%F).bundle" --all
rclone copy "/tmp/eav-$(date +%F).bundle" "$REMOTE/releases"
echo "Miroir Drive à jour : $REMOTE"
```
*(Le `git bundle` est une astuce utile : un seul fichier contient tout l'historique du dépôt. Si GitHub devient inaccessible, tu repars de ce fichier.)*

## 5.4 `.github/workflows/ci.yml` (version minimale, complétée au Sprint 8)

```yaml
name: CI
on: { push: { branches: [main] }, pull_request: {} }
jobs:
  web:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run lint && npm run typecheck && npm test --if-present
      - run: npm run build
  worker:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: "3.12" }
      - run: pip install -e "worker[dev]"
      - run: ruff check worker && pytest worker -q
  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: gitleaks/gitleaks-action@v2
```

## 5.5 Dépôt des spécifications

Avant le Sprint 1, découpe **ce document** en quatre fichiers dans `docs/` (Kimi les lira à la demande) :

| Fichier | Contenu à copier depuis ce document |
|---------|--------------------------------------|
| `docs/01-cadrage.md` | Partie 1 |
| `docs/02-prd.md` | Partie 2 |
| `docs/03-architecture.md` | Partie 3 (c'est le plus important : le SQL et le pipeline) |
| `docs/07-tests.md` | Partie 7 |
| `docs/08-innovations.md` | Partie 8 (pour les sprints futurs) |
| `docs/credits.md` | vide, Kimi l'alimente |

## 5.6 Agents, rôles et compétences spécialisées à activer

Le Factory OS définit 19 cabinets et ~55 agents (module `00` §3 et §4). Sur ce projet, **tu n'en as besoin que de neuf**, et c'est Kimi qui les incarne tour à tour. Déclare-les explicitement au début de la session concernée : cela change réellement la qualité de la sortie, parce que le modèle adopte les critères de qualité du rôle.

| Agent (cabinet) | Quand l'activer | Phrase d'activation à coller en tête de session |
|-----------------|-----------------|--------------------------------------------------|
| **Software Architect** (C14) | Sprints 1 et 3, et toute ADR | « Agis comme Software Architect : tu produis des décisions tracées en ADR, tu refuses la sur-ingénierie, tu signales les points de défaillance unique. » |
| **Backend** (C13) | Sprints 1, 2, 6 | « Agis comme ingénieur backend : correction d'abord, transactions explicites, erreurs typées, aucun secret côté client. » |
| **Frontend / Mobile** (C13) | Sprints 2, 5 | « Agis comme ingénieur frontend mobile : cible un téléphone d'entrée de gamme en 3G, budget de 400 Ko de JSON, accessibilité au pouce. » |
| **ML / Vision** (AI Research Lab, transversal) | Sprints 3, 4 | « Agis comme ingénieur vision par ordinateur : chaque sortie porte une confiance, tu mesures avant d'optimiser, tu refuses les dépendances AGPL en production. » |
| **DevOps** (C14) | Sprints 0, 8 | « Agis comme DevOps : tout est reproductible, rien de manuel, la restauration est testée. » |
| **QA** (C19) | Fin de chaque sprint | « Agis comme QA : écris les tests qui échouent aujourd'hui, pas ceux qui passent. Cherche les cas limites du terrain : réseau coupé, batterie morte, vidéo verticale, 1 seul joueur détecté. » |
| **Security Engineer** (C15) | Sprints 1, 8, et avant chaque mise en ligne | « Agis comme ingénieur sécurité : revue RLS, secrets, URLs signées, données de mineurs. Tu listes les failles, tu ne corriges rien sans mon accord. » |
| **Product Manager** (C11) | Avant chaque sprint | « Agis comme product manager : rappelle-moi les critères d'acceptation, conteste tout ce qui n'y contribue pas, propose de couper. » |
| **Technical Writer** (C13) | Fin de chaque sprint | « Agis comme rédacteur technique : mets à jour README et ADR, 300 mots maximum, en français. » |

**Compétences (« skills ») réutilisables à créer dans `.kimi/` dès le Sprint 0.** Ce sont de simples fichiers de consignes que tu rappelles par leur nom, pour ne pas réécrire les mêmes instructions à chaque fois :

```
.kimi/skills/
├─ adr.md              → écrire une ADR au format du module 10 §8
├─ rls-review.md       → protocole de revue des politiques de sécurité de la base
├─ cost-review.md      → analyse des coûts réels à partir de la table jobs
├─ pipeline-stage.md   → gabarit d'une étape de worker (entrée fichier, sortie artefact,
│                        confiance, coût, test sur la fixture de 30 secondes)
├─ ui-stat.md          → gabarit d'un composant de statistique (valeur + confiance +
│                        mention "indicatif" + lien d'amélioration)
└─ release.md          → liste de contrôle de mise en ligne (Partie 6.3)
```
Usage : *« Applique la compétence `pipeline-stage` pour écrire `ball.py`. »* Tu économises à chaque fois 30 à 50 lignes de consignes répétées — et surtout tu garantis l'homogénéité du code entre deux sessions séparées de trois semaines.

**Sous-agents / tâches parallèles.** Les offres Kimi récentes permettent plusieurs tâches d'agent en parallèle (4 sur les paliers élevés 🔵). Usage recommandé : un agent écrit le code du sprint pendant qu'un second agent, **sans voir ce code**, rédige les tests à partir des seuls critères d'acceptation. C'est la seule façon fiable d'éviter des tests écrits pour valider le code existant plutôt que le besoin réel. À faire systématiquement sur les Sprints 3 et 4, où une erreur silencieuse coûte des semaines.

---
