<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 3 — ARCHITECTURE TECHNIQUE (modules `09`, `10`, `11`)

## 3.1 Vue d'ensemble

```
┌───────────────────────────────────────────────────────────────────────────┐
│  CLIENT — PWA (React + TS + Vite + Tailwind)  ·  installable  ·  offline  │
│  Capture segmentée (MediaRecorder/fichier natif) · Upload TUS reprenable  │
│  Lecteur HLS + overlay radar 2D · Inférence légère WebGPU (option live)   │
└───────────────┬───────────────────────────────────────────────────────────┘
                │ HTTPS
┌───────────────▼───────────────┐      ┌──────────────────────────────────┐
│  NETLIFY                      │      │  SUPABASE                        │
│  Hébergement statique + CDN   │◄────►│  Postgres (schéma + RLS)         │
│  Functions (≤10 s / 26 s Pro) │      │  Auth (OTP téléphone, OAuth)     │
│  Background Functions (15 min)│      │  Storage (TUS, chunks 6 Mo)      │
│  Webhooks paiement            │      │  Realtime (live score/stats)     │
└───────────────┬───────────────┘      │  Edge Functions (Deno)           │
                │                      │  pg_cron → dispatch des jobs     │
                │                      └──────────────┬───────────────────┘
                │                                     │
      ┌─────────▼─────────────────────────────────────▼───────────┐
      │  FILE DE TRAVAUX (table `jobs` en Postgres, pas de broker)│
      └─────────┬─────────────────────────────────────────────────┘
                │ appel HTTP signé
┌───────────────▼────────────────────────────────────────────────────────────┐
│  WORKER IA — Python, conteneurisé, GPU serverless (Modal ; RunPod en secours)│
│  1 ingest/proxy (ffmpeg) → 2 calibration terrain → 3 détection → 4 suivi    │
│  → 5 équipes → 6 dossards → 7 ballon → 8 événements → 9 stats → 10 rendu    │
│  Écrit : Parquet (tracking) + lignes Postgres (events, stats) + MP4/HLS     │
└───────────────┬────────────────────────────────────────────────────────────┘
                │
┌───────────────▼──────────────┐  ┌──────────────────┐  ┌───────────────────┐
│ CLOUDFLARE R2                │  │ CLOUDFLARE STREAM│  │ SERVEUR SSK 3 To  │
│ proxies, HLS, clips, Parquet │  │ LIVE WHIP/WHEP   │  │ masters (froid)   │
│ egress 0 $ → VOD ici         │  │ <500 ms          │  │ via Tunnel + S3   │
└──────────────────────────────┘  └──────────────────┘  └───────────────────┘
```

## 3.2 Registre des décisions d'architecture (ADR — convention module `10` §8)

