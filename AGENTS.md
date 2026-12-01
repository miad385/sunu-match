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
3. Migrations et déploiements : par défaut tu me donnes les commandes exactes et je les lance.
   Exception : un agent connecté directement à Supabase, Netlify ou GitHub (session Claude avec
   connecteurs) peut les appliquer lui-même quand je le demande explicitement.
4. Tu ne lis pas les fichiers vidéo, les Parquet ni les journaux complets. Tu écris des
   scripts qui les lisent.
5. Si une spécification de docs/ te semble fausse, tu le dis AVANT d'écrire le code.
6. Si une tâche dépasse 10 fichiers, tu me proposes de la découper.

## Documentation de référence
- RELAIS.md puis docs/relais/PASSATION.md — à lire en premier par toute IA.
- docs/00-ETAT-DU-PROJET.md  état détaillé : où en est le
  projet, ce qui est prouvé, ce qui ne l'est pas, la prochaine action. À mettre à
  jour à la fin de chaque session.
- docs/CONTINUER-SUR-KIMI.md installation, déblocage Supabase, prompts des sprints
- docs/startup-factory-os/   le système IA Startup Factory (modules 00 à 22)

## Autres documents (à lire à la demande, pas systématiquement)
- docs/02-prd.md            parcours, modèle de domaine, paliers matériels, statistiques
- docs/03-architecture.md   ADR, schéma SQL, pipeline IA, stockage, sécurité
- docs/07-tests.md          protocole de validation sur vidéos réelles
- docs/credits.md           consommation de crédits par sprint (tu l'alimentes à la fin)