| ADR | Décision | Pourquoi | Conséquence négative acceptée |
|-----|----------|----------|-------------------------------|
| **001** | **Monolithe modulaire** : une PWA, une base Supabase, un worker Python. Pas de microservices. | Équipe de 1 + agents. L'OS le recommande explicitement en early stage. | Le worker devra être découpé au-delà de ~500 matchs/jour. |
| **002** | **File de travaux dans Postgres** (`jobs` + `pg_cron` + Edge Function de dispatch), pas de Redis/SQS/RabbitMQ. | Zéro composant à exploiter, transactionnel avec les données, observable en SQL. | Débit limité (largement suffisant : quelques milliers de jobs/jour). |
| **003** | **Détecteur = RF-DETR (Apache 2.0)** en production. Ultralytics YOLO (v11/26) **uniquement** pour les expérimentations locales. | 🔴 **PIÈGE DE LICENCE** : Ultralytics est en **AGPL-3.0** — un SaaS commercial qui l'utilise doit soit publier tout son code source, soit acheter une licence entreprise. RF-DETR est en Apache 2.0 (tailles Nano→Large) et au moins aussi précis 🔵. | Écosystème d'outils un peu moins fourni que YOLO. |
| **004** | **Suivi = ByteTrack**, puis BoT-SORT + ReID en V2. | Rapide, sans apprentissage, éprouvé sur le sport. | Perd des identités sur occlusions longues → compensé par l'ADR-007. |
| **005** | **Calibration terrain = détection de points-clés** (32 points : coins, ronds, surfaces) → homographie, lissée temporellement avec RANSAC. **Repli manuel obligatoire** : l'utilisateur place 4 coins dans l'interface. | Les terrains de quartier n'ont pas toujours de lignes visibles. Le repli manuel est ce qui fait que ça marche *partout*. | Une intervention humaine de 20 s sur les terrains sans marquage. |
| **006** | **Géométrie paramétrable** (`pitch_profiles`), stats en mètres. | 11v11, 8v8, petit camp, demi-terrain. | Il faut demander les dimensions (ou les estimer et laisser corriger). |
| **007** | **Identification des joueurs en 3 couches** : (a) OCR de dossard sur les crops, (b) embedding d'apparence **limité au match**, (c) **validation humaine assistée** avec propagation. **Pas de reconnaissance faciale.** | Précision réelle + conformité. Trois tapes humaines valent mieux qu'un modèle qui se trompe silencieusement. | Ce n'est pas 100 % automatique — et c'est assumé dans l'UX. |
| **008** | **Événements = géométrie d'abord, modèle ensuite.** Possession/passes/tirs déduits des trajectoires ; modèle d'action spotting temporel ajouté en V2 pour les 12 classes fines. | Livre de la valeur dès la V1 sans dépendre d'un entraînement. | Classes fines (header, cross, tackle) imprécises en V1. |
| **009** | **Montage = FFmpeg déterministe** (coupes, overlays, habillage SVG/Lottie). Le génératif (Higgsfield, Veo 3.x, Kling) sert **uniquement** aux intros, transitions, affiches et teasers — **jamais au contenu du match**. | Intégrité sportive : on ne génère pas une action qui n'a pas eu lieu. Et c'est 100× moins cher. | Esthétique moins « cinéma » sur le corps du montage. |
| **010** | **Live = WHIP → Cloudflare Stream** (GA depuis le 15/10/2026, <500 ms annoncé 🔵), lecture WHEP ou HLS selon l'appareil. | Pas de serveur de média à exploiter. | Facturation à la minute livrée → réservé au live. |
| **011** | **Stockage à trois niveaux** : chaud = R2 (proxies, HLS, clips, Parquet ; **egress gratuit**) · live = Stream · froid = **serveur SSK 3 To** chez toi, exposé en S3 (Garage ou MinIO) derrière Cloudflare Tunnel. | Divise le coût de diffusion par 10 et met les masters à coût nul. | Ton serveur devient un maillon à sauvegarder et surveiller (voir §3.9). |
| **012** | **BYOK** : table `provider_keys` chiffrée (pgsodium/Vault). Tous les appels sortants partent des Edge Functions, **jamais du navigateur**. | L'utilisateur peut brancher ses propres clés (Roboflow, ElevenLabs, Higgsfield, modèle LLM) → son coût, pas le tien. | Surface de configuration plus large à documenter. |
| **013** | **Supabase Pro dès le Sprint 1.** | Le palier gratuit plafonne à **50 Mo par fichier** : rédhibitoire pour la vidéo. Sur offre payante, la limite globale configurable monte à 500 Go 🔵, uploads reprenables TUS par morceaux de 6 Mo. | 25 $/mois HT dès le départ. |
| **014** | **Pas de traitement vidéo lourd dans les fonctions Netlify.** Les fonctions synchrones s'arrêtent à 10 s (26 s sur Pro) ; les Background Functions vont à 15 min mais avec une **charge utile d'entrée très réduite** (~250 Ko) 🔵. Elles servent donc à *orchestrer*, pas à *calculer*. | Contrainte dure de la plateforme. | Toute la vidéo passe par le worker GPU. |
| **015** | **Capture mobile par segments de 5 min**, pas un seul long enregistrement. | ❗ `MediaRecorder` sur iOS est documenté comme instable sur les longs enregistrements (plantages, fichiers tronqués) 🔵. La capture segmentée transforme un risque bloquant en incident mineur. | Un recollage (concat ffmpeg) côté worker. |

## 3.3 Stack détaillée

**Front :** React 18 + TypeScript + Vite + Tailwind + shadcn/ui · `@supabase/supabase-js` · `tus-js-client` (ou Uppy) pour les uploads · `hls.js` pour la lecture · `react-router` · Zustand · `vite-plugin-pwa` (Workbox) · Recharts ou visx pour les graphiques · canvas 2D pour le radar terrain · `onnxruntime-web` (WebGPU) en option pour l'inférence embarquée.

**Back :** Supabase (Postgres 15+, extensions `pgcrypto`, `pg_cron`, `postgis` **non requis** — la géométrie est simple, on reste en float), Auth (OTP SMS + Google), Storage, Realtime, Edge Functions (Deno/TypeScript).

**Worker :** Python 3.12 · `ffmpeg` · `rfdetr` ou `onnxruntime-gpu` · `supervision` (annotation, ByteTrack) · `opencv-python-headless` · `numpy`/`polars`/`pyarrow` · `transformers` (SigLIP pour les équipes, PARSeq/TrOCR pour les dossards) · `boto3` (R2/SSK) · conteneur Docker déployé sur Modal.

**CI/CD :** GitHub Actions → lint + types + tests + build ; déploiement Netlify par l'intégration Git ; `modal deploy` pour le worker ; migrations Supabase par `supabase db push` dans la CI.

## 3.4 Schéma de base de données (à faire produire tel quel par Kimi au Sprint 1)

```sql
-- =========================================================
-- eAfrica Vision — schéma v1
-- =========================================================
create extension if not exists pgcrypto;
create extension if not exists pg_cron;

-- ---------- Énumérations ----------
create type sport_t          as enum ('football','futsal','basket','handball','rugby','efootball','other');
create type match_format_t   as enum ('11v11','9v9','8v8','7v7','6v6','5v5','4v4','3v3','2v2','1v1','other');
create type pitch_marking_t  as enum ('full','half','small','none');
create type team_kind_t      as enum ('fixed','adhoc');
create type org_kind_t       as enum ('club','organization','school','academy','federation','other');
create type visibility_t     as enum ('private','team','org','link','public');
create type rec_source_t     as enum ('phone_app','phone_upload','action_cam','panoramic','veo','drone','rtmp','screen_capture');
create type rec_position_t   as enum ('sideline_center','sideline_offset','behind_goal','corner','elevated','handheld','unknown');
create type job_type_t       as enum ('ingest','calibrate','detect','track','identify','events','stats','render','live','export','purge');
create type job_status_t     as enum ('queued','running','done','failed','cancelled');
create type event_t          as enum ('goal','shot','shot_on_target','save','pass','pass_failed','cross','header','drive',
                                      'tackle','interception','block','foul','card_yellow','card_red','throw_in','corner',
                                      'offside_hint','free_kick','penalty','out','kickoff','half_start','half_end','sub');
create type src_quality_t    as enum ('auto','assisted','validated','manual');
create type consent_kind_t   as enum ('image_rights','minor_guardian','appearance_embedding','marketing');

-- ---------- Identité ----------
create table profiles (
  id            uuid primary key references auth.users on delete cascade,
  display_name  text not null,
  handle        text unique,
  phone         text,
  country       text default 'SN',
  avatar_url    text,
  birth_year    int,
  -- NE PAS utiliser de colonne générée ici : now() n'est pas immutable, Postgres refuserait.
  -- La minorité se calcule par fonction immuable sur l'année de référence.
  guardian_consent_required boolean default false,
  preferred_foot text,
  position      text,
  created_at    timestamptz default now()
);

-- Minorité : fonction (et non colonne générée), appelée dans les contraintes et les vues
create or replace function is_minor(p_birth_year int) returns boolean
language sql immutable as $$
  select p_birth_year is not null
     and p_birth_year > (extract(year from current_date)::int - 18)
$$;
-- Note : `immutable` est ici un choix assumé (le résultat change au 1er janvier) afin de
-- pouvoir l'utiliser en contrainte ; la vérification de référence reste côté application et
-- dans la politique RLS de visibilité publique.

create table organizations (
  id uuid primary key default gen_random_uuid(),
  kind org_kind_t not null default 'club',
  name text not null,
  slug text unique not null,
  logo_url text, city text, country text default 'SN',
  owner_id uuid references profiles(id),
  created_at timestamptz default now()
);
create table org_members (
  org_id uuid references organizations(id) on delete cascade,
  profile_id uuid references profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','coach','analyst','member')),
  primary key (org_id, profile_id)
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete set null,
  name text not null,
  kind team_kind_t not null default 'adhoc',
  colors jsonb default '{"primary":"#000000","secondary":"#ffffff","gk":"#ffcc00"}'::jsonb,
  logo_url text,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);
create table team_members (
  team_id uuid references teams(id) on delete cascade,
  profile_id uuid references profiles(id) on delete cascade,
  shirt_number int, position text,
  status text default 'active',
  primary key (team_id, profile_id)
);

-- ---------- Lieu et géométrie ----------
create table pitch_profiles (
  id uuid primary key default gen_random_uuid(),
  label text,
  length_m numeric(5,2) not null default 105,
  width_m  numeric(5,2) not null default 68,
  marking  pitch_marking_t not null default 'full',
  surface  text default 'grass',
  goal_w_m numeric(4,2) default 7.32,
  goal_h_m numeric(4,2) default 2.44,
  is_estimated boolean default false
);
create table venues (
  id uuid primary key default gen_random_uuid(),
  name text not null, city text, lat numeric, lon numeric,
  default_pitch_profile uuid references pitch_profiles(id),
  created_by uuid references profiles(id)
);

-- ---------- Compétition et match ----------
create table competitions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  name text not null, slug text unique,
  sport sport_t default 'football',
  format text, season text,
  branding jsonb default '{}'::jsonb,
  visibility visibility_t default 'public',
  created_at timestamptz default now()
);

create table matches (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid references competitions(id) on delete set null,
  venue_id uuid references venues(id),
  pitch_profile_id uuid references pitch_profiles(id),
  sport sport_t not null default 'football',
  format match_format_t not null default '11v11',
  pipeline_profile text not null default 'football_v1',
  kickoff_at timestamptz,
  halves int default 2, half_minutes int default 45,
  status text default 'draft' check (status in ('draft','recording','uploaded','processing','ready','failed','archived')),
  score_a int default 0, score_b int default 0,
  score_source src_quality_t default 'auto',
  visibility visibility_t default 'link',
  join_code text unique,                       -- QR code pour rattacher les joueurs
  owner_id uuid references profiles(id),
  owner_org_id uuid references organizations(id),
  confidence numeric(3,2),                     -- confiance globale de l'analyse
  created_at timestamptz default now()
);
create index on matches (owner_id, created_at desc);
create index on matches (competition_id, kickoff_at);

create table match_teams (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  side char(1) not null check (side in ('A','B')),
  team_id uuid references teams(id),
  label text not null,
  color text,
  score int default 0,
  unique (match_id, side)
);

create table match_lineups (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  match_team_id uuid references match_teams(id) on delete cascade,
  profile_id uuid references profiles(id),      -- null si invité
  guest_name text,                              -- joueur sans compte
  shirt_number int,
  role text default 'player' check (role in ('player','gk','coach','referee','staff')),
  minute_in int default 0, minute_out int,
  check (profile_id is not null or guest_name is not null)
);
create index on match_lineups (match_id);

-- ---------- Captation ----------
create table recordings (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  source rec_source_t not null default 'phone_app',
  position rec_position_t default 'unknown',
  device_label text, width int, height int, fps numeric(5,2),
  started_at timestamptz, duration_ms bigint,
  offset_ms bigint default 0,                   -- synchronisation multi-caméra
  master_uri text,                              -- serveur froid SSK
  proxy_uri text,                               -- R2 : 720p pour l'analyse
  hls_uri text,                                 -- R2 : lecture
  bytes bigint,
  status text default 'pending',
  created_at timestamptz default now()
);
create table recording_segments (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid references recordings(id) on delete cascade,
  idx int not null, uri text, bytes bigint,
  started_at timestamptz, duration_ms int,
  checksum text, uploaded boolean default false,
  unique (recording_id, idx)
);

create table calibrations (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid references recordings(id) on delete cascade,
  frame_idx int not null,
  homography double precision[9] not null,
  keypoints jsonb,
  method src_quality_t default 'auto',
  confidence numeric(3,2),
  unique (recording_id, frame_idx)
);

-- ---------- Travaux ----------
create table jobs (
  id bigserial primary key,
  match_id uuid references matches(id) on delete cascade,
  recording_id uuid references recordings(id) on delete cascade,
  type job_type_t not null,
  status job_status_t not null default 'queued',
  priority int default 5,
  payload jsonb default '{}'::jsonb,
  provider text,                                 -- modal | runpod | local
  attempts int default 0, max_attempts int default 3,
  cost_cents numeric(10,4) default 0,            -- coût réel, pour les COGS
  gpu_seconds numeric(10,2) default 0,
  error text,
  queued_at timestamptz default now(), started_at timestamptz, finished_at timestamptz
);
create index on jobs (status, priority desc, queued_at);

-- ---------- Résultats ----------
-- tracking brut : en Parquet dans l'object storage, PAS ici.
create table tracking_artifacts (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  recording_id uuid references recordings(id) on delete cascade,
  kind text not null check (kind in ('tracks_parquet','ball_parquet','homography_parquet','events_raw')),
  uri text not null, rows bigint, bytes bigint,
  created_at timestamptz default now()
);

create table player_identities (                 -- piste de suivi ↔ joueur réel
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  track_id int not null,
  side char(1), shirt_number int,
  lineup_id uuid references match_lineups(id),
  method src_quality_t default 'auto',
  confidence numeric(3,2),
  unique (match_id, track_id)
);

create table events (
  id bigserial primary key,
  match_id uuid references matches(id) on delete cascade,
  t_ms bigint not null,
  half int default 1,
  type event_t not null,
  side char(1),
  lineup_id uuid references match_lineups(id),
  track_id int,
  x_m numeric(6,2), y_m numeric(6,2),
  end_x_m numeric(6,2), end_y_m numeric(6,2),
  outcome text, xg numeric(4,3),
  confidence numeric(3,2),
  source src_quality_t default 'auto',
  validated_by uuid references profiles(id),
  meta jsonb default '{}'::jsonb
);
create index on events (match_id, t_ms);
create index on events (match_id, type);

create table possession_segments (
  id bigserial primary key,
  match_id uuid references matches(id) on delete cascade,
  start_ms bigint, end_ms bigint,
  side char(1), lineup_id uuid references match_lineups(id),
  confidence numeric(3,2)
);

create table player_match_stats (
  match_id uuid references matches(id) on delete cascade,
  lineup_id uuid references match_lineups(id) on delete cascade,
  minutes numeric(5,1), distance_m numeric(8,1),
  sprints int, top_speed_kmh numeric(4,1),
  touches int, passes int, passes_ok int, key_passes int,
  shots int, shots_on int, goals int, assists int,
  duels int, duels_won int, tackles int, interceptions int, fouls int,
  possession_s numeric(7,1),
  avg_x_m numeric(6,2), avg_y_m numeric(6,2),
  heatmap_uri text, rating numeric(3,1), confidence numeric(3,2),
  primary key (match_id, lineup_id)
);

create table match_stats (
  match_id uuid primary key references matches(id) on delete cascade,
  possession_a numeric(4,1), possession_b numeric(4,1),
  passes_a int, passes_b int, pass_acc_a numeric(4,1), pass_acc_b numeric(4,1),
  shots_a int, shots_b int, xg_a numeric(4,2), xg_b numeric(4,2),
  formation_a text, formation_b text,
  pass_network_uri text, shotmap_uri text, intensity_uri text,
  confidence numeric(3,2), computed_at timestamptz default now()
);

-- ---------- Médias produits ----------
create table clips (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  kind text not null check (kind in ('goal','shot','skill','save','highlights','full','player_reel','intro','teaser')),
  lineup_id uuid references match_lineups(id),
  start_ms bigint, end_ms bigint,
  aspect text default '16:9' check (aspect in ('16:9','9:16','1:1','4:5')),
  uri text, thumb_uri text, duration_ms int,
  template text, status text default 'pending',
  views int default 0, created_at timestamptz default now()
);

create table live_sessions (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  cf_live_input_id text, whip_url text, whep_url text, hls_url text,
  status text default 'idle', started_at timestamptz, ended_at timestamptz,
  peak_viewers int default 0, minutes_delivered numeric(10,2) default 0
);

-- ---------- Comptes, crédits, conformité ----------
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles(id), owner_org_id uuid references organizations(id),
  plan text not null check (plan in ('free','player','team','club','competition','pro')),
  status text default 'active', seats int default 1,
  renews_at timestamptz, provider text, provider_ref text
);
create table credits_ledger (
  id bigserial primary key,
  owner_id uuid references profiles(id), owner_org_id uuid references organizations(id),
  delta numeric(10,2) not null,                 -- en minutes analysables
  reason text not null, ref_match uuid references matches(id),
  created_at timestamptz default now()
);
create table provider_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles(id), owner_org_id uuid references organizations(id),
  provider text not null,                       -- roboflow | elevenlabs | higgsfield | moonshot | openai | custom
  key_encrypted bytea not null,                 -- pgsodium / Vault
  label text, is_default boolean default false,
  created_at timestamptz default now()
);
create table consents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references profiles(id) on delete cascade,
  kind consent_kind_t not null,
  granted boolean not null,
  guardian_name text, guardian_contact text,
  evidence_uri text, granted_at timestamptz default now(),
  revoked_at timestamptz
);
create table blur_requests (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete cascade,
  profile_id uuid references profiles(id),
  lineup_id uuid references match_lineups(id),
  status text default 'queued', created_at timestamptz default now()
);
create table audit_log (
  id bigserial primary key,
  actor uuid, action text, entity text, entity_id text,
  meta jsonb, created_at timestamptz default now()
);
```

**Buckets de stockage à créer** : `proxies` (privé), `clips` (public via CDN), `thumbs` (public), `avatars` (public), `exports` (privé), `datasets` (privé), `segments` (privé, TTL 7 jours après recollage).

**Politiques RLS — les 6 règles à implémenter et à tester** :
1. Un profil ne lit et n'écrit que sa propre ligne (sauf champs publics : `display_name`, `handle`, `avatar_url`).
2. Un match est lisible si : `visibility='public'`, ou `visibility='link'` avec le `join_code`, ou le demandeur est propriétaire / membre d'une équipe alignée / membre de l'organisation.
3. **Un joueur accède toujours à ses propres clips et statistiques**, même sur un match privé où il était aligné.
4. `events`, `player_match_stats`, `clips` héritent de la visibilité de leur match (fonction `can_read_match(match_id)` en `security definer`).
5. Seul le `service_role` écrit dans `jobs`, `tracking_artifacts`, `events`, `*_stats`. Le client ne fait que lire.
6. `provider_keys` : lecture interdite au client, y compris au propriétaire (écriture seule + usage côté serveur).

❗ **Test obligatoire** : un script `tests/rls.spec.ts` qui, avec trois utilisateurs factices, tente 25 accès interdits et exige 25 refus. Ce test tourne dans la CI. Une fuite RLS sur des vidéos de mineurs n'est pas un bug, c'est un incident grave.

## 3.5 Le pipeline IA, étape par étape

C'est le cœur technique. Chaque étape est un module Python indépendant, testable seul, avec entrée et sortie sur fichier.

**Étape 1 — Ingest (`ingest.py`, CPU)**
Recollage des segments (`ffmpeg concat`), extraction des métadonnées (résolution, fps, rotation, EXIF), génération du **proxy d'analyse** 720p à 25 fps en H.264, du **HLS de lecture** (segments de 4 s, 2 rendus : 480p et 720p), et des vignettes. Le master partant vers le stockage froid. Détection de l'orientation portrait (un téléphone filmé à la verticale, ça arrive : on le signale à l'utilisateur, on ne le refuse pas).

**Étape 2 — Calibration terrain (`calibrate.py`, GPU léger)**
Détection des points-clés du terrain à 2 images/seconde. Estimation de l'homographie par RANSAC, puis **lissage temporel** (la caméra d'un téléphone bouge en permanence : sans lissage, les trajectoires tremblent et les distances explosent). Score de confiance par frame. Si la confiance médiane < 0,5 → bascule en mode manuel : on renvoie 4 images au client, l'utilisateur place les coins, on recalcule. Le `pitch_profile` donne l'échelle réelle en mètres.

**Étape 3 — Détection (`detect.py`, GPU)**
RF-DETR sur le proxy à 5 fps (ajustable par `pipeline_profile`). Classes : `player`, `goalkeeper`, `referee`, `ball`. Lot de 16 à 32 frames. Export en Parquet : `frame, cls, conf, x1, y1, x2, y2`.

**Étape 4 — Suivi (`track.py`, CPU/GPU)**
ByteTrack sur les détections de joueurs. Interpolation des trous courts (< 0,5 s). Pour chaque piste : projection du point d'appui (centre bas de la boîte) par l'homographie → coordonnées en mètres. Filtrage de Kalman sur les positions au sol. Rejet des pistes hors terrain (spectateurs, remplaçants sur le banc) : **un filtre géométrique simple qui élimine 90 % du bruit.**

**Étape 5 — Équipes (`teams.py`, GPU)**
Embeddings SigLIP des crops de torse → réduction UMAP → KMeans en 2 groupes (+ gardiens traités à part par couleur distincte et proximité du but). Association groupe → côté A/B via les couleurs déclarées à la composition des équipes. Vote majoritaire par piste (une piste garde une couleur stable : on décide une fois, pas à chaque frame).

**Étape 6 — Dossards et identités (`identify.py`, GPU)**
Sur les crops de dos les mieux résolus (sélection par netteté et taille), OCR spécialisé (PARSeq/TrOCR) → vote pondéré par piste. Puis **réconciliation avec `match_lineups`** : le n°7 détecté devient le joueur déclaré n°7. Pour les pistes non résolues : l'écran de validation humaine. Les 3 corrections de l'utilisateur sont **propagées** par similarité d'apparence aux pistes voisines.

**Étape 7 — Ballon (`ball.py`, GPU)**
Le point dur. Le ballon fait 15 px sur une vidéo de téléphone. Technique : **inférence par fenêtre glissante** (on découpe la frame en tuiles qui se chevauchent, on détecte en haute résolution locale), suivi par filtre de Kalman avec modèle balistique, interpolation des occlusions, et détection des « porteurs » (joueur le plus proche du ballon sous un seuil de distance). Quand le ballon est perdu plus de 2 s, on bascule sur un **proxy de possession** : barycentre du jeu et densité des joueurs (moins précis, honnêtement signalé).

**Étape 8 — Événements (`events.py`, CPU)**
Règles géométriques, toutes avec un score de confiance :
- *Possession* : porteur du ballon stable pendant > 0,4 s.
- *Passe* : changement de porteur entre deux joueurs du même côté, avec déplacement du ballon > 3 m.
- *Perte de balle* : changement de porteur entre deux côtés.
- *Tir* : vecteur du ballon dirigé vers la cage adverse avec vitesse > seuil, depuis moins de 40 m.
- *But* : ballon franchissant la ligne de but (zone projetée) + arrêt du jeu + retour au centre dans les 60 s qui suivent (triple confirmation ; c'est cette redondance qui donne les 80 % de détection visés).
- *Sortie, touche, corner* : franchissement des lignes latérales/de fond.
- *xG* 🟡 : modèle logistique simple distance + angle, explicitement étiqueté « estimation ».
En V2, un modèle d'action spotting temporel vient affiner les 12 classes fines et corriger les règles.

**Étape 9 — Statistiques (`stats.py`, CPU)**
Agrégation Polars des Parquet → `player_match_stats`, `match_stats`, `possession_segments`. Génération des images : heatmap par joueur (PNG), réseau de passes, carte des tirs, courbe d'intensité. Calcul de la **confiance globale du match** = moyenne pondérée des confiances d'étape — c'est elle qui s'affiche sur la page match.

**Étape 10 — Rendu (`render.py`, CPU)**
Sélection des moments : tous les buts (±8 s avant, +12 s après), les tirs, les arrêts, les séquences à forte intensité. Montage FFmpeg avec habillage (score en incrustation, nom du joueur, logo de la compétition, transitions). Trois sorties : temps forts 16:9 (3-5 min), clip par but en 9:16 (20-30 s), bobine par joueur. Option commentaire IA : script généré depuis la timeline puis synthèse vocale, mixé sous la piste d'ambiance.

**Contrat d'interface du worker** (à respecter strictement) :
```python
# un seul point d'entrée, un seul dictionnaire de sortie
def run(job: dict) -> dict:
    """job = {id, type, match_id, recording_id, payload, pitch_profile, tiers}
       retour = {status, artifacts: [...], metrics: {...}, cost: {gpu_seconds, cents}, confidence}"""
```
Chaque étape écrit son artefact et met à jour `jobs` ; **une étape qui échoue ne fait pas échouer le match** : on livre ce qu'on a (règle n°1 du produit).

## 3.6 Live

```
Téléphone (PWA) ──WebRTC/WHIP──► Cloudflare Stream Live Input ──WHEP──► spectateurs (<500 ms 🔵)
       │                                      └──HLS──► spectateurs sur réseau faible (3-8 s)
       └──1 frame/s──► Edge Function ──► worker léger (modèle nano) ──► Realtime ──► overlay score/stats
```
- Création du `live_input` Cloudflare par Edge Function ; l'URL WHIP **contient le secret de diffusion** : elle ne doit jamais être exposée côté spectateur. 🔴
- Score live : saisie manuelle en 2 tapes **plus** proposition automatique (« but détecté, confirmer ? »).
- Enregistrement du live conservé comme `recording` → analyse complète lancée à la fin du match.
- Chat et réactions via Supabase Realtime (modération : mots interdits + signalement).
- Garde-fou coût : le live est le seul poste facturé à la minute livrée. Compteur `minutes_delivered` par session + plafond par offre, sinon une compétition virale peut coûter cher en une soirée.

## 3.7 Montage, habillage et génératif

| Besoin | Outil | Règle |
|--------|-------|-------|
| Coupes, overlays, concat, formats verticaux | **FFmpeg** | Déterministe, gratuit, rapide. 100 % du corps du montage. |
| Habillage animé (score, noms, logos) | Templates **SVG/Lottie** rendus par FFmpeg | Un template = un fichier versionné, personnalisable par compétition. |
| Intro, transitions, affiche de match, teaser | **Higgsfield** (Veo 3.x, Kling 3.x, Seedance… via sa suite) 🔵 | Génératif uniquement sur ce qui n'est pas du jeu. Mise en cache agressive : une intro générée est réutilisée toute la saison. |
| Commentaire et voix off | **ElevenLabs** (TTS) sur script généré | Langues : français d'abord, wolof en V2 🟡. Toujours désactivable. |
| Musique | Bibliothèque libre de droits | 🔴 Ne jamais utiliser de musique commerciale dans un contenu partageable. |

❗ **Interdit absolu** : générer ou « embellir » une action de jeu par l'IA génératrice. Un but qui n'a pas eu lieu, un geste reconstruit : c'est la fin de la crédibilité du produit, et un risque de litige dans une compétition. Le génératif habille, il ne raconte pas.

## 3.8 BYOK — « l'utilisateur choisit ses API »

Table `provider_keys` + écran « Mes clés ». Pour chaque capacité, une **chaîne de repli** déclarée en configuration :

```jsonc
// config/providers.json
{
  "detection":   ["self_rfdetr_modal", "roboflow_hosted", "user_custom_endpoint"],
  "ocr_jersey":  ["self_parseq", "user_openai_vision", "user_moonshot_vision"],
  "tts":         ["user_elevenlabs", "self_piper_local"],
  "generative":  ["user_higgsfield", "user_fal", "none"],
  "llm_text":    ["self_kimi_k2_7", "user_moonshot", "user_openai", "user_anthropic"]
}
```
Règles : (1) si l'utilisateur a une clé, **sa clé est utilisée en priorité et son coût est à sa charge** — affiché clairement ; (2) sans clé, on utilise le quota de la plateforme, décompté en crédits ; (3) tous les appels partent des Edge Functions ; (4) chaque appel est journalisé avec son coût dans `jobs.cost_cents` ; (5) un endpoint personnalisé doit passer un test de conformité de schéma avant d'être activé.

## 3.9 Stockage hybride avec ton serveur 3 To

```
Worker ──(master 1080p)──► rclone/S3 ──► Serveur SSK 3 To (chez toi)
                                           ├── Garage ou MinIO (API S3)
                                           ├── Cloudflare Tunnel (pas d'IP publique, pas de port ouvert)
                                           └── /masters/{année}/{mois}/{match_id}/master.mp4
```
- **Exposition** : `cloudflared tunnel` → `https://cold.tondomaine.com`, authentification par clés S3 **et** jeton Cloudflare Access. Jamais de port NAT ouvert sur ta box. 🔴
- **Mode dégradé obligatoire** : si le serveur est hors ligne (coupure de courant, modem), le worker écrit le master dans R2 avec un marqueur `pending_cold_move`, et un job `pg_cron` nocturne le déplace dès que le tunnel répond. **L'indisponibilité de ta maison ne doit jamais bloquer un match.**
- **Capacité** : un master de 90 min en 1080p pèse ~8 à 10 Go → **3 To ≈ 300 à 370 matchs**. À 50 matchs/mois, tu es plein en 6 à 7 mois. Prévoir dès maintenant la règle de cycle de vie : masters conservés 90 jours, puis réencodés en 720p (÷3) ou supprimés si le proxy et les clips suffisent. À inscrire dans les CGU.
- **Sauvegarde** : le master n'est pas sacré (le proxy et les clips sont dans R2, redondés). Mais la **base Postgres**, elle, est sacrée : sauvegarde quotidienne Supabase + export hebdomadaire `pg_dump` chiffré vers Google Drive *et* vers le serveur. Une sauvegarde jamais restaurée n'existe pas (module `10` §11) : **teste une restauration complète avant la mise en ligne**, et note la date dans `docs/dr.md`.

## 3.10 PWA : capture mobile et mode hors-ligne

C'est l'endroit où les projets de ce type meurent. Les trois pièges et leurs contournements :

1. **iOS et les longs enregistrements.** `MediaRecorder` sur iOS est documenté comme défaillant au-delà de quelques minutes (rechargement de page, fichiers tronqués) 🔵. **Solution à deux voies** : (a) sur iOS, proposer d'abord la **capture native** via `<input type="file" accept="video/*" capture="environment">` — l'application Caméra du système enregistre les 90 minutes de façon fiable, puis l'utilisateur importe le fichier ; (b) sur Android/Chrome et en mode « assisté », utiliser `MediaRecorder` avec `timeslice` et **fermeture d'un segment toutes les 5 minutes**, chaque segment étant immédiatement poussé en upload. Le choix est automatique, avec un bouton pour forcer l'autre mode.
2. **L'écran qui s'éteint, l'appel qui arrive, le navigateur mis en arrière-plan.** `navigator.wakeLock` quand disponible, détection de `visibilitychange` pour clôturer proprement le segment en cours, reprise automatique, et avertissement explicite avant le coup d'envoi (« branche le téléphone, mets en mode avion si tu n'as pas de données, l'upload reprendra après »).
3. **Le réseau sénégalais.** Upload **TUS reprenable** par morceaux de 6 Mo, file d'attente persistée en IndexedDB, reprise automatique, et **upload différé par Wi-Fi** : l'utilisateur peut filmer sans réseau et tout envoyer le soir à la maison. C'est une fonctionnalité, pas un pis-aller : à mettre en avant dans l'interface.

Autres éléments PWA : manifeste + icônes + écran d'accueil ; Workbox (cache de l'app en *stale-while-revalidate*, médias jamais mis en cache) ; `beforeinstallprompt` avec une invite à l'installation après le premier match ; notifications Web Push sur Android (iOS seulement si l'app est installée) ; mode basse consommation de données (vignettes seules, lecture en 480p par défaut).

## 3.11 Observabilité, quotas et anti-abus (modules `10`, `11`, `19`)

- **Les 3 piliers** : logs structurés JSON (worker + Edge Functions), métriques (jobs par statut, durée par étape, secondes GPU, coût par match, taux de confiance moyen), traces légères par `job_id` de bout en bout.
- **Tableau de bord d'exploitation** (page admin) : file d'attente, jobs échoués, coût du jour, top 10 matchs les plus coûteux, stockage consommé par offre.
- **SLO de départ** 🟡 : 95 % des matchs analysés en moins de 45 min ; 99 % des uploads aboutis ; coût moyen par match < 0,30 $ HT.
- **Alertes** : échec de job 3 fois, coût journalier > seuil, file > 50, tunnel du serveur froid injoignable > 2 h, taux de confiance moyen en chute (= régression de modèle).
- **Anti-abus** : quota d'uploads par compte et par jour ; taille et durée maximales par fichier ; détection de contenu non sportif (un modèle de classification rapide sur 10 frames avant de lancer un job GPU complet — sinon n'importe qui transforme ton GPU en ferme de calcul gratuite) ; vérification du téléphone à l'inscription ; `rate limit` sur les Edge Functions.
- **Suivi des coûts par match** : la colonne `jobs.cost_cents` est renseignée par le worker à chaque étape. C'est ce qui alimente les COGS du module `06` — sans ça, tu pilotes à l'aveugle.

## 3.12 Sécurité (module `11`)

| Surface | Mesure | Priorité |
|---------|--------|----------|
| Base de données | RLS activé sur **toutes** les tables, sans exception ; fonctions `security definer` auditées ; test automatisé de 25 accès interdits | Sprint 1 |
| Clés | `service_role` uniquement côté serveur ; `provider_keys` chiffrées (pgsodium) ; rotation documentée ; aucune clé dans le dépôt (hook `gitleaks` en pre-commit + scan dans la CI) | Sprint 0 |
| Médias | Buckets privés par défaut ; URLs signées à durée courte (15 min) pour les proxies et exports ; clips publics servis par le CDN avec un chemin non devinable | Sprint 2 |
| Uploads | Validation du type MIME **et** de l'en-tête réel du fichier ; taille et durée plafonnées ; nom de fichier normalisé ; analyse antivirus sur les uploads non vidéo | Sprint 2 |
| Live | L'URL WHIP est un secret : jamais renvoyée au spectateur, jamais journalisée | Sprint 6 |
| Mineurs | Visibilité publique interdite sans consentement du représentant légal ; floutage sur demande ; pas d'embedding d'apparence persistant | Sprint 1 🔴 |
| Dépendances | `npm audit` + `pip-audit` dans la CI ; mises à jour mensuelles ; versions figées | Sprint 0 |
| Accès admin | Authentification à deux facteurs sur Supabase, Netlify, Cloudflare, GitHub, Modal — **à faire aujourd'hui, avant même le premier commit** | Immédiat |
| Journal | `audit_log` sur toute action sensible (suppression, changement de visibilité, export de données) | Sprint 1 |

---
