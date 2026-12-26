# PASSATION — le bâton du relais

## 26/12/2026 (13 h 15) — Lot B : Dashboards Pro avec graphiques, Profil Joueur noté `/10` & Barème Super Admin (Antigravity, `main` uniquement)

- **Migration `0044_player_ratings.sql`** appliquée sur `vxhxqqcsumbnazxourqe` et verrouillée (`44` migrations) :
  - Table `rating_config` (note de base `6,0`, poids configurables, multiplicateurs par poste `GK/DEF/MID/ATT`) + colonnes `auto_rating`, `admin_rating`, `rating_source`, `rating_note` sur `player_match_stats`.
  - RPC sécurisées Super Admin : `admin_update_rating_config`, `admin_set_player_rating` (surcharge ou retour auto, journalisé dans `audit_log`), `admin_list_match_ratings`.
- **Moteur & Profil Joueur (`playerRating.ts`, `ratingService.ts`, `Profile.tsx`, `MyStats.tsx`)** :
  - Calcul fiable `/10` pondéré par poste avec décomposition explicable (buts, passes déc., précision passes, duels, récupérations, volume km/90, fautes, amortissement < 20 min).
  - `/profil` et `/mes-stats` enrichis : note moyenne `/10`, courbe SVG d’évolution des notes (`RatingTrendChart`), radar 5 axes (`PerformanceRadar`), historique des matchs notés (`Auto` vs `Validé admin` + commentaire).
- **Dashboards modernisés par rôle (`WorkspaceHome.tsx`, `DashboardCharts.tsx`, `dashboardService.ts`)** :
  - Bandeau **Prochain match avec compte à rebours temps réel** (check-in + coup d’envoi), tuiles KPIs, graphiques SVG (`RatingTrendChart`, `MatchGoalsBarChart`), filtres **Tous / À venir / Joués** et barre d’actions rapides.
- **Super Admin (`Admin.tsx`, `AdminRatingsPanel.tsx`)** : réglage en direct du barème global `/10` (avec simulateur) + édition/validation manuelle des notes de chaque joueur par match dans `/admin/matchs` et `/admin/notations`.
- **Gel respecté** : poussé **uniquement sur `main`** (`sunu-match.netlify.app`), zéro modification dans `worker/` ni sur `codex/alpha-terrain` (image GPU RunPod `08c8c14` intacte).

## 26/12/2026 (13 h) — Lot A : Assistant Nouveau Match sans doublon & Carte Satellite Plein Écran mobile (Antigravity, `main` uniquement)

- **`NewMatch.tsx` & `VenueSelect.tsx`** : suppression des doublons (matériel en double, option obsolète `veo`, double saisie terrain). Parcours strict en 3 étapes : **1. Équipes & Horaires** → **2. Terrain & Format** (sélection visuelle du complexe/zone en premier avec héritage automatique `L × W`, surface et marquage repliés en réglage manuel) → **3. Captation & Visibilité**.
- **`SatellitePitchPicker.tsx`** : mode **Plein écran (`100dvh`)** mobile & PC, zoom jusqu’à `20`, pinch-to-zoom 2 doigts, glisser fluide même en mode *Placer*, poignées jaunes ajustables au doigt/souris et bouton *Valider*.
- **Gel respecté** : poussé **uniquement sur `main`** (`sunu-match.netlify.app`), zéro modification dans `worker/` ni sur `codex/alpha-terrain` (image GPU RunPod `08c8c14` intacte).

## 26/12/2026 (après-midi) — Contrôle avant le match SN Boys / DSC (Claude)

- **Vérifié** : image RunPod construite et active sur `08c8c14` (26/12, 11 h 00 UTC), aucune tâche en attente ; Netlify production sur `08c8c14` ; migrations 0040–0043 présentes ; `dispatch-runpod` v18 inchangée. Web : 220 tests passés.
- **Corrigé et poussé sur `main`** (`d463778`, 26/12, accord de Miad ; `Record.tsx`) :
  - l’image était noire sur tous les téléphones pendant l’enregistrement (la vidéo, elle, était bien enregistrée) : le lecteur de l’étape 4 ne recevait pas le flux ;
  - pendant le compte à rebours, l’écran passait trop tôt à l’étape 4 : « Prêt pour une nouvelle captation » s’affichait, la liaison était coupée et le second envoi de l’ordre de départ était perdu.
  - Contrôle : 3 navigateurs simulés, horloges décalées, départs à moins de 0,04 s, image visible partout.
- **Branches** : `main` est en avance sur `codex/alpha-terrain`, volontairement. Ne pas pousser `codex/alpha-terrain` avant la fin de l’analyse du match du 27/12 (17 h) : cela reconstruirait l’image GPU. L’alias `terrain-alpha` n’a pas été mis à jour : utiliser `sunu-match.netlify.app`.
- **À faire par Miad avant le match** : créer le match SN Boys (absent de la base le 26/12), poser les 4 coins du terrain DSC (dimensions estimées), essai de 2 minutes avec les vrais téléphones.
- **Reste** : CI `worker` rouge sur 2 règles de style (`PLR1730`, `studio/analysis.py` lignes 991 et 995). À corriger **après** le match : toucher `worker/` reconstruit l’image GPU.
- **Non prouvé** : match réel à 2 ou 3 téléphones, qualité des tirs/passes du lot 3A sur une vraie vidéo.

## 26/12/2026 (après-midi) — Lots 2C, 2D & 3A : Sélecteur comptes joueurs, Check-in & Countdown, Carte satellite 4 coins & Suivi ballon réaliste (Antigravity)

- **Lot 2C — Composition par comptes, Check-in, Compte à rebours & Édition avant captation (`0043_match_checkin_schedule_gps.sql` appliquée et verrouillée `43`)** :
  - Migration `0043` : `matches.checkin_at`, `venue_fields.corners_gps`, RPC `list_team_roster_for_match` et `update_match_details` (modifiable tant que le match est en `draft` avant enregistrement, avec notification automatique de tous les joueurs/staff).
  - `NewMatch.tsx` & `fieldDraft.ts` : remplacement du champ texte libre par un **sélecteur interactif de comptes membres** (`Tit. A / Remp. A / Tit. B / Remp. B` + ajout invité ponctuel) et sélection de l’heure de **check-in** (préréglages `-15 / -30 / -45 / -60 min`).
  - `MatchCountdownBar.tsx` & `Match.tsx` : bandeau **compte à rebours en direct** (check-in + coup d’envoi), lien **Itinéraire Google Maps**, et bouton **Modifier le match** avant le début de la captation (heure, check-in, format, terrain, équipes + note diffusée aux convoqués).
- **Lot 2D — Cartographie satellite HD 4 coins & Sélecteur visuel de terrains (`SatellitePitchPicker.tsx`, `satelliteGeo.ts`, `VenueMap.tsx`, `VenueSelect.tsx`, `netlify.toml`)** :
  - Carte satellite haute résolution zoomable (Esri World Imagery + recherche Nominatim + GPS, CSP mise à jour) permettant de cliquer les **4 coins d’un terrain sur place ou à distance** : calcul géodésique exact `longueur × largeur`, centre GPS et stockage dans `venue_fields.corners_gps`.
  - `VenueSelect.tsx` remplacé par des **cartes visuelles de complexes** (miniature satellite ou photo panoramique) + vignettes cliquables de sous-terrains (Complet / 1/2 / 1/4) avec dimensions exactes `L × W m` synchronisées automatiquement dans `NewMatch.tsx`.
- **Lot 3A — Suivi ballon sol/aérien & réalisme Tirs/Passes/xG (`worker/src/eav/events.py`, `worker/src/eav/studio/analysis.py`, `worker/tests/test_ball_realism_3a.py`)** :
  - Anti-téléportation par validation sur les 2 images suivantes + `despike_ball_ground` (retrait des pics isolés en V) + `detect_aerial_image_arcs` (détection parabolique en pixels des ballons levés — lobs, centres, dégagements — qui conserve le marqueur visuel en l’air tout en reconstruisant une trace au sol rectiligne sans fausse projection homographique).
  - `detect_shots` : plafond physique `42 m/s`, confirmation multi-images vers le but (rejet des pics 1 image), exclusion des passes tendues réceptionnées par un coéquipier loin du but, et cooldown porté à `3,0 s` (corrige l’explosion à 325 tirs / 17 xG).
  - `detect_passes` : temps de vol borné (`<= 6 s`), vitesse plafonnée (`<= 42 m/s`), contrôle minimal `>= 2` images chez le passeur ou le receveur (corrige l’explosion à 872 passes), rayon porteur resserré à `2,4 m`.
  - **À noter pour RunPod** : la prochaine analyse GPU utilisera ces correctifs Lot 3A dès reconstruction de l’image Docker RunPod depuis `codex/alpha-terrain` / `main`.

## 26/12/2026 (midi) — Lots UX-A & UX-B : Menus PC-First / Mobile-First, accès direct `/groupe/:id`, Wizard Captation 4 étapes & Wizard Création 3 étapes (Antigravity)

- **Navigation PC-First & Mobile-First (`AppShell.tsx`, `WorkspaceHome.tsx`, `App.tsx`)** :
  - Barre latérale PC : bouton permanent **`+ Nouveau match`**, rubriques de l’espace, nouvelle section **« Mes groupes & équipes »** listant chaque groupe/équipe réel (ex. **`SN Boys`** cliquable en 1 clic vers `/groupe/:id`), lien `+ Créer` (`/espaces?creer=1`) et **Terrains & complexes** (`/complexes/nouveau`).
  - Mobile : accès rapide `+ Match` dans l’en-tête + tiroir *Plus* enrichi avec la liste cliquable **« Mes groupes & équipes »**, Terrains et Guide 2–3 téléphones.
  - Cartes `TeamCodeCard` sur l’accueil rendues entièrement cliquables vers `/groupe/:id` (plus de renvoi aveugle vers `/espaces` / Mes matchs).
- **Wizard Captation Step-by-Step 4 étapes (`Record.tsx`)** :
  - **Étape 1** : 4 cartes tactiles (*2 Téléphones SUNU Sync*, *3 Téléphones 180°*, *1 Téléphone seul*, *Importer des fichiers*).
  - **Étape 2** *(2–3 tél.)* : schéma visuel vu de derrière le mât + choix *Gauche (Pilote) / Centre / Droite* qui active automatiquement l’aperçu caméra.
  - **Étape 3** : aperçu caméra plein cadre + sélecteur d’objectif + appairage temps réel `PhoneLink` + bouton unique *Démarrer ensemble* (aide au placement, niveau et secours hors réseau rangés dans des `<details>` propres).
  - **Étape 4** : tournage épuré (voyant `● ENREGISTREMENT`, chrono géant, But A/B, synchro, Pause/Terminer) → écran de fin & **envoi Wi-Fi automatique**.
- **Wizard Création d’espace 3 étapes (`Spaces.tsx`)** : Type (4 cartes) → Identité + logo optionnel → Écran prêt avec code, partage WhatsApp et accès direct `/groupe/:id`.
- **Déploiement** : poussé sur `main` & `codex/alpha-terrain`, déployé en production `https://sunu-match.netlify.app` **et** synchronisé sur l’alias `https://terrain-alpha--sunu-match.netlify.app` pour éliminer le décalage d’URL.

## 26/12/2026 (fin matinée) — Lot 2B : Invitations poste/numéro, demandes de changement, convocations & check-in visuel tenue/ballons (Antigravity)

- **Migration `0042_invitations_convocations_checkins.sql`** appliquée sur `vxhxqqcsumbnazxourqe` et verrouillée (`42` migrations) :
  - `inbox_invitations.assigned_position` + `assigned_shirt_number` appliqués automatiquement à `team_members` lors de `respond_invitation` ; `invite_to_scope` étendu (rétrocompatible) et ouvert au capitaine lorsqu’aucun manager n’est présent.
  - Table `team_member_change_requests` + RPC `request_member_profile_change` / `decide_member_profile_change` : tout membre peut demander un changement de poste/numéro, approuvé/refusé par le manager (ou capitaine sans manager) avec mise à jour automatique et notification.
  - `match_lineups.lineup_status` (`starter`, `sub`, `invited`, `confirmed`, `declined`) + RPC `convoke_match_player` (notification au joueur convoqué).
  - Table `match_checkins` (`kind: 'player_kit' | 'ball'`) + bucket privé `match-checkins` (URLs signées réservées aux membres du match, zéro reconnaissance faciale).
- **Front (`InviteForm.tsx`, `Spaces.tsx`, `MatchPrepCheckinPanel.tsx`, `Match.tsx`, `checkinService.ts`)** : invitation avec rôle + poste + numéro ; formulaire de demande de changement poste/numéro dans `Spaces` + approbation manager/capitaine ; panneau **Convocations & Check-in visuel** sur `Match.tsx` (lien d’invitation / WhatsApp, ajout titulaires/remplaçants, bascule `Tit./Remp.` et `A ↔ B`, prise de photo tenue par le joueur ou le caméraman + photo du/des ballons) ; masquage complet du dernier bloc `PitchRadar` quand `FEATURES.pitch2dHeatmap === false`.

## 26/12/2026 (suite) — Lot 2A : Groupes vs Équipes fixes, 10v10, Logos, Adversaires externes & Terrains (Antigravity)

- **Migration `0041_groups_teams_opponents_10v10.sql`** appliquée sur `vxhxqqcsumbnazxourqe` et verrouillée (`41` migrations) :
  - `match_format_t` enrichi avec **`10v10`** (`5v5` → `11v11` complets dans `formats.ts` / `db.types.ts` / `Spaces.tsx` / `NewMatch.tsx`).
  - Correctif `create_space` (ancien défaut invalide `'club'` pour `team_kind_t`) + support `'group'` → `'adhoc'` (Groupe à équipes variables par match) vs `'team'` → `'fixed'` (Équipe fixe).
  - Gouvernance **`can_manage_team`** (Manager/Coach, ou **Capitaine s’il n’y a aucun Manager actif**, ou créateur), **`update_team_member_roles`** (multi-rôles : `manager`, `captain`, `coach`, `staff`, `camera`), **`update_team_branding`** (nom, bascule Groupe ↔ Équipe fixe, logo, couleurs).
  - Table **`external_opponents`** (RLS par équipe, `match_teams.external_opponent_id`) + RPC **`opponent_history(p_team)`** (bilan MJ/V-N-D/buts contre adversaires externes nommés ou inscrits).
  - Terrains : `venues.maps_url` + `venues.panorama_photo_url`, `save_venue_map` (jusqu’à 8 zones), buckets publics `team-logos` (2 Mo) et `venue-photos` (5 Mo).
- **Front (`Spaces.tsx`, `NewMatch.tsx`, `VenueMap.tsx`, `roles.ts`, `groupTeamService.ts`)** : création directe Groupe / Équipe fixe, upload logos, gestion co-admin/manager & capitaine, carnet & historique adversaires externes, création rapide d’adversaire depuis `NewMatch`, pré-découpage terrain 1 clic (**Complet / 2 Demi-terrains / 4 Quarts**) + lien Google Maps + photo panoramique optionnelle, filtrage des espaces supprimés dans `loadMySpaces`.
- **Reste (Lot 2B)** : invitations e-mail avec rôle/poste/numéro + demande de changement par le joueur + convocation titulaires/remplaçants + check-in visuel tenue/ballons (sans reconnaissance faciale).

## 26/12/2026 — Lot 1 Terrain SN Boys / DSC & APK Caméra Tecno KL4 (Antigravity)

- **Sync & Base** : dépôt local synchronisé `cd81ef5` → `a4bc426`, migration `0040_birth_year_figee.sql` appliquée en production (`vxhxqqcsumbnazxourqe`) et verrouillée dans `migrations.lock.json` (`40` migrations).
- **Nettoyage & données réelles** : anciens tests purgés (`rls-access-*`, `SN Boys Club Test`, `SN Boys A/Loisir`, `Dbg mx3vpqm7`, `Coupe SN Boys 2026`, `Ligue Test SN Boys`, `DSC terrain ver 3`, job `#635`). Créés proprement : **Groupe SN Boys** (`adhoc`, code `750BA6`, `momojuve@gmail.com` en `manager`/`captain`/`camera`) et **Complexe DSC (Dakar Sacré-Cœur)** (`14.713307, -17.462186`, 3 champs / 7 zones : Terrain Vert Nord/Sud/Complet, Terrain Bleu Nord/Sud/Complet, Mini-foot Bleu).
- **Parcours captation multi-téléphones** : `NewMatch.tsx` sépare les presets `2 Téléphones` / `3 Téléphones` et ouvre par défaut la fiche match de préparation (`/match/:id`) au lieu de démarrer la capture. `Record.tsx` reprend le nombre de téléphones, impose le choix de place + appairage (bouton solo rangé en secours `<details>`), active `Screen Wake Lock` et relance l’envoi R2 automatiquement au retour du Wi-Fi (`uploadPolicy.ts`, défaut Wi-Fi seul dans l’APK). `Login.tsx` ajoute la saisie du code OTP e-mail à 6 chiffres pour connecter facilement les téléphones caméras sans Gmail.
- **Alpha sans 2D / Heatmap** : flag `FEATURES.pitch2dHeatmap` (`VITE_ENABLE_2D_HEATMAP === 'true'`, `false` par défaut) masque l’onglet Vue 2D dans `AnalysisSection.tsx` et la section Cartes de chaleur dans `MatchReport.tsx`, tout en conservant la ROI/calibration terrain contre les matchs voisins à DSC.
- **APK Android Caméra** : projet léger `android-camera/` (`sn.sunumatch.camera`, `minSdk 24`, `targetSdk 34`, `CameraKeepAliveService` + `WAKE_LOCK` + `WifiLock` + exemption batterie + auto-permissions caméra/micro/GPS), compilé et signé v2/v3 dans `SUNU-MATCH-Camera-alpha.apk` (prêt pour les 2 Tecno KL4 Spark Go 1).
- **Reste (Lot 2)** : réorganisation Groupes vs Équipes fixes + logos + adversaires externes + invitations mail avec rôle/poste/numéro + convocations + check-in visuel tenue/ballons (sans reconnaissance faciale).

## 23/12/2026 — Alpha 2 ou 3 téléphones, prête à tester sur le terrain (Claude)

- **#634** : déjà terminée et publiée (100 tranches, `meta.json`, `summary.json`) grâce au correctif v17. Rien relancé.
- **Supabase était en pause** (offre gratuite, une semaine sans activité) : restauré. À surveiller avant chaque test.
- **Décision** : ADR 011. Protocole : `docs/alpha/TEST-TERRAIN-3-TELEPHONES.md`. Calculs : `docs/etudes/placement_3_telephones.py`.
- **App** : `Record.tsx`, `PhoneLink` (remplace `DuoLink`), `LensPicker`, `ReadyCheck`, `phoneClock`, `cameraLens`, `captureSlots`. `/materiel` : 3 téléphones et recul imposé.
- **Serveur** : `dispatch-runpod` envoie `views` (tous les segments avec leur heure) ; tâche de préparation puis analyse. Déployer avec `recovery.ts` **et** `views.ts`.
- **Moteur** : `timeline.py`, `rig_geometry.py`, `stitch.py` (2 ou 3 vues), projection exacte à 180°. L'image RunPod doit être reconstruite avant la première préparation.
- **Vérifié** : 3 navigateurs simulés aux horloges faussées de +2,3 s et −4,1 s, départ à moins de 100 ms ; segments réels de Chrome relus par le moteur ; tests web 207 verts, moteur 207 verts (6 échecs déjà connus : QA-05 et paquets absents ici).
- **Pas encore prouvé** : vrai match à 3 téléphones, capture longue sur iPhone, analyse GPU d'une vue à 3 téléphones.

## 10/12/2026 — Récupération RunPod #634 sans nouveau calcul

- Le statut du job RunPod avait expiré (404). Le worker L4 avait fini le 09/12 à 22 h 40 UTC et R2 avait accepté `summary.json`, `tracks.parquet`, `detections.parquet` et `web-results.zip` sous `netlify/jobs/634/1/`. Un point de reprise avait aussi été sauvegardé. Aucun job n’était en cours. La tâche Supabase #634 affichait encore « En cours ».
- Deux défauts ont bloqué la publication. La fonction ne consultait pas R2 sur un 404. Le manifeste `meta.json` de 849 821 octets dépassait la limite de 400 Ko appliquée indistinctement aux tranches de suivi et au manifeste. Le plafond du manifeste passe à 2 Mo, les tranches restent bornées à 400 Ko, les noms et la taille décompressée sont contrôlés avant publication.
- Le correctif `dispatch-runpod` est déployé sur `vxhxqqcsumbnazxourqe`. Il utilise les résultats persistants de la tentative actuelle, réserve la publication pour éviter les écritures concurrentes et vérifie l’identifiant du webhook signé. Un 404 sans résultat complet conserve la tâche pendant son délai de réservation et signale ensuite si un point de reprise est disponible. Aucune relance automatique liée au seul 404. Le worker de la PR refuse une reprise obligatoire sans checkpoint compatible et sauvegarde la détection complète avant les statistiques.
- Contrôle du match restauré. Tâche `done`, capture `ready`, match `ready`, identifiant RunPod et compteur de tentatives inchangés. Les 100 tranches référencées existent dans le stockage privé. Trois ont été lues et l’accès anonyme a été refusé. Terrain recalé à 77,24 %, ballon détecté sur 34,69 % des images et position 2D du ballon disponible sur 41,57 % des images après reconstruction. Les positions reconstruites et événements restent des estimations.

## 09/12/2026 (11 h) — Audit QA, sécurité et stabilité (Claude Code, gardien)

- Rapport complet : `docs/qa/AUDIT-2026-12-09.md` — verdict **Prêt avec réserves** (alpha privée).
- **CI GitHub rouge depuis ≥ 20 commits** (web, worker, secrets) : lint, import du client Supabase sans `.env`, faux positif gitleaks et ruff corrigés sur `claude/compassionate-newton-ovs8xd` (`bcc5610`). Vitest 183 verts / 0 échec (304 collectés), test ajouté `tests/supabase-client.spec.ts`. **À fusionner dans `main`** (Miad).
- Reste rouge : `test_membership_precision_recall` (0,959 < 0,97), antérieur aux lots 7 (E-057).
- Sécurité : aucun secret dans tout l'historique ni dans le bundle ; code des 3 edge functions en production identique au dépôt ; RLS active partout ; gate GPU (droits + liste alpha à 2 entrées + 3/jour) vérifié dans le code.
- **Appliqué avec l'accord de Miad (09/12)** : migration `0039_profiles_public_age_inconnu.sql` (E-058 résolu : `profiles_public` refusée sans compte, âge inconnu = mineur, 1 profil exposé) ; 30 comptes `@seed.sunu-match.test` et leurs données supprimés (E-059 : 2 comptes réels et 2 matchs actifs intacts). **Ne plus lancer `npm test` avec la base de production dans `.env`** : utiliser une branche Supabase de test.
- Claude a désormais un accès en lecture au projet Supabase via le connecteur (E-054 levé pour la lecture).

## 09/12/2026 (9 h) — Refonte de la page d'accueil publique (Claude)

- **Nouvelle section « Pour qui »** (`landing/Platform.tsx`, ancre `#pour-qui`, lien dans l’en-tête) : onglets accessibles (flèches, Début/Fin) pour 9 rôles ; à gauche titre + 3 bénéfices + « Ouvrir mon espace », à droite un aperçu stylisé de l’espace (barre latérale, « À faire maintenant », 3 tuiles, libellé « Illustration »). Bandeau des liens de l’écosystème (codes d’équipe, invitations, accord parental, désignations, page publique, contacts tracés).
- **Fonctionnalités** : les 3 cartes « Bientôt » (déjà couvertes par la section Direct) remplacées par des fonctions livrées : mode 2 téléphones guidé, compétitions et page publique, effectif et comparaisons, recrutement encadré (visuels maison en SVG/HTML). Intro : tout est disponible dans l’alpha.
- **Comment ça marche** : la carte « SUNU Sync (V2) / 3 téléphones » est remplacée par la vidéo explicative + lien « Calculer mon placement » (/materiel).
- **Secret technique** : retrait de « assemblées en panoramique » et « synchro par le son » (FR et EN) → « réunies en une seule vue », « calage automatique ».
- **Comparatif** : lignes « Écosystème » et « Mineurs & recrutement ». **Roadmap** alpha à jour (espaces par rôle, invitations, 2 téléphones, compétitions, recrutement) ; « Compétitions et classements » retiré de la bêta. Bandeau des sources, méta-description et appel final mis à jour. FR et EN gardent la même structure.
- Vérifié : 375 / 1440 px, FR / EN, clair / sombre, pas de débordement horizontal.

## 09/12/2026 (8 h) — Club, arbitre, parent (Claude)

- **Dirigeant de club** `/club` : équipes du club (membres, matchs sur 30 j, dernier match, « Inactive »), totaux, invitation au club, abonnement du club lu dans `subscriptions` (offre, statut, renouvellement, prix HT depuis `landing/pricing.ts`) ; changement d’offre via le contact d’aide pendant l’alpha (aucun paiement en ligne).
- **Arbitre** `/arbitrage` : matchs arbitrés (désignation acceptée, déjà joués), cartons et fautes par match (table `events`), moyennes par match.
- **Parent / supporter** `/suivi` : dernier résultat de chaque équipe suivie, vu depuis l’équipe (victoire / nul / défaite), partage WhatsApp ; enfants rattachés (`profile_guardians`).
- Services : `src/services/spacesService.ts` (testés : `planOf`, `refereeAverages`, `outcome`). Rubriques ajoutées aux espaces Club, Arbitre, Parent.
- **Coque** : une page propre à un autre espace (ex. `/arbitrage` ouvert depuis l’espace Club) bascule sur l’espace qui la contient (`pickWorkspace(..., pathname)`).

## 09/12/2026 (matin) — Effectif du coach, page publique de compétition, convocations (Claude)

- **Coach** : `/effectif` (stats de saison par joueur, membres sans match et invités inclus, tri par colonne avec `aria-sort`, comparaison de deux joueurs en barres, export CSV « ; » pour Excel), `squadLines` / `sortSquad` / `squadCsv` testés. Rubrique « Effectif et comparaisons » dans l’espace Coach.
- **Organisateur** : **migration 0038 appliquée** — `public_competition(slug)` (anon) : classement, résultats et matchs à venir des compétitions publiques, aucun nom de joueur ni d’arbitre, seuls les matchs publics. Page `/c/<slug>` (sans compte) et bloc « Page publique » dans la compétition (rendre publique / privée, copier, WhatsApp).
- **Responsable / coach** : bloc « Prochain match » avec « Convoquer sur WhatsApp » (`convocationText`).
- Les vidéos de test terrain ne sont pas encore faites : le travail sur le mode 2 téléphones reste en attente.

## 09/12/2026 (2 h 30) — Console super admin dans la coque, « Mes stats » (Claude)

- **Super admin** : la console suit la même logique que les autres espaces. Menu latéral par section, une URL chacune : `/admin` (vue d’ensemble), `/admin/file-gpu`, `/admin/matchs`, `/admin/clients-alpha`, `/admin/utilisateurs`, `/admin/roles`, `/admin/audit` (`ADMIN_SECTIONS` dans `routes/Admin.tsx`). Vue d’ensemble : « À faire maintenant » (`adminNextAction` : échecs 24 h, analyses en attente du PC, file chargée), tuiles de santé, raccourcis, et « Mes autres espaces » (le super admin garde ses rôles métier, ouverts sans le mode admin). Bannière super admin masquée dans la console (le mode admin est dans l’en-tête).
- **Joueur** : page `/mes-stats` (totaux, ratios, distance par 90 min, vitesse max, fiabilité pondérée par les minutes, détail par match), `lib/playerStats.ts` testé ; rubrique « Mes stats » dans l’espace Joueur.

## 09/12/2026 (2 h) — Appairage, « À faire maintenant », recruteurs, accord parental (Claude)

- **Appairage des 2 téléphones** (`components/capture/DuoLink.tsx`) : canal Supabase Realtime `duo:<match>` (diffusion, rien stocké ; vérifié entre deux clients). Chaque téléphone annonce sa moitié, envoie une miniature 160 × 90 toutes les 3 s ; `lib/duoOverlap.ts` estime la zone commune (corrélation de gradients, tests synthétiques) et conseille ; le téléphone 1 démarre et arrête les deux enregistrements. Sans réseau : filmer quand même.
- **Tableaux de bord** : carte « À faire maintenant » (`pickNextAction` : invitation, désignation, demandes à valider, matchs sans arbitre, prochain match / à filmer) ; sélecteur d'espace avec le nom de l'équipe ou de la compétition (`scopeLabels`).
- **Migration 0037 appliquée** : rôle `camera` (filmeur) dans `team_members` ; accord parental (`guardian_ok`, `guardian_decide`, notification aux représentants, `decide_join_request` refuse un mineur sans accord) ; recruteurs : `recruiter_favorites`, `contact_requests` + `request_contact` (majeur, profil ouvert, 20/jour, journalisé), `respond_contact`, `my_contacts` (numéro visible par le recruteur seulement après acceptation). UI : onglet « Contacts » dans /demandes, favoris et « Demander un contact » dans /recruteurs, bloc « Accord de représentant légal ».
- **Médias** : GIF léger (345 Ko) `public/media/mode-2-telephones.gif` pour WhatsApp. Skill « sunu-match-design » proposé à Miad (carte d'enregistrement).
- **Attente** : vidéos des tests terrain pour régler synchro, recalage et estimation de zone commune.

## 09/12/2026 (nuit) — Invitations, désignations, lots 7A à 7C (Claude)

- **Écosystème** : formulaire « Inviter » (pseudo, e-mail ou numéro, avec rôle) dans la page équipe, la page club et la compétition (arbitres) ; « Désigner l’arbitre » sur la fiche match (vivier réservé aux organisateurs). **Migration 0036 appliquée** : un arbitre seulement proposé n’a les droits arbitre qu’après acceptation (`has_role` cas `match`).
- **7A** `src/lib/placement.ts` + `/materiel` : calcul hauteur / recul / orientation / précision selon terrain (mesures libres possibles), objectif et 1 ou 2 téléphones ; schéma vu du dessus ; matériel conseillé (sans prix ni achat) ; check-list du jour J. Testé contre `docs/etudes/placement_2_telephones.json`.
- **7B** écran « Filmer » en direct : choix Seul / Moitié gauche / Moitié droite (`device_label` duo:1/duo:2 sur la capture), aperçu caméra « Préparer le cadrage » avec repères (touche opposée, rond central), assistant (cible d’inclinaison calculée, niveau à bulle DeviceOrientation, autorisation iPhone), bouton « Signal de synchro » (3 bips 2 kHz + flashs).
- **7C** worker `eav/motion.py` : `MotionWatch` (ORB + RANSAC toutes les 2 s, recalage par homographie, événements moved/settled/lost dans `panorama.motion`) branché dans `render_panorama` ; `sync_offset` privilégie les bips puis la corrélation. pytest : 12 tests stitch + motion. RunPod se reconstruit au push.
- **Thème clair** : `<body>` était forcé en blanc, et des onglets inactifs / puces sur fond translucide restaient en blanc : corrigés (≈30 fichiers).
- **Vidéos de démo** : déjà en ligne, embarquées par chaque déploiement Netlify fait depuis ce dépôt (les mp4 sont dans le dossier de travail, hors Git). Le dépôt dans le bucket reste utile pour un déploiement depuis un autre poste ; non fait (récupérer la clé de service via le tableau de bord a été refusé par le garde-fou, à juste titre).
- **Déployé** (deploy 6b18b263). Tests : vitest 30 fichiers / 158.
- **7D** : vidéo explicative animée de 50 s (`public/media/mode-2-telephones.mp4`, source `docs/video/`, rendu Playwright + ffmpeg), intégrée en tête de `/materiel` ; aucune personne réelle, aucun détail de la technique d'assemblage. Protocole de test terrain : `docs/etudes/protocole-test-terrain-2-telephones.md` (3 sessions : futsal, 7/8, 11).
- **Suite (même nuit)** : la fiche match affiche, en mode 2 téléphones, la fiabilité du calage et les téléphones qui ont bougé (minute, recalage) depuis `summary.stitch` (`StitchDetails`). En mode 1 téléphone fixe, `runpod/engine.py` ne perd plus le cadre quand le téléphone pivote : au-delà de la petite translation (corrélation de phase), `MotionWatch.measure` retrouve l'homographie vers l'image de référence ; ROI et projection au sol l'utilisent (`to_reference`), compteur `inference.recovered_frames`. pytest worker : 170 OK, 6 échecs d'environnement connus (supervision, variante OpenCV, membership) inchangés.
- **Reste** : mener les tests terrain (Miad, protocole ci-dessus).

## 09/12/2026 — Thèmes, coque par espace, écosystème (lots 6A à 6H, Claude)

- **6A/6B** : thèmes clair / sombre / auto (tokens `--sm-*`, script avant affichage, `sunu.theme`), icônes Lucide partout ; couleurs en dur remplacées par les tokens (codemod `scripts/theme-tokens.mjs`).
- **Migration 0035 `ecosystem` appliquée en production** (accord explicite) : `teams.join_code` (6 caractères, rempli pour toutes les équipes), `notifications.link`, tables `join_requests`, `inbox_invitations`, `team_follows`, `match_staff.status` ; RPC `request_join`, `request_join_by_code`, `decide_join_request`, `cancel_join_request`, `invite_to_scope` (pseudo, e-mail ou numéro), `respond_invitation`, `my_inbox`, annuaires `directory_teams/competitions/referees` (arbitres : organisateurs seulement, majeurs), `designate_referee`, `respond_designation`, `my_designations`. Services : `src/services/ecosystemService.ts`, `dashboardService.ts`.
- **6C** : `components/shell/AppShell.tsx` pour tout compte connecté : barre latérale ≥ 1024 px, barre du bas (4 rubriques + « Plus » en feuille), sélecteur d'espace (rôles de `user_metadata.personas` + console si super admin), URL `/e/<espace>`, dernier espace mémorisé (`sunu.workspace`), pastille des demandes, lien « Aller au contenu ». Rubriques définies dans `src/lib/workspaces.ts`. `/` connecté → dernier espace ; liste des matchs déplacée sur `/matchs`. Visiteurs et hors ligne : ancienne coque.
- **6D–6H** : `/demandes` (À traiter, Invitations, Mes demandes, Rejoindre : code d'équipe, annuaire, suivre une équipe, inscrire son équipe à une compétition, proposer d'arbitrer). `/e/<espace>` : tableau de bord par rôle (action principale unique ; codes d'équipe copiables / partage WhatsApp ; désignations à accepter pour l'arbitre ; conseils de captation pour le filmeur ; compétitions pour l'organisateur ; équipes suivies pour le parent). Les notifications suivent leur `link`.
- **Vérifié** : tsc, vitest 28 fichiers / 148 (+`tests/workspaces.spec.ts` ; `rls.spec` attend la clé de service), captures 375 / 1280 px en clair et sombre (session simulée). **Déployé** en production (deploy 6b18ae75).
- **Reste** : écrans « inviter par pseudo » dans la page équipe (le RPC existe), désignation d'arbitres côté organisateur dans la fiche match, lots 7A–7D (calculateur de placement, appairage, détection de mouvement, vidéo explicative). Achat des kits : **non approuvé**. Vidéos de démo : toujours à déposer dans `landing-media` (connexion Supabase de Miad).

## 08/12/2026 (16 h) — Clients alpha gérés par le super admin, déploiement autonome (Claude)

- **Migration 0033 `alpha_access` appliquée** (accord explicite) : console > Utilisateurs > « Clients alpha » (ajout par e-mail, même avant inscription ; retrait ; audit). Super admins inscrits d'office (+ déclencheur sur `platform_roles`), comptes ayant déjà un match conservés. Liste vide = ouvert. `dispatch-runpod` v11 la consulte (`alpha_access_allowed`).
- **Migration 0034 `landing-media` appliquée** ; les mp4 de démo sont retirés de Git (règle S2, images de personnes réelles). Copies compressées prêtes dans `/home/claude/landing-media` (session) et `Downloads\sunu-2tel-work` ; à déposer dans le bucket (connexion au tableau de bord Supabase requise). En attendant : aperçu image.
- **RunPod** : l'endpoint `sunu-match-netlify-alpha` (cs5onxw5avevo0) se reconstruit seul à chaque push sur `codex/alpha-terrain` ; build du mode 2 téléphones actif.
- **Netlify** : Miad demande que l'IA déploie elle-même à chaque fois. Méthode : connecteur Netlify `deploy-site` (site 978f1b0b…) → commande `npx -y @netlify/mcp@latest --site-id … --proxy-path …` lancée depuis le dépôt ; build distant avec les variables du site ; publie en **production** `https://sunu-match.netlify.app` (l'alias terrain-alpha n'est plus mis à jour).

## 08/12/2026 (fin d'après-midi) — Mode 2 téléphones dans l'app + garde-fous en production (Claude)

- **En production (accord explicite de Miad)** : `dispatch-runpod` v10 déployée : liste blanche `SUNU_ALPHA_ALLOWLIST` (vide = ouvert), quota `SUNU_DAILY_GPU_ANALYSES` (3/24 h), mode 2 téléphones. Migration 0033 inutile (vidéos versionnées) : non appliquée.
- **Parcours** : Importer > « 2 téléphones · panoramique » > deux vidéos (marquées `duo:1` / `duo:2` dans `recordings.device_label`, sans migration) > lancer l'analyse depuis la fiche. `dispatch-runpod` envoie la vidéo sœur (`source_url_b`) + une URL d'écriture `matches/{match}/{rec}/panorama.mp4` ; le worker synchronise, assemble (25 i/s, 3840 px max) puis analyse en caméra fixe ; à la fin, le panoramique devient `raw_uri` (origine dans `master_uri`). Bandeau d'état sur la fiche.
- **Compatibilité** : tant que l'image RunPod n'est pas reconstruite, une capture duo est analysée seule (pas d'erreur).
- **Reste (Miad)** : reconstruire l'image RunPod depuis `codex/alpha-terrain` (connexion RunPod requise) ; déployer terrain-alpha.

## 08/12/2026 (soir, suite) — Vidéos de démo versionnées + mode 2 téléphones (Claude)

- **Vidéos de l'accueil** : les 6 mp4 étaient sur le PC de Miad ; ré-encodés (41 → 8,5 Mo) et versionnés par exception dans `.gitignore`. Tout déploiement les embarque. Migration 0033 et redéploiement de `dispatch-runpod` toujours en attente d'un accord explicite (refusés par le garde-fou).
- **Mode 2 téléphones** (ADR 010) : `worker/src/eav/stitch.py` + `tests/test_stitch.py` (4 tests). Prouvé sur le test réel de Miad (`OneDrive\Desktop\SUNU MATCH\2 telephone mode`) : synchro audio 0,734 s (confiance 0,50), ordre gauche/droite trouvé, 4K 60 i/s retourné + 1024×576 30 i/s assemblés sans bord noir ni scintillement, version suivie 16:9. Résultats dans `Downloads\sunu-2tel-work` (panorama.mp4, suivi.mp4, rig.json).
- **Usage** : `python -m eav.stitch gauche.mp4 droite.mp4 --out sortie/` (ordre indifférent).
- **Suite** : téléversement double dans « Nouveau match », tâche `stitch` dans le worker RunPod, remap ffmpeg/GPU pour 90 min en 4K, contrôle de dérive si un téléphone bouge.

## 08/12/2026 (soir) — Vidéos de démo, inscription guidée multi-rôles, préparation alpha (Claude)

- **Vidéos de l'accueil** : cause trouvée, les mp4 de démo sont ignorés par git, le bundle déployé n'en contient aucun. `landing/media.ts` lit désormais le bucket public Supabase `landing-media` (ou `VITE_LANDING_MEDIA_URL`) ; sans vidéo, la démo affiche « Aperçu image » au lieu d'un bouton mort. Migration `0033_landing_media_bucket.sql` **écrite, non appliquée** (le garde-fou a refusé l'écriture en production sans accord explicite de Miad). `scripts/retrouver-videos-accueil.ps1` retrouve les 6 mp4 sur le PC.
- **Inscription guidée** `/bienvenue` (4 étapes : nom et ville → rôles cumulables parmi 9 → champs selon les rôles, avec création d'équipe ou de compétition → offre conseillée HT et 3 actions). Première connexion redirigée ; « Plus tard » possible ; modifiable via Profil > Mes rôles. Rôles stockés dans `user_metadata.personas` (pas de migration) ; arbitre recopié dans `profiles.is_referee`. Mineur : profil privé rappelé.
- **Décision tarifaire** : les rôles restent **gratuits et cumulables**. Facturer par rôle punirait les profils multi-casquettes (joueur + coach + arbitre en navétanes) sans lien avec notre coût réel (GPU par match, stockage). L'offre suit l'espace (équipe, club, ligue) et le volume de matchs ; l'inscription recommande l'offre de l'espace le plus large choisi (`recommendPlan`).
- **Préparation alpha** : `dispatch-runpod` refuse désormais hors liste blanche `SUNU_ALPHA_ALLOWLIST` et au-delà de `SUNU_DAILY_GPU_ANALYSES` (3 / 24 h par défaut), super admin exempté (**code prêt, fonction Edge non redéployée**). Pages `/mentions-legales` et `/confidentialite` FR/EN (prestataires, mineurs, loi n° 2008-12, CDP ; à faire relire). Lien « Aide & retour alpha » via `VITE_SUPPORT_WHATSAPP` ou `VITE_SUPPORT_EMAIL`. `ErrorBoundary` (plus de page blanche), page introuvable utile, `Protected` → `/login?next=`, état vide de l'accueil enrichi.
- **Tests** : 27 fichiers / 139 (+`tests/onboarding.spec.ts`) ; `rls.spec` attend la clé de service (normal) ; pytest worker : 6 échecs d'environnement (supervision, modèle) sans rapport, worker non modifié. Vérifié au navigateur sans interface : assistant (390/1280 px), confidentialité, page introuvable.
- **Reste à faire par Miad** : accord pour appliquer 0033 ; déposer les 6 mp4 dans le bucket ; secrets `SUNU_ALPHA_ALLOWLIST` (+ quota) puis redéploiement de `dispatch-runpod` ; variable Netlify `VITE_SUPPORT_WHATSAPP` ; déploiement Netlify.

## 08/12/2026 (après-midi+) — Audit UX & CRO appliqué (Claude)

Les 13 points de l'audit (https://claude.ai/artifact/LQ7TtaoFjjJt8dxFPHd8k2) sont traités, en deux lots :

- **Conversion** : `MatchAccessGate` (lien de match sans accès → « Ce match est réservé aux membres » + « Se connecter pour voir ce match » vers `/login?next=` ; connecté sans accès → « Match introuvable » + code / retour) ; `Login` (redirection si déjà connecté, onglets lisibles texte blanc + soulignement, vert plein réservé au bouton, bénéfices, mention du retour au match) ; titres d'onglet par route (`hooks/usePageTitle.ts`, fiche = « Équipe A – Équipe B ») ; appel à l'action unique « Analyser mon premier match » (FR/EN), cartes de prix nommées par offre avec `?offre=` ; accueil sans promesses non livrées (multi-téléphones « bientôt », commentaire wolof/pulaar/arabe « prévu », plus de « zéro erreur publiée ») ; démo sans jargon (crédit CC BY 4.0 de SoccerTrack v2 conservé en note, exigé par la licence) ; coins noirs de la démo masqués (zoom 1,18 ancré à gauche) ; grille Fonctionnalités 9 cartes (fusions), un seul badge « Bientôt » ; carte Rôles avec photo ; « Installer l'app » déplacé sous les boutons avec son bénéfice ; pied de page sans emoji drapeau ; étapes « Comment ça marche » collantes.
- **Lisibilité app (hors fiche Analyse déjà conforme)** : 26 textes à 30–45 % → 60 %, 58 textes 10–11 px → 12 px, 52 cibles 32–40 px → 44 px, sur 20 fichiers.
- **Vérifié** au navigateur sans interface (390 et 1280 px) : lien de match, connexion, accueil. Tests : 26 fichiers / 134 (+`tests/ux-audit.spec.ts`).

## 08/12/2026 (après-midi) — Migration 0032 appliquée + audit UX & CRO (Claude)

- **0032_cup_next_rounds appliquée en production** sur feu vert de Miad (colonne `matches.advance_team_id` + `competition_cup_state` / `_set_qualifier` / `_next_round`, exécution réservée à `authenticated`, refusée à `anon`) ; verrouillée dans `migrations.lock.json`. La carte « Coupe · tour N » est donc active.
- **Version en ligne constatée : 104a9ee.**
- **Audit UX & CRO** : doc https://claude.ai/artifact/LQ7TtaoFjjJt8dxFPHd8k2 — 13 problèmes (1 critique : lien de match partagé = impasse pour un visiteur non connecté ; majeurs : onglet de connexion 3,86:1, titre « Tarifs » sur /login, promesses non livrées sur l'accueil, appels à l'action multiples, jargon de la démo, démo panoramique aux triangles noirs, 26 textes < AA / 63 textes 10-11 px / 52 cibles < 44 px hors fiche Analyse). Quick wins proposés, non implémentés.

## 08/12/2026 (midi) — Refonte UI/UX de la fiche Analyse du match (Claude, rôle Lead Product Designer)

Spécification : doc « Fiche Analyse du match — spécification UI/UX » (https://claude.ai/artifact/4AkVseo5phYd7FJPLXVh2M) — objectif, wireframes mobile/ordinateur, tokens, états, micro-copy, critères d'acceptation.

- **Nouveaux composants `src/components/analysis/`** : `reliability.ts` (fiabilité bonne / moyenne / faible en mots simples, couleur B éclaircie #60a5fa pour l'AA), `SegmentedTabs` (tablist accessible, flèches, 44 px), `Scoreboard` (noms et couleurs d'équipe, score, minute, pastille de fiabilité + détail et « Poser 4 repères »), `StatsPanel` (Ballon · Phases arrêtées · Discipline · Physique, barres comparées, bascule « Jusqu'à mm:ss / Match entier »), `ActionsList` (filtres Toutes · Tirs et buts · Phases arrêtées · Arbitre · Passes, passes masquées par défaut, décisions d'arbitre incluses, ligne courante surlignée), `MoreMenu` (feuille du bas / menu : cadres, personnes hors terrain, réglage fin de synchro, téléchargements, exports, rapport).
- **`AnalysisSection.tsx`** : score → lecteur (collé en haut sur téléphone) → onglets Statistiques / Vue 2D / Actions ; une seule barre de lecture (Lire, position, temps, son, plein écran, Plus) dans les deux modes ; bandeau technique, bouton Synchro et case « Hors match » retirés de la surface ; canvas 2D monté en permanence (masqué hors onglet) ; état vide 2D avec « Poser 4 repères ».
- **Vérifié** au navigateur sans interface (390 px et 1280 px) : aucune cible sous 44 px, aucun débordement horizontal ; corrigés : noms d'équipe tronqués au-dessus des stats, filtres d'actions qui débordaient.
- **Tests** : vitest 25 fichiers / 127 (+`tests/analysis-ui.spec.ts`, 8 tests). Build OK.
- **Reste** : déployer terrain-alpha ; recette sur le vrai match (lecteur collé, plein écran, exports) ; panneau « Revue des joueurs » non retouché.

## 08/12/2026 (fin de matinée) — Lot 5E : phases arrêtées côté moteur, repères en temps d'analyse, tours de coupe (Claude)

- **Worker `events.detect_restarts`** : corners, touches, sorties de but détectés sur la trajectoire du ballon au sol (ballon qui reste dehors ≥ 0,8 s, dernier joueur = porteur des 4 s précédentes sinon joueur A/B à ≤ 6 m, sinon rien ; franchissement dans le cadre laissé à `detect_goals`). Publiés dans `meta.events` (`source: auto`) et `team_stats` (`corners`, `throw_ins`, `goal_kicks`) ; `meta.meta.events_version = 2`. Effet à la prochaine image RunPod.
- **Lecteur** : avec `events_version ≥ 2`, `deriveEvents` ne recalcule plus les phases arrêtées (pas de double compte) ; `countableEvents(meta, refined)` alimente le tableau de la fiche et le rapport ; noms Corner / Touche / Sortie de but dans la frise.
- **Repères** (`LandmarkEditor`) : enregistrés en **temps d'analyse** (`t_ms − origine média`, `time_base: 'analysis'`) → le worker vise la bonne image même quand la vidéo commence à 1,0 s (caméra mobile) ; anciens repères relus tels quels.
- **Migration `0032_cup_next_rounds.sql` (NON APPLIQUÉE, en attente du feu vert de Miad)** : `matches.advance_team_id`, `competition_cup_state` (tour, matchs à finir, nuls, qualifiés, vainqueur ; exempt déduit ; forfait d'une équipe retirée/disqualifiée), `competition_cup_set_qualifier` (tirs au but), `competition_cup_next_round` (tirage au sort, exempt si impair). Vérifiée en production dans une transaction annulée : 5 équipes → R1 2 matchs + exempt, nul refusé puis départagé, R2 1 match + exempt, finale, vainqueur exact, tirage refusé après la finale.
- **Front** : carte « Coupe · tour N » (`CompetitionSpace`) — matchs à finir, boutons « X qualifié » sur les nuls, tirage du tour suivant avec date, vainqueur ; masquée tant que 0032 n'est pas appliquée.
- **Tests** : vitest 24 fichiers / 119 ; pytest 173 réussis, 6 échecs d'environnement (torch, supervision ×3, OpenCV, appartenance cv2 5.0).
- **Reste** : appliquer 0032 puis `node scripts/relais-check.mjs --update-lock` ; déployer terrain-alpha ; reconstruire l'image RunPod.

## 08/12/2026 (matin) — Lot 5D : synchro exacte, ballon nettoyé, caméra « réalisateur », gardiens au maillot différent, rapport complet (Claude)

Retour de Miad (version en ligne encore **1b21cf7**, Lot 5C pas déployé) : réglage manuel de −900 ms nécessaire, un gardien absent de la 2D, ballon mal suivi, Diffusion TV ni centrée ni fluide, statistiques manquantes.

- **Cause du décalage −900 ms (mesurée dans le navigateur)** : la vidéo du match commence à l'horodatage interne **1,0 s** (première image affichée à `mediaTime = 1,0`), alors que le worker compte depuis 0 (`iter_frames_with_pts` retire l'origine). Les chiffres finaux (passes, distances, vitesses) ne sont **pas** faussés : tout le worker est dans la même base de temps. Faussés : l'affichage (boîtes, 2D, cumul « en direct »), les sauts vers un événement et la sélection d'un joueur au clic. **`src/lib/mediaOrigin.ts`** mesure l'origine au chargement (`requestVideoFrameCallback` après positionnement à 0) et la retranche partout (`timeShiftMs = réglage fin − origine`) ; la barre de synchro devient un réglage fin ; anciens réglages ignorés (clé `sunu.syncOffset.v2.`).
- **`src/lib/ballTrack.ts` (nouveau)** : ballon nettoyé (vitesse plausible en hauteurs de joueur, faux positifs isolés et ballon de réserve immobile écartés, interpolation ≤ 2 s en pointillés) ; **caméra « réalisateur »** : chemin calculé à l'avance sur la frise (ballon poids 1, interpolé 0,7, sinon pic de densité des joueurs 0,25), lissage gaussien **centré** σ 0,5 s (pas de retard), vitesse bornée aller-retour, interpolation Catmull-Rom → ballon centré, panoramique fluide, identique en lecture et en export. Mesure sur le match réel : ballon à 10 % du demi-cadre du centre en médiane, jamais hors cadre ; vitesse max 293 px/s.
- **Gardiens** (`analysisRefine.ts` + worker `classify_actor_roles`) : une piste « autres » (ou A/B) dans l'axe, dans le dernier tiers et **dernier homme ≥ 70 %** (≥ 85 % pour un joueur de champ) devient gardien de l'équipe qui défend ce but — sur le match réel la piste **#79** (gardien B au maillot rangé « ARB ») est reconnue, l'arbitre assistant **#1** reste ADT ; « un seul gardien par équipe » devient **un seul à la fois** (morceaux successifs de sa piste conservés, chevauchement ≤ 4 s). Étiquette vidéo « GB » à la couleur de l'équipe.
- **Rapport imprimable** (`MatchReport.tsx`) : frise complète affinée → Tirs (worker + dérivés), tirs cadrés, xG, corners, touches, sorties de but, buts probables, **fautes et cartons (console arbitre)** ; liste d'événements fusionnée.
- **Tests** : vitest **24 fichiers / 118 tests** (+`tests/ball-camera.spec.ts`, 7 tests ; `rls.spec.ts` exige la clé service : non lancé ici) ; pytest `test_studio.py` 13/13 (+ gardien dernier homme). Build OK.
- **Reste** : déployer terrain-alpha ; reconstruire l'image RunPod (`codex/alpha-terrain`) ; repères de caméra mobile : le worker convertit `t_ms` des repères en image sans retirer l'origine média (sans effet en caméra fixe) ; porter `deriveEvents` en Python.

## 08/12/2026 (00 h) — Lot 5C : fiabilisation de l'analyse (vue 2D, arbitres, gardiens, phases arrêtées) (Claude)

Diagnostic sur le match `15c4a138` (#596, vidéo panoramique **1280×338**, 4 min, 5 Hz) : 21 boîtes/image en médiane mais 11 positions 2D au 10e centile (détections perdues dans les regroupements), arbitres absents de la 2D (la frise ne publiait les mètres que pour A/B), **7 « gardiens »** (tout défenseur resté 68 % de sa courte piste dans les 23 m devenait GB et prenait la couleur du camp défendu), ballon vu sur **29 %** des images seulement, et seuls passes / passes perdues produites comme événements.

- **`src/lib/analysisRefine.ts` (nouveau, côté lecteur, sans relancer le GPU)** :
  - correspondance image → terrain apprise sur les couples (pied, mètres) déjà calculés par le worker (régression affine locale ; validation croisée sur le match réel : erreur **médiane 1,7 m, p90 3,2 m**) → arbitres, joueurs sans position et ballon sans position placés sur la 2D ;
  - raccord des pistes coupées (même équipe, ≤ 8 s, distance couvrable à 7,5 m/s) : 134 → 82 pistes ; trous interpolés (point pâle « position estimée »), maintien 1,5 s sans doublon ;
  - un seul gardien par équipe (rétrograde les faux GB des analyses déjà publiées, y compris les étiquettes vidéo) ;
  - événements dérivés de la trajectoire du ballon au sol : **touches, corners, sorties de but, tirs (cadrés/non cadrés, xG distance-angle), buts probables à valider** ; A défend x = 0 (repère worker) ;
  - mesure sur le match réel : positions 2D par image **p10 16 / médiane 24** (avant 11 / 19), 2-3 arbitres affichés ; construction 97 ms.
- **`AnalysisSection.tsx`** : 2D fiabilisée (◆ arbitres, contour jaune gardien, points pâles estimés, filtre « Tous (équipes + arbitres) ») ; tableau : Tirs (worker + dérivés), Tirs cadrés, xG, Corners, Touches, Sorties de but, Buts probables, **Fautes et cartons (console arbitre, table `events`)** ; note « ballon vu sur X % » ; frise des événements avec les événements dérivés marqués « trajectoire du ballon ». Frise complète chargée d'office ≤ 40 min, sinon bouton (données mobiles). `useAnalysis` : `loadAll`, `loadedRows`, `loadedCount`.
- **Worker (effet à la prochaine image RunPod / Studio)** : `classify_actor_roles` — gardien = surface 18 m, axe, présence ≥ 20 %, **un seul par but**, une correction « autres » n'est jamais gardien ; juge de touche exige ≥ 15 % de présence ; la frise publie aussi les mètres des arbitres (`xy`).
- **Tests** : vitest **23 fichiers / 111 tests** (+`tests/analysis-refine.spec.ts`, 10 tests) ; pytest worker **171 réussis / 5 échecs d'environnement** (`supervision` absent ×3 ByteTrack, variante OpenCV, précision d'appartenance avec cv2 5.0 — échouait déjà avant ce lot, à revérifier sur le PC). Corrigés : 2 tests en retard sur le schéma `role` du Lot 4A et le seuil ballon 0,16. ⚠️ Le rapport du Lot 4A annonçait 176/176 sans pytest installé : ces 3 tests étaient rouges.
- **Limite honnête** : sur une vidéo 1280×338 les joueurs lointains font ~10 px — la détection perd des joueurs dans les regroupements et le ballon 70 % du temps ; les phases arrêtées non vues ne sont pas comptées. Les fautes ne sont pas détectables par l'image : console arbitre.
- **Reste** : déployer terrain-alpha ; **reconstruire l'image RunPod** depuis `codex/alpha-terrain` pour les correctifs worker ; filmer/importer en pleine résolution (≥ 1920 de large, idéalement 3840) ; porter `deriveEvents` côté worker (Python) pour que `meta.events` les contienne.

## 07/12/2026 (nuit+++++) — Lot 5B partie 2 : Compétitions Phase 3 (Claude)

- **`0031_competition_fixtures.sql` — APPLIQUÉE sur `vxhxqqcsumbnazxourqe`** : colonne `matches.competition_round` ; `can_manage_competition` (organizer/admin ou super admin) ; `competition_generate_fixtures(comp, aller_retour, 1er_coup_d_envoi, jours_entre)` — championnat par méthode du cercle (exempt si impair, alternance domicile/extérieur, retour inversé) pour ligue/tournoi/navétanes/série ; coupe = 1er tour tiré au sort ; refuse si un calendrier existe ; audit ; `competition_reset_fixtures` (suppression logique tant qu'aucun match n'a commencé ni de vidéo) ; `competition_insert_fixture` interne (aucun GRANT).
- **Preuve serveur** (bloc DO terminé par une exception = rien de persisté) : 5 équipes aller-retour → 20 matchs, 10 paires jouées 2 fois avec domicile inversé, 4 réceptions par équipe, aucun doublon ni auto-match, 10 journées ; 6 équipes → 30 matchs, 5 réceptions chacune.
- **Front** : `src/services/competitionService.ts`, `src/components/CompetitionSpace.tsx` (remplace `CompetitionDashboard` dans `/espaces`) : inscription d'une de ses équipes ou création + inscription, confirmation/retrait par l'organisateur, génération et effacement du calendrier, calendrier par journée avec noms d'équipes, classement trié (points, diff, BP).
- **Bug corrigé** : créer une équipe depuis `/espaces` échouait (`p_subkind 'club'` invalide pour `team_kind_t` = fixed/adhoc) → `'fixed'`.
- **Vérification** : `tsc`, `eslint`, `vite build`, vitest local **22 fichiers / 101 tests** (+`tests/competition-fixtures.spec.ts`).
- **Déclaré non vérifié** : tests RLS 0030/0031 à écrire et lancer depuis le PC (`npx vitest run tests/rls.spec.ts`) ; parcours Phase 3 non testé dans le navigateur avec un vrai compte organisateur.
- **Reste** : déployer terrain-alpha ; tests RLS 0030/0031 ; phases suivantes de coupe (tours 2+), saisie du score par l'arbitre qui alimente le classement (déjà via `propose_score`/`referee_validate_match`).

## 07/12/2026 (nuit++++) — Correctif « recalé 0 % » (cache Storage) + Lot 5B partie vitrine (Claude)

- **#628 relancé sur RunPod** via le nouveau front : rejoué comme #596 tentative 1 (#628 et l'ingestion #595 annulées comme doublons), terminé 23:18 UTC.
- **Cause du « recalé 0 % / aucune vue 2D »** : l'analyse RunPod était bonne (`summary.json` : `calibrated_frame_rate = 1.0`, erreur 1,9 px, 13 repères, `fixed_wide` ; `meta.json` : `calibration_method = landmarks`, 134 pistes). Le navigateur ressortait l'ANCIENNE analyse (12:59, sans repères) car Supabase Storage sert ces fichiers avec `Cache-Control: max-age=3600` et ils sont réécrits au même chemin.
- **Correctif** : `src/lib/freshStorage.ts` (`downloadFresh`, `cache: 'no-store'`, même jeton) utilisé par `useAnalysis` (meta + frises), `fetchDetectSummary`, `AnalysisSection` (recherche de piste). Test `tests/fresh-storage.spec.ts`.
- **Vitrine (Lot 5B, partie 1)** : `fr.ts` / `en.ts` / `Features.tsx` / `RealMatch.tsx` — plus aucune mention « Veo » (test ajouté), fonctions livrées marquées Alpha (vue 2D + heatmaps, Diffusion TV 16:9 et téléchargements, GB/ARB/ADT, profils/clubs/recruteurs, analyse GPU en ligne, captation PWA), roadmap Alpha réécrite, éléments livrés retirés de Bêta/V1.
- **Vérification** : `tsc`, `eslint`, vitest local **21 fichiers / 99 tests**.
- **Reste** : redéployer terrain-alpha depuis le PC (`git pull` puis `npx -y netlify-cli@latest deploy --alias terrain-alpha --site 978f1b0b-bc1f-4712-ab14-c4ea756904e8`) ; Lot 5B partie 2 (Compétitions Phase 3 : inscriptions d'équipes, génération des matchs, tests RLS).

## 07/12/2026 (nuit+++) — Lot 5A : RunPod par défaut, déblocage #628, console Super Admin runtime (Claude)

Reprise après fin de quota Antigravity, depuis `codex/alpha-terrain @ fd06a5a`.

- **Diagnostic #628** : détection `queued` sans prestataire → seul le worker PC pouvait la prendre ; `dispatch-runpod` exigeait `is_super_admin` + `admin_mode_active`, et le mode admin était retiré du build Netlify (`VITE_ENABLE_LOCAL_ADMIN=false`). Ingestion locale #595 inutile en file (vidéo déjà sur R2).
- **`0030_cloud_dispatch_admin_console.sql` — APPLIQUÉE sur `vxhxqqcsumbnazxourqe`** (par Claude, connecteur Supabase) :
  - `can_launch_cloud_analysis(match)` = `can_write_match` OU super admin ; `queue_cloud_analysis(recording)` idempotente (convertit une détection en attente du PC, annule l'ingestion locale inutile pour R2, rouvre une vidéo R2 `failed`) ; `queue_runpod_analysis` devient un alias.
  - Super admin : `admin_route_to_local`, `admin_platform_metrics`, `admin_list_jobs`, `admin_job_cancel`, `admin_list_users` (email lu côté serveur), `admin_credits_grant` (motif obligatoire, audit).
  - ⚠️ La base contenait déjà `admin_cancel_job(bigint,text)`, `admin_grant_credits(uuid,numeric,text)`, `admin_platform_overview()` créées hors migration (session interrompue, jamais commitées ni appelées). Conservées ; le Lot 5A utilise des noms distincts. À supprimer plus tard par une migration dédiée, avec accord.
- **`dispatch-runpod` v8 DÉPLOYÉE** : autorisation par match (`can_launch_cloud_analysis` pour dispatch, `can_read_match` pour poll, ou super admin), plus de mode admin ; dispatch limité aux tâches `detect`. Sans jeton → 401 (vérifié).
- **Front** (`be28ea4`, `4dda0f5`) : `src/lib/cloudDispatch.ts` (`startDetection`, `requestCloudAnalysis`, préférence moteur `sunu.analysisEngine`, PC local honoré seulement si `is_super_admin` côté serveur) ; `PitchCalibration`, `LandmarkEditor`, `matchService` (`saveNoneCalibration`, `retryRecordingAnalysis`) passent par `startDetection` ; `Match.tsx` : panneau moteur pour tout responsable, relance auto des détections en attente, poll RunPod pour tous ; `useSuperAdmin` runtime (+ `ready`) ; `App.tsx` : `/admin` et bandeau chargés à la demande pour le super admin (`AdminGate`) ; `Admin.tsx` + `components/admin/AdminPlatformPanels.tsx` : métriques, onglets « File GPU & Relances » et « Utilisateurs & Crédits ».
- **Vérification** : `tsc --noEmit`, `eslint`, `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false` ; console dans `Admin-*.js`, absente de `index-*.js`), `vitest` local **20 fichiers / 96 tests** (+5 `tests/cloud-dispatch.spec.ts`), `relais-check --sans-base` sans 🔴.
- **Déclaré non vérifié** : `tests/rls.spec.ts` non lancé (clés absentes du poste cloud) ; aucun test RLS dédié à 0030 encore ; front **non déployé** sur terrain-alpha (déploiement CLI depuis le PC requis) ; #628 non relancé (nécessite le nouveau front ou une action super admin authentifiée). Le précache PWA inclut le chunk Admin (code public, droits vérifiés serveur).
- **Reste** : déployer le front sur terrain-alpha, ouvrir le match #628 (relance auto RunPod), `node scripts/relais-check.mjs --update-lock` pour verrouiller 0030, puis Lot 5B (page d'accueil + Compétitions Phase 3).

## 07/12/2026 (nuit++) — Correctif repères alignés (0029) & Lot 4A (Rôles GB/ARB/ADT, Tracking persistant, Ballon & Synchro ±2,5 s) (Antigravity)

- **Correctif automatique « trois repères alignés » (`0029_landmarks_general_quad.sql`)** :
  - `supabase/migrations/0029_landmarks_general_quad.sql` + `src/lib/landmarks.ts` (`hasValidNonCollinearQuad`) : autorise 5+ repères dès qu'il existe au moins un quadruplet de 4 repères non alignés sur le terrain et l'image (débloque les calibrations panoramiques incluant médiane/rond central tout en conservant le refus D-31 pour 4 points dégénérés).
- **Lot 4A — Exactitude Tracking, Rôles acteurs, Ballon & Synchro PTS** :
  - `worker/src/eav/track.py` & `worker/src/eav/detect_worker.py` : mémoire ByteTrack portée à `4.0 s` + raccordement post-suivi (`stitch_tracks`) par continuité cinématique et similarité couleur Lab + renumérotation `1..N`, et `track_ball` élargi (`240 px`, `36` frames).
  - `worker/src/eav/studio/analysis.py` : `classify_actor_roles` sépare `goalkeeper` (`GB`, rattaché à l'équipe défendue), `assistant_referee` (`ADT` le long de la touche, sorti des équipes A/B) et `referee` (`ARB` central), améliore le filtrage vitesse métrique ballon (`<= 42 m/s`) + lissage 8 frames, et normalise `pts_ms` sur `t = 0 ms`.
  - `worker/src/eav/detect.py` : `SourceDetector` s'aligne sur `pts_ms` (`CAP_PROP_POS_MSEC`) pour éviter la dérive VFR/frame-index, et renforce la détection ballon multi-bandes panoramiques (`conf >= 0.16`).
  - `src/lib/analysis.ts`, `src/lib/videoExport.ts`, `src/components/AnalysisSection.tsx`, `src/components/PlayerReviewPanel.tsx` : étiquettes `#ID GB` / `#ID ARB` / `#ID ADT`, barre de synchronisation interactive glissable `[-2500 ms, +2500 ms]` (pas `50 ms` + boutons `±100 / ±500 ms` + `Reset`).
- **Vérification** : `python -m py_compile`, `eslint`, `tsc --noEmit`, `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite), `vitest` local (`19` fichiers / `91` tests dont `landmarks.spec.ts` et `video-export.spec.ts`), `tests/rls.spec.ts` (`52/52` dont `0029` quad non aligné).

## 07/12/2026 (nuit+) — Calibration panoramique en 1 étape & Sous-lot 3B (Clubs, Stades Domicile & Recruteurs B2B) (Antigravity)

- **Calibration panoramique 180° / fixe en 1 étape** (`c8629b3`) :
  - `src/lib/landmarks.ts`, `src/components/PitchCalibration.tsx`, `src/components/LandmarkEditor.tsx`, `src/routes/Match.tsx` : suppression de la saisie redondante (`Début / Milieu / Fin` masqués automatiquement sur caméra panoramique / fixe ; ouverture directe en mode 180° et sauvegarde **tout-en-un** dérivant `pitch_calibrations` depuis les 4 repères 2D via `deriveNormalizedPitchPolygon`).
  - `worker/src/eav/calibration.py` : ancrage statique verrouillé dès la frame `0` lorsqu’une caméra panoramique / fixe reçoit 1 jeu de repères manuels (`_static_locked`), sans dérive du flux optique.
- **Sous-lot 3B — Clubs, Stades Domicile/Extérieur & Annuaire Recruteurs B2B opt-in** :
  - `supabase/migrations/0028_clubs_venues_scout.sql` : appliquée sur Supabase `vxhxqqcsumbnazxourqe` (colonnes `home_venue_id`, `home_pitch_id`, `primary_color`, `secondary_color` sur `organizations` ; RPC `update_org_club_settings`, `scout_players` excluant strictement tout mineur et tout profil sans `recruiter_opt_in = true`, et `my_club_match_presets`).
  - `src/services/clubScoutService.ts`, `src/routes/Recruiters.tsx`, `src/routes/Spaces.tsx`, `src/routes/NewMatch.tsx`, `src/lib/fieldDraft.ts`, `src/App.tsx` : gestion club & stade domicile dans `/espaces`, pré-remplissage Club / Domicile / Extérieur / Compétition / Stade dans `/match/nouveau`, et route protégée `/recruteurs`.
- **Correctif RPC navigateur (`fix/rpc-this`)** : liaison explicite `.call(supabase, ...)` dans `src/services/clubScoutService.ts` et `src/services/profileService.ts` (corrige `Cannot read properties of undefined (reading 'rest')` sur `/recruteurs`, `/match/nouveau` et `RefereePanel`).
- **Vérification** : `eslint`, `tsc --noEmit`, `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite admin dans `dist/assets/*.js`), `vitest` local (`19` fichiers / `91` tests dont `tests/club-scout.spec.ts`), `tests/rls.spec.ts` (`52/52` dont `0028 · Clubs, Stades & Recruteurs`).

## 07/12/2026 (nuit) — Panoramique / Sans-Veo & Sous-lot 3A (Profil Joueur + Rôle & Console Arbitre) (Antigravity)

- **Calibration panoramique / 180° et nettoyage concurrent (« Veo » retiré)** :
  - `src/lib/landmarks.ts` : ajout de `CameraLensMode` (`auto` | `panoramic` | `standard`), `CalibrationModel`, `fitCalibrationModel`, `projectCalibration` et `subdivideSegment` (portage TS du modèle cylindrique panoramique de `worker/src/eav/calibration.py` pour projeter des lignes courbes sur vidéos 180° / grand angle dès 4+ repères).
  - `src/components/LandmarkEditor.tsx` : sélecteur explicite de géométrie (`Auto`, `Panoramique / 180°`, `Normale / Trépied`), subdivision des segments blancs/bleus projetés en courbes fidèles, et dédoublonnage `pitch_corner_*` quand le polygone équivaut au rectangle complet.
  - `src/landing/Hero.tsx`, `src/landing/HowItWorks.tsx`, `src/routes/Home.tsx`, `src/routes/NewMatch.tsx`, `src/routes/Record.tsx` : suppression de toute mention visible du concurrent « Veo » au profit de libellés multi-caméras (`SUNU Sync`, `Caméra tactique 180° / grand angle`, etc.).
- **Sous-lot 3A — Profil Joueur (`/profil`) + Rôle & Console Arbitre** :
  - `supabase/migrations/0027_profiles_and_referee.sql` : appliquée sur Supabase `vxhxqqcsumbnazxourqe` (ajout colonnes `bio`, `preferred_shirt_number`, `recruiter_opt_in`, `is_referee`, `referee_level`, `city` sur `profiles` ; `can_read_match` étendu à `match_staff` ; `my_role_level('match', ...)` permettant d'émettre `create_invitation('match', matchId, 'referee')` ; RPC `record_referee_event` et `referee_validate_match` restreintes `authenticated`).
  - `src/services/profileService.ts`, `src/routes/Profile.tsx`, `src/components/RefereePanel.tsx`, `src/App.tsx`, `src/routes/Spaces.tsx`, `src/routes/Match.tsx` : route protégée `/profil` (fiche joueur, protection stricte des mineurs sur `recruiter_opt_in`, profil arbitre + niveau), console arbitrage match par match (`+ Inviter un arbitre` WhatsApp, saisie temps réel carton jaune/rouge/but/faute/penalty/mi-temps, validation officielle du score), et raccourcis depuis `/espaces` + barre de navigation.
- **Vérification** : `eslint`, `tsc --noEmit`, `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite admin dans `dist/assets/*.js`), `vitest` local (`18` fichiers / `90` tests), `tests/rls.spec.ts` (`51/51` dont `0027 · Profils & Arbitre`).

## 07/12/2026 (soir) — Sous-lot 2D : Diffusion TV stabilisée, Repères zoom/déplacement/terrain horizontal, Vue 2D RunPod & Exactitude Actions (Antigravity)
- **Diffusion TV 16:9 stabilisée (`src/lib/videoExport.ts`, `AnalysisSection.tsx`)** : ciblage prédictif `selectLookaheadTarget` (±1 s avec rejet d'outlier ballon), zone morte centrale anti-tremblement, lissage temporel indépendant des FPS et vitesse panoramique bornée.
- **Repères zoom/pan & terrain horizontal (`LandmarkEditor.tsx`)** : glisser-déplacer automatique dès `zoom > 1` même en mode *Placer*, flèches directionnelles quand zoomé, bouton `Agrandir / Plein écran`, **schéma horizontal interactif (But G ↔ But D)** avec libellés horizontaux clairs (`Coin Haut-Gauche`, `Médiane Haut`, etc.) + bascule `↺ Haut/Bas`, auto-enchaînement des points et aperçu immédiat dès 4 repères.
- **Vue 2D RunPod & exactitude passes/tirs (`dispatch_c12.py`, `detect_worker.py`, `events.py`, `studio/analysis.py`)** : génération automatique de `venue_map` depuis `pitch_profiles` et transmission des `landmarks` vers RunPod ; filtre anti-faux-porteur sur ballon rapide (`carrier_series(..., dt)`), lissage 1-frame dribble et seuils tirs adaptés au format du terrain.
- **Tests** : **176/176** `pytest` (+1 test `test_events.py`), **17 fichiers / 87 tests** `test:local` (+1 assertion `video-export.spec.ts`), `lint`, `typecheck`, `build` (`VITE_ENABLE_LOCAL_ADMIN=false`) et scan zéro fuite admin verts.

## 07/12/2026 (fin d’après-midi) — Sous-lot 2C : Synchro exacte boîtes/vidéo, Ballon/Arbitres, Cinéma/Plein écran, Mode Diffusion TV 16:9 & Téléchargements (Antigravity)
- **Synchro boîtes / vidéo (`detect.py`, `detect_worker.py`, `studio/analysis.py`, `engine.py`, `AnalysisSection.tsx`)** : lecture réelle des horodatages décodés (`iter_frames_with_pts` via `CAP_PROP_POS_MSEC` normalisés à frame 0) côté worker + `requestVideoFrameCallback` (`metadata.mediaTime`) et réglage fin `±800 ms` mémorisé par match (`localStorage`) côté PWA pour éliminer le décalage en avance sur le joueur.
- **Ballon & Arbitres (`detect.py`, `track.py`, `studio/analysis.py`, `dispatch_c12.py`, `engine.py`, `PlayerReviewPanel.tsx`)** : prédiction de vitesse sur `track_ball`, tuiles ballon actives hors plan fixe sur RunPod, seuil ballon adaptatif (`max(64 px, 8 % H)`), meilleure extraction d'outlier maillot arbitre/gardien et étiquette dédiée `Arbitre / Gardien`.
- **Cinéma, Diffusion TV 16:9 & Téléchargements (`src/lib/videoExport.ts`, `AnalysisSection.tsx`)** : plein écran universel avec repli **Mode Cinéma** (mobile/iOS), onglet **Diffusion TV 16:9 (Follow-Cam IA)** en direct avec bandeau score, et menu **Télécharger** (MP4 source, exports clients WebM/MP4 Diffusion TV & Suivi IA, JSON statistiques).
- **Tests** : `tests/video-export.spec.ts` (+3 tests), `pytest` (**175 tests**), `test:local` (**17 fichiers / 87 tests**), `lint`, `typecheck`, `build` (`VITE_ENABLE_LOCAL_ADMIN=false`) et scan zéro fuite admin tous verts.

## 07/12/2026 (après-midi) — Sous-lot 2B : Revue visuelle des équipes & Tagging viral coéquipiers (Antigravity)
- **Migration SQL appliquée (`0026_player_tags_claim.sql` sur `vxhxqqcsumbnazxourqe`)** : politiques `identities_insert_assisted` / `identities_delete_assisted` sur `player_identities`, RPC `tag_player_track(p_match_id, p_track_id, p_side, p_guest_name, p_shirt_number)` (sans reconnaissance faciale : dossard + prénom dans `match_lineups` + `player_identities`), et RPC `claim_match_lineup(p_code, p_lineup_id)` réservée aux utilisateurs authentifiés pour réclamer atomiquement une place non attribuée via `join_code` + UUID (zéro vol de place déjà prise).
- **Revue visuelle par piste** : `src/services/playerTagService.ts` + `src/components/PlayerReviewPanel.tsx` remplacent la table brute dans `src/components/AnalysisSection.tsx` par des filtres par équipe (`Toutes`, `Équipe A`, `Équipe B`, `Autres`), le bouton `Voir ▶` (qui recale la vidéo sur la piste et la met en surbrillance dorée), la correction d'équipe 1-clic (`set_team_overrides`) et l'invitation WhatsApp directe par joueur.
- **Réclamation coéquipier** : `src/routes/Join.tsx` gère `?code=...&lineup=...` après connexion et appelle `claim_match_lineup`.
- **Tests** : `tests/player-tag.spec.ts` (+4 tests), `tests/rls.spec.ts` (+1 test `0026`), `npm run lint`, `npm run typecheck`, `npm run build` (`VITE_ENABLE_LOCAL_ADMIN=false`), `npm run test:local` (**16 fichiers / 84 tests**), `vitest run tests/rls.spec.ts` (**50/50**) et scan zéro fuite admin tous verts.

## 07/12/2026 (nuit · suite) — Sous-lot 2A : Parcours guidé MatchStepper 5 étapes, service Match, score rapide & Carte WhatsApp (Antigravity)
- **Découpage services/hooks** : `src/services/matchService.ts` + `src/hooks/useMatchData.ts` extraient les requêtes Supabase et le polling 5 s hors de `src/routes/Match.tsx` avec gestion explicite des erreurs.
- **Parcours guidé 5 étapes** : `src/lib/matchProgress.ts` + `src/components/MatchStepper.tsx` affichent la progression (`1. Vidéo -> 2. Repères -> 3. Analyse IA -> 4. Revue -> 5. Partage`) avec diagnostic automatique (`terrain < 60 %`) et bouton direct `Poser 4 repères` / `Valider maintenant`.
- **Boucle virale WhatsApp sans métrique inventée** : `src/components/ShareMatchCard.tsx` génère localement en Canvas 1080×1350 une carte PNG partageable (Web Share / téléchargement + lien WhatsApp), affichant `non mesurable` ou `Indicatif` si non mesuré. `AnalysisSection.tsx` ajoute aussi le CTA direct vers la pose des 4 repères.
- **Tests** : `tests/match-stepper.spec.ts` (+4 tests). `npm run lint`, `npm run typecheck`, `npm run build` (`VITE_ENABLE_LOCAL_ADMIN=false`), `npm run test:local` (**15 fichiers / 80 tests**) et scan zéro fuite admin dans `dist/assets/*.js` tous verts.

## 07/12/2026 (nuit) — Audit SaaS & Lot 1 complet (1A Sécurité Supabase/Edge + 1B Isolation Netlify/Admin + 1C Multipart 4G & Purge Médias) (Antigravity)

Suite sur `codex/alpha-terrain` (`0025_alpha_security_hardening.sql` appliquée, `presign-r2-upload` v19, `dispatch-runpod` v6, `signed-clip-url` v1 actives sur `vxhxqqcsumbnazxourqe`, `RUNPOD_WEBHOOK_SECRET` configuré).

- **Sous-lot 1A · Durcissement Backend Supabase & Edge Functions :**
  - Migration `0025_alpha_security_hardening.sql` : révocation `anon` sur les RPC métier (`credits_balance` avec contrôle d’appartenance, `disable_admin_mode` avec `auth.uid()`, `enqueue_job`, `propose_score`, `validate_score`, `soft_delete_*`, `accept_invitation`, fonctions internes/déclencheurs), fermeture de l’auto-déclaration `profile_guardians` via `guardian_invitations` signées (`create_guardian_invitation` / `accept_guardian_invitation`), masquage des mineurs dans `profiles_public`, restriction `GRANT UPDATE` par colonne sur `matches`, bucket `clips` privé + politique `"clips lecture autorisee"` (ADR-005), cohérence `blur_requests`, politiques `admin_all`/`support_select` sur tables `0018..0024` et verrou atomique `claim_runpod_dispatch`.
  - `presign-r2-upload` (v19) : préfixe d’écriture strict `{matchId}/{recordingId}/`, limite `5 Go` et support **S3 Multipart R2** (`multipart-init`, `multipart-part`, `multipart-complete`, `multipart-abort`).
  - `dispatch-runpod` (v6) : secret dédié `RUNPOD_WEBHOOK_SECRET`, verrou `claim_runpod_dispatch` anti-double facturation et défaut économique ADR-007 (`5 fps`, `tile_every: 3`, `batch_size: 4`, `tiles_require_roi: true`).
  - `signed-clip-url` (v1) : signature courte des clips du bucket privé après évaluation RLS `clips_select`.
- **Sous-lot 1B · Isolation PWA Netlify / Admin Local & CSP :**
  - `src/lib/features.ts`, `src/hooks/useSuperAdmin.ts`, `netlify.toml` (`VITE_ENABLE_LOCAL_ADMIN=false` + `Content-Security-Policy` stricte), `App.tsx`, `Match.tsx`, `Login.tsx` (`sanitizeNextPath` anti-redirection ouverte), `PublicLanding.tsx` (`/demo`), `NotificationBell.tsx`, `NewMatch.tsx` : aucune console Admin ni référence interne RunPod/`sunu-studio://` dans le build public Netlify (`index-*.js` ramené de `521,60 Ko` à `450,26 Ko`).
- **Sous-lot 1C · Upload 4G R2 Multipart & Optimisation bundle :**
  - `src/lib/upload.ts` : S3 Multipart 8 Mo (≥ 16 Mo) avec persistance des parts ETag dans IndexedDB + backoff exponentiel (`5 s → 5 min`) sur coupure 4G.
  - `src/landing/media.ts`, `Features.tsx`, `HowItWorks.tsx`, `LiveSection.tsx`, `AfricaSection.tsx`, `vite.config.ts` : purge d’environ `11 Mo` de MP4/JPG inutilisés de `dist/assets/` et `loading="lazy"` sur images hors écran.
  - `worker/runpod/handler.py` : `allowed_source_url` accepte R2 privé ou URL signée Supabase Storage en entrée tout en gardant `signed_r2_url` strict en sortie.
- **Suites vertes après toutes les modifications :**
  - RLS + Edge Functions réelles : **81/81** (`tests/rls.spec.ts` `49` + `tests/rls-roles.spec.ts` `32`).
  - Web local : `npm run lint`, `npm run typecheck`, `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite dans `dist/`), **76/76** (`14` fichiers Vitest dont `features.spec.ts` et `upload-multipart.spec.ts`).
  - Worker Python : **174/174** (`pytest worker -q -m "not gpu"`, `1` test `gpu` désélectionné).

## 07/12/2026 (soir) — Parité RunPod (`10 fps`, repères, panoramique, ballon), interpolation 60 FPS & plein écran avec calque (Antigravity)

Suite sur `codex/alpha-terrain` (`dispatch-runpod` v5 déployée et active sur `vxhxqqcsumbnazxourqe`).

- **Parité calibration & détection RunPod ↔ Studio PC (`dispatch-runpod`, `worker/runpod/engine.py`, `test_runpod_roi.py`, `studioLauncher.ts`, `Match.tsx`, `Admin.tsx`).**
  - `dispatch-runpod` (v5) transmet désormais les `landmarks` (`recording_calibrations`) et `venue_map` (`venue_pitches`/`venue_fields` ou repli `pitch_profiles`), force les réglages qualité (`sampleFps` `10` par défaut avec choix `10 fps Précision RTX` / `5 fps Éco`, `batch_size: 8`, `tiles: true`, `tiles_require_roi: false`, `tile_every: 2`), et permet de relancer un enregistrement `done`/`failed` (`attempts += 1`).
  - `BatchedDetector` (`worker/runpod/engine.py`) découpe désormais les flux panoramiques via `panoramic_strips`, convertit les `landmarks` sans numéro de frame via `landmarks_to_frames`, ignore les passes vides, et lance une passe ciblée basse confiance (`threshold = min(conf, 0.22)`) pour retrouver le ballon manqué par prédiction de vélocité ou quadrants/bandes.
- **Suivi fluide 60 FPS & plein écran avec calque (`analysis.ts`, `AnalysisSection.tsx`, `player.html`).**
  - Ajout de `interpolateTimelineRow` (PWA) et mise à jour de `interpolateStudioFrame` (Studio PC) pour interpoler linéairement les boîtes joueurs (`b`) et ballon (`o`) entre images analysées et supprimer l’effet d’avance/retard visuel.
  - Refonte du plein écran (`stageRef` / `#playerStage` avec `controlsList="nofullscreen"` et bouton **Plein écran**) pour englober `<video>` + `<canvas>` et préserver l’alignement du suivi et du ballon en mode plein écran.
- **Recalage universel (`LandmarkEditor.tsx`).** Repli automatique vers `matches.pitch_profile_id` (`pitch_profiles`) lorsque `venue_pitch_id` est `null` afin d’ouvrir **Poser des repères sur l’image** sur tout match.
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b && vite build` et **69/69** (`npm run test:local`). Worker : **173/173** (`pytest worker -q -m "not gpu"`, `1` test GPU désélectionné).

## 07/12/2026 (après-midi · suite) — Lecture vidéo R2 directe & affichage complet d’analyse sur `Match` (Antigravity)

Suite sur `codex/alpha-terrain` (`presign-r2-upload` v18 déployée sur `vxhxqqcsumbnazxourqe`).

- **Affichage complet des résultats RunPod sur les matchs R2 (`presign-r2-upload`, `recordingMedia.ts`, `Match.tsx`, `AnalysisSection.tsx`, `ProxyMatchVideo.tsx`, `PitchCalibration.tsx`, `LandmarkEditor.tsx`).**
  - Les vidéos envoyées en direct sur Cloudflare R2 (`raw_uri = r2://...`, `proxy_uri = null`) n’affichaient jusque-là ni le lecteur vidéo, ni le radar 2D, ni le suivi visuel, ni la validation des équipes, ni les outils de délimitation sur `Match.tsx`.
  - Extension de `presign-r2-upload` (`action: 'get'`) vérifiant `can_read_match` pour signer une URL temporaire `GET` R2, nouveau module `recordingMedia.ts` (`hasRecordingVideo`, `resolveRecordingVideoUrl`), et raccordement dans `Match.tsx`, `AnalysisSection.tsx`, `ProxyMatchVideo.tsx`, `PitchCalibration.tsx` et `LandmarkEditor.tsx`. Suppression des appels `HTTP 400` inutiles sur `control-N.jpg` lorsqu’aucune image de contrôle n’est stockée.
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b && vite build` et **68/68** (`npm run test:local`).

## 07/12/2026 (après-midi) — Preuve RunPod Serverless bout en bout (`cs5onxw5avevo0`), webhook HMAC & auto-actualisation (Antigravity)

Suite sur `codex/alpha-terrain` (`dispatch-runpod` v4 déployée sur `vxhxqqcsumbnazxourqe`).

- **Mise en place et preuve en production RunPod Serverless (`cs5onxw5avevo0`, `sunu-match-netlify-alpha`).**
  - Endpoint déployé depuis `miad385/sunu-match` (`codex/alpha-terrain`, `worker/runpod/Dockerfile`, contexte `worker`, CUDA min `12.0`, `24 GB` `$0,75/h`, `Active workers: 0`, `Max: 1`, `SUNU_R2_HOST` configuré), image `4,64 Go` construite (`Completed`) et secrets `RUNPOD_API_KEY` + `RUNPOD_ENDPOINT_ID` enregistrés sur Supabase.
  - Exécution réelle de la tâche **`#594`** (`66a86f2b-e067-4858-b483-faa7cb7da1fd-e2`) sur worker **`NVIDIA L4`** (`scwzizv9a3e35n`) : téléchargement R2, inférence RF-DETR, upload `summary.json`, `tracks.parquet`, `detections.parquet`, `web-results.zip` vers R2 (`HTTP 200`), publication automatique sur Supabase Storage (`proxies/...`), passage du job à `done`, notification temps réel reçue (`Analyse IA terminée` + cloche `1` non lue) et affichage des statistiques (`17` joueurs détectés, `54 %` ballon visible, `4261` fragments sur `/rapport`).
- **Finalisation autonome app fermée (`dispatch-runpod/index.ts`, `Match.tsx`).**
  - Ajout d’un webhook RunPod signé par HMAC (`?action=webhook&jobId=...&sig=...` vérifié contre `SUPABASE_SERVICE_ROLE_KEY`) afin que la publication des résultats et la notification temps réel se déclenchent automatiquement même si le navigateur est fermé, plus auto-sondage toutes les `15 s` dans `Match.tsx` lorsque `detectJob.provider === 'runpod'` et `status === 'running'`.
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b && vite build` et **67/67** (`npm run test:local`) verts.

## 07/12/2026 (matin) — Retour fichier immédiat, orchestration RunPod réelle, protocole `sunu-studio://` & délimitation terrain IA avec zoom/pan (Antigravity)

Suite sur `codex/alpha-terrain` (Edge Function `dispatch-runpod` déployée `v1` sur `vxhxqqcsumbnazxourqe`).

- **Retour visuel immédiat de sélection fichier (`Record.tsx`, `RealMatch.tsx`).**
  - `Record.tsx` (`importVideo`) fixe l’état `pickedFile` de manière synchrone dès la sélection (nom, taille en Ko/Mo/Go via `formatBytesFr`, étape `Lecture des métadonnées…` → `Mise en file…` → `Envoi Cloudflare R2 · X %` → `Envoyé sur Cloudflare R2 ✓`), avant la réinitialisation du champ natif.
  - `RealMatch.tsx` affiche immédiatement le fichier choisi et l’état `Lecture des propriétés vidéo…` avant la fin du chargement `<video>`.
- **Exécution réelle RunPod Serverless & lanceur Studio local (`dispatch-runpod`, `studioLauncher.ts`, `Match.tsx`, `Admin.tsx`, `installer-studio.ps1`, `app.py`, `home.html`).**
  - Nouvelle Edge Function Deno `supabase/functions/dispatch-runpod/index.ts` (`dispatch` + `poll` vérifiant `is_super_admin` et `admin_mode_active`) : génère les URLs R2 GET/PUT signées, appelle l’API RunPod Serverless (`/v2/<ENDPOINT>/run`), enregistre `remote_id` dans `runpod_dispatch`, ou renvoie `HTTP 503` explicite si `RUNPOD_API_KEY` / `RUNPOD_ENDPOINT_ID` manquent dans Supabase Secrets.
  - `studioLauncher.ts` (`launchAndTrackRunpod`, `pollRunpodJob`, `openLocalStudio`) remplace les liens statiques et faux messages optimistes dans `Match.tsx` et `Admin.tsx` : sonde `http://127.0.0.1:48763/api/instance` (avec en-têtes CORS + Private Network dans `app.py`) et bascule sur `sunu-studio://open?match=<id>` enregistré en base de registre utilisateur par `scripts/installer-studio.ps1`, avec présélection du match dans `home.html`.
- **Délimitation terrain IA-d’abord, zoom/pan, poignées glissables & légendes (`setup.html`, `studio.css`, `calibrationView.ts`, `LandmarkEditor.tsx`, `PitchCalibration.tsx`).**
  - `setup.html` : barre d’étapes dynamique avec accès direct à la reconnaissance IA (`smartContinue`), 4 modes de recalage (`IA Automatique` pré-plaçant les 4 coins détectés par `/api/pitch-proposal`, `4 Coins rapides`, `Repères précis`, `Sans mesures IA`), zoom molette/boutons `1×–6×`, navigation pan (`Naviguer` / clic droit / Espace), poignées glissables, pastilles numérotées `#1..N` sans chevauchement de texte (nom affiché au survol + liste numérotée et légende des couleurs).
  - Web (`calibrationView.ts`, `LandmarkEditor.tsx`, `PitchCalibration.tsx`) : zoom/pan centrés curseur, déplacement des points à la souris, pastilles numérotées et bouton `Pré-placer 4 coins`.
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b && vite build` et **67/67** (`npm run test:local` dont `tests/calibration-view.spec.ts`). Worker : **172 passed, 1 deselected** (`pytest worker -q -m "not gpu"` dont `worker/tests/test_studio_protocol.py`).

## 06/12/2026 (nuit · suite 2) — Notifications temps réel, RunPod persistant, sync compte Studio PC & checkpoint immédiat (Antigravity)

Suite sur `codex/alpha-terrain` (`0024_notifications.sql` appliquée sur `vxhxqqcsumbnazxourqe`).

- **Notifications temps réel & RunPod persistant (`0024_notifications.sql`, `NotificationBell.tsx`, `App.tsx`, `app.py`).**
  - Table `notifications` (RLS + Realtime) + trigger `trg_jobs_notify_finish` sur `jobs` (`done`/`failed`) pour avertir le propriétaire du match même si l’application a été fermée pendant le traitement serverless.
  - Ajout des politiques Storage `proxies analyse depot proprietaire` / `proxies analyse maj proprietaire` pour permettre au compte connecté de publier ses résultats JSON depuis le Studio.
  - `NotificationBell.tsx` dans `App.tsx` (cloche non-lus en temps réel, lien vers le match, alertes système `Notification API`, fond `#0d1914` opaque et barre haute alignée sur une ligne).
  - `_run_runpod` dans `app.py` sauvegarde `runpod_job.json` (`on_submitted`) afin que RunPod Serverless ne soit plus annulé à la fermeture du Studio et puisse être rattaché ensuite.
- **Compte Supabase synchronisé sur Studio PC & pause/reprise garantie (`cloud.py`, `home.html`, `app.py`, `detect_worker.py`).**
  - Nouveau client `StudioCloudClient` (`cloud.py`) : authentification avec le même compte Supabase que la PWA (`session.json`), lecture des matchs et complexes depuis la même base, synchronisation automatique ou manuelle (`POST /api/cloud/publish`) des analyses Studio vers Supabase + notification PWA + toast Windows (`send_windows_toast`).
  - `detect_worker.py` enregistre `detect_checkpoint.json` toutes les 24 images ET immédiatement en `except BaseException:` (y compris lors d’une pause suivie d’interruption/fermeture).
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b` et **63/63** (`npm run test:local`). Worker : **169 passed, 1 deselected** (`pytest worker -q -m "not gpu"`).

## 06/12/2026 (minuit) — Levée complète quota 50 Mo (R2 5 Go par défaut) & refonte navigation multi-matériel (Antigravity)

Suite sur `codex/alpha-terrain` (`PR #12`).

- **Quota 50 Mo levé vers Cloudflare R2 5 Go (`upload-limit.ts`, `local_worker.py`, `publish.py`).**
  - `r2UploadEnabled()` est désormais actif par défaut (`VITE_R2_UPLOAD_ENABLED !== 'false'`) afin de ne jamais retomber silencieusement sur la limite Supabase `50 Mo`.
  - `local_worker.py` (`R2_MAX_FILE_BYTES = 5_000_000_000`) et `studio/publish.py` (`_r2_client()`) acceptent et publient jusqu’à **5 Go** vers Cloudflare R2 lorsque les variables R2 sont présentes, en gardant `50 Mo` uniquement en secours Supabase sans R2.
- **Refonte architecture de navigation & flux multi-matériel (`PageHeader.tsx`, `App.tsx`, `NewMatch.tsx`, `Record.tsx`, `upload.ts`, `Match.tsx`, `MatchReport.tsx`, `Invite.tsx`, `VenueMap.tsx`).**
  - Nouveau composant `PageHeader` (bouton **← Retour**, fil d’Ariane cliquable et actions d’étape suivante) déployé sur toutes les routes internes, plus barre de navigation fixe en bas sur mobile et bouton **`+ Nouveau`** en barre haute desktop.
  - `NewMatch.tsx` : 4 présélections matériel en 1 clic (**1 Téléphone**, **2–3 Téléphones · Panoramique**, **Veo / Caméra tactique**, **Drone / Caméra PC**) et étapes interactives.
  - `Record.tsx` + `upload.ts` : onglets adaptatifs selon le matériel (**Importer une vidéo (5 Go)** en priorité sur PC/Veo/Drone/Panoramique vs **Filmer en direct** sur téléphone), barre de progression R2 en temps réel (`sunu-upload-progress`) même lors de l’envoi automatique, décodage clair des erreurs Edge Function, et raccourcis directs **← Retour aux matchs** / **Continuer vers la fiche & Analyse IA →**.
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b` et **63/63** (`npm run test:local`) verts. Worker : **167 passed, 1 deselected** (`pytest worker -q -m "not gpu"`).

## 06/12/2026 (fin de soirée) — Fiabilisation création/upload match PWA & maintien session Studio (Antigravity)

Suite sur `codex/alpha-terrain` après recette réelle sur `dba9b4a8-.../filmer` et `clip_128057_720p_20261206-1838`.

- **Synchronisation match et upload PWA (`NewMatch.tsx`, `fieldDraft.ts`, `uploadPolicy.ts`, `Record.tsx`).**
  - `fieldDraft.ts` et `upload.ts` : remplacement des `.upsert(..., { ignoreDuplicates: true })` sur `pitch_profiles`, `matches`, `match_teams`, `match_lineups` et `recordings` par `.insert(...)` tolérant `23505` (contourne l’échec PostgreSQL `42501` de `ON CONFLICT DO NOTHING` sous RLS `SECURITY DEFINER`).
  - `presign-r2-upload` (`v15` déployée et testée E2E HTTP `200`) : ajout de `x-application-name` aux en-têtes CORS autorisés, correction du paramètre RPC `can_write_match({ p_match })`, nettoyage des guillemets éventuels autour des secrets R2, et normalisation `tl.side.toUpperCase()` dans `Admin.tsx`.
  - `readUploadMode()` choisit `mobile` par défaut lorsque `navigator.connection?.type` est indisponible (PC Windows/macOS, Safari iOS) sans modifier le contrat `uploadAllowed`, et le bouton **Envoyer ou reprendre maintenant** reste cliquable en ligne.
- **Expiration configuration Studio (`app.py`, `setup.html`).**
  - `SETUP_IDLE_SECONDS` porté de `300` s à `7200` s (tout en gardant `IDLE_SECONDS = 60` hors configuration), ajout de battements `/api/status` sur `visibilitychange` / `focus`, et message explicite de reprise vers `http://127.0.0.1:48763/` si le serveur local a été arrêté.
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `tsc -b` et **62/62** (`npm run test:local` dont `tests/field-upload.spec.ts`) verts. Worker : **166 passed, 1 deselected** (`pytest worker -q -m "not gpu"`).

## 06/12/2026 (nuit · suite) — Console Admin complète, rôles multi-portées, pause/reprise Studio & RunPod intégré (Antigravity)

Suite sur `codex/alpha-terrain` (`0021`, `0022`, `0023` appliquées en production sur `vxhxqqcsumbnazxourqe`).

- **Base de données & synchronisation (`supabase/migrations/0023_admin_roles_r2_cleanup.sql`, `db.types.ts`).**
  - Migrations `0021_analysis_results`, `0022_runpod_queue` et `0023_admin_roles_r2_cleanup` appliquées sur Supabase et verrouillées (`docs/relais/migrations.lock.json`).
  - Ajout de `recordings.raw_uri`, acceptation `r2://` dans `queue_runpod_analysis`, tables `custom_roles` (19 rôles système pré-remplis) et `role_assignments`, RPCs `admin_assign_role`, `admin_revoke_role`, `delete_my_match` et `create_space`.
  - Purge des anciens matchs de test antérieurs au `06/12/2026` et suppression des doublons `public/media/`.
- **Web App & Console Super Admin (`Admin.tsx`, `Home.tsx`, `Spaces.tsx`, `Match.tsx`, `RolePreview.tsx`, `App.tsx`).**
  - `Admin.tsx` modernisée à 3 onglets : **Matchs & Calcul IA** (suppression de matchs, lancement RunPod 1 clic avec activation auto du mode admin, Studio local), **Rôles & Espaces** (création de rôles personnalisés multi-portées, attribution/révocation par utilisateur et cible, catalogue complet, création rapide club/équipe/compétition), et **Sessions & Audit**.
  - `Spaces.tsx` : noms d’équipes réels dans le classement (`teams`) et formulaire `+ Créer un espace` via `create_space`. `Home.tsx` & `Match.tsx` : cartes clubhouse modernisées + suppression 2 étapes (`delete_my_match` + `deleteDraft`) + lien `/demo` accessible connecté.
- **Studio Windows, Pause/Reprise & RunPod direct (`detect_worker.py`, `app.py`, `server.py`, `home.html`, `setup.html`, `installer-studio.ps1`).**
  - Checkpoint incrémental `detect_checkpoint.json` toutes les 100 images échantillonnées (`(sampled + 1) % 100 == 0`) et reprise transparente des frames déjà traitées.
  - Endpoints `/api/pause` & `/api/resume` (`server.py`, `app.py`) et boutons **Mettre en pause / Reprendre** sans perte d’état.
  - Suppression des liens externes « Ouvrir la console RunPod » dans `home.html` & `setup.html` : RunPod s’exécute directement dès validation via `.env` (`CF_*` / `RUNPOD_*`).
  - Réinstallation bureau effectuée sur ce PC (suppression `SUNU MATCH Studio Alpha.lnk` / ancien raccourci `C:\dev\sunu-match`, création de `SUNU MATCH Studio.lnk` pointant vers `C:\dev\sunu-match-accueil`).
- **Suites vertes après les modifications.** Worker : **166 passed, 1 deselected** (`pytest worker -q -m "not gpu"`). Web : `npm run lint`, `npm run typecheck`, `tsc -b` et **61/61** (`npm run test:local`) verts.

## 06/12/2026 (nuit) — Suivi 4K panoramique multi-bandes, radar 60 FPS, Follow-Cam TV et déploiement R2 (Antigravity)

Suite sur `codex/alpha-terrain` (`a7735b8`, `ff0aec5`, `da46500`, `b772483`).

- **Déploiement R2 (`b772483`, Cloudflare R2 + Supabase Edge Function + auto-reload SW).**
  - CORS configuré sur le bucket R2 `sunu-match-netlify-input` (`PUT`, `GET`, `HEAD` pour `terrain-alpha--sunu-match.netlify.app`, `sunu-match.netlify.app`, `localhost:5173`).
  - Edge Function `presign-r2-upload` déployée et `ACTIVE` sur `vxhxqqcsumbnazxourqe` (accepte `SUNU_R2_*` et `R2_*`), les 4 secrets `SUNU_R2_*` enregistrés côté Supabase et `VITE_R2_UPLOAD_ENABLED=true` compilé sur Netlify `terrain-alpha`.
  - Ajout d'un rechargement automatique sur `controllerchange` dans `src/main.tsx` (hors `/filmer`) pour appliquer immédiatement les futurs déploiements PWA sans vider manuellement le cache.

- **Suivi 4K panoramique & Follow-Cam (`a7735b8`, `detect.py`, `followcam.py`, `src/landing/assets/media/`).**
  - Cause racine des défauts observés sur la démo précédente : découpage à la moitié gauche (`2160 px`) au lieu de la largeur complète `4096×1080` et redimensionnement `max_w=1920` écrasant le ballon à ~2,5 px.
  - Ajout de `panoramic_strips` (3 fenêtres 16:9 chevauchantes à pleine résolution jusqu’à `max_w=3840`), recherche ballon sur bandes manquées et `smooth_camera_centers` ancré sur le ballon sur des trous jusqu’à `2,5 s` avant fondu vers les joueurs.
  - Régénération des extraits `demo-raw.mp4`, `demo-tracked.mp4` (`1920×506`), `demo-follow.mp4` (`1280×720`) et `demo.json` sur plein terrain SoccerTrack `128057` : **175/175 images calibrées (`100 %`)**, **59 détections ballon au sol**, **26 A / 26 B / 5 autres** (`0` inconnu), `59,1 %` vs `40,9 %` possession, `884,3 m` / `992,6 m`, 30 joueurs classés.
- **Upload direct Cloudflare R2, démo 5 min max & détection auto (`ff0aec5`, `presign-r2-upload`, `upload-limit.ts`, `upload.ts`, `Record.tsx`, `NewMatch.tsx`, `dispatch_c12.py`).**
  - Nouveau Edge Function Deno `presign-r2-upload` (signature S3 SigV4 `PUT` vers `SUNU_R2_INPUT_BUCKET` vérifiant `can_write_match`), plafond porté à **5 Go (`R2_FILE_LIMIT`)** via `uploadToR2` quand `VITE_R2_UPLOAD_ENABLED === 'true'` (tout en gardant `fileSizeError` à `50 Mo` pour le repli Supabase), ingestion directe `r2://` dans `dispatch_c12.py`.
  - Test rapide démo porté à **5 minutes max (`<= 300 s`, `?demo=5m`)** et détection automatique du ratio panoramique à l’import (`width >= 2.15 * height` → `multi_cam`).
- **Radar 60 FPS, Hero Follow-Cam & PWA responsive (`da46500`, `Hero.tsx`, `RealMatch.tsx`, `AnalysisSection.tsx`, `player.html`, `App.tsx`, `netlify.toml`).**
  - Interpolation linéaire 60 FPS (`interpolateDemoRow`, `interpolateRow`, `interpolateStudioFrame`) des positions joueurs et ballon + traînée orange sur la landing, la PWA et le Studio local.
  - Hero : `Follow-Cam TV · IA` (`demo-follow` 16:9) et `Plan large 180° · IA` (`demo-tracked` non recadré `object-contain`), statistiques équipe intégrées au radar, mise en page desktop `lg:max-w-6xl` + grille 2 colonnes dans `AnalysisSection.tsx` et `Cache-Control: no-cache` sur `/registerSW.js`.
- **Suites vertes après tous les commits.** Worker : `ruff check worker` propre, `pytest worker -q -m "not gpu"` (**164 passed, 1 deselected**). Web : `npm run lint`, `npm run typecheck`, `npm run test:local` (**11 fichiers, 61 passed**), `npm run build` verts.

## 06/12/2026 (soir) — Médias `/assets/*`, démo réelle `demo.json`, parité RTX/RunPod, séparation équipes, mode panoramique & vue 2D `A + B` (Antigravity)

Suite et clôture des correctifs de recette sur `codex/alpha-terrain` (`62f9151`, `38a5792`, `53fe8b0`, `cbc9742`, `a04ab55`, `123f7e1`, `80fb67b`).

- **Médias vitrine & démo réelle (`62f9151`, `RealMatch.tsx`, `media.ts`, `Hero.tsx`, `Features.tsx`).**
  - Les assets publics sont désormais importés sous `src/landing/assets/media/` (`HTTP 200` via `/assets/*` en aperçu privé Netlify) avec chargement `import.meta.glob` pour les `.mp4` exclus de Git (`S2` vert) afin que la compilation CI sans vidéo reste verte.
  - `RealMatch.tsx` remplace la simulation `Math.sin` par le jeu de données réel calibré `demo.json` (SoccerTrack v2 `128057`, `100 %` calibré `105×68 m`), précise l’usage **1 téléphone vs 2–3 téléphones (`SUNU Sync`)** et ajoute l’onglet interactif **« Tester sur 1 min max »** avec contrôle local de durée `<= 60 s`.
- **Séparation équipes, ballon & lissage vitesses (`38a5792`, `a04ab55`, `analysis.py`, `detect.py`, `geometry.py`).**
  - Correction de `torso_feature` (repli sur cœur du torse sans renvoyer `None` sur petites boîtes), `_kmeans` (initialisation pondérée sur axe principal pour éviter qu’un gardien isolé capture une équipe entière), poids `L = 0,85` (séparation net blanc/noir) et seuil `autres` relatif à l’écart inter-équipes : vérifié sur `videoplayback` `42s` (**10 T1 / 7 T2 / 4 autres**) et `demo.json` (**11 A / 11 B / 4 autres**, heatmaps `40`/`55`).
  - `SourceDetector` prédit la fenêtre ballon par vitesse (`conf = 0,22` sur tuile ciblée), `build_studio` filtre les faux positifs immobiles, comble jusqu’à 5 images manquantes et porte `carrier_series(..., max_dist_m=3.2)` avec lissage micro-trous ; `movement_stats` lisse les vitesses sur `0,6 s`.
- **Mode panoramique, 1/2/3 téléphones & Follow-Cam TV 16:9 (`123f7e1`, `calibration.py`, `match.py`, `server.py`, `setup.html`, `followcam.py`).**
  - Ajout de `PanoramicProjection` (redressement cylindrique + homographie) et du profil `panoramic` (activé aussi automatiquement au-delà d’un ratio `2,2:1`) avec aperçu de courbes subdivisées dans `setup.html` et suivi 16:9 TV (`POST /api/export-tv` + lecture TV Follow-Cam dans `player.html`).
- **Parité Super-Admin RTX local vs RunPod & Vue 2D `A + B` (`53fe8b0`, `cbc9742`, `80fb67b`, `Admin.tsx`, `Match.tsx`, `home.html`, `AnalysisSection.tsx`, `player.html`, `rapport.html`).**
  - Sélection explicite **Local PC RTX vs RunPod en ligne** sur `Admin.tsx`, `Match.tsx`, `home.html` et `setup.html`, plus lien éditable `.venv` corrigé vers `C:\dev\sunu-match-accueil\worker\src`.
  - La vue 2D et les cartes de chaleur affichent désormais **`A + B` simultanément** (vert/bleu + filtre `Toutes / A / B`) et affichent les statistiques mesurées (avec mention `indicatif` sous les seuils au lieu de tout masquer).
- **Suites vertes après tous les commits.** Worker : `ruff check worker` propre, `pytest worker -q -m "not gpu"` (**163 passed, 1 deselected**). Web : `npm run lint`, `npm run typecheck`, `npm run test:local` (**11 fichiers, 60 passed**), `npm run build` verts.

## 06/12/2026 (après-midi) — Refonte vitrine façon Veo, correctif SW et téléchargement 90 min `128057` (Antigravity)

Suite sur `codex/alpha-terrain` (plan de refonte en 4 étapes validé par Miad, dossier stratégique dans l'artefact `plan-refonte-veo-sunu-match.md`).

- **Lot 1 (`10822da`) — Refonte vitrine publique façon Veo (`src/landing/`) & mise à jour SW (`vite.config.ts`).**
  - **Cause des chevauchements et visuels cassés corrigée.** Suppression des deux `ScrollTrigger` `pin` consécutifs dans `RealMatch.tsx` et `HowItWorks.tsx` (qui provoquaient la superposition des titres au défilement), passage des images clés en chargement immédiat (`eager`), ajout de `skipWaiting` + `clientsClaim` + `cleanupOutdatedCaches` dans `vite.config.ts` pour éviter les caches Workbox mixtes entre déploiements, et adaptation claire de `InstallPwa` (`light`) + pied de page dans `Footer.tsx`.
  - **Nouveau système éditorial (`landing.css`, `Header.tsx`, `Hero.tsx`, `Features.tsx`, `LiveSection.tsx`, `AfricaSection.tsx`, `Comparison.tsx`, `PlanCard.tsx`, `FinalCta.tsx`, `fr.ts`, `en.ts`).** Passage sur fond clair éditorial (`#FFFFFF` / `#F4F6F9`) avec blocs vidéo/lecteur `.stage-dark` contrastés sans rendu verre/grain « IA ».
  - **Démonstrateur interactif jouable (`RealMatch.tsx` + `HowItWorks.tsx`).** 4 onglets interactifs sur extrait réel SN Boys (Follow-Cam IA 16:9 + glissière Avant/Après, Radar 2D tactique synchronisé, tableau Vitesses `km/h` + sprints + heatmap, carte des tirs + passes + aperçu clip `9:16`), schéma `SUNU Sync` (2–3 téléphones Android + iOS style Veo Go) et comparatif transparent vs caméras IA dédiées.
  - **Tests & build.** `npm run lint`, `npm run typecheck`, `npm run test:local` (**11 fichiers, 58 passed** dont `tests/landing-i18n.spec.ts`) et `npm run build` verts.
- **Jeu d'essai complet 90 min téléchargé hors dépôt (`C:\dev\soccertrack-sample`).** `videos/128057/128057_panorama_1st_half.mp4` (`4096×1080 @ 25 i/s`, `2 706 s`), `128057_panorama_2nd_half.mp4` (`2 815 s`), `gsr/128057/*.json` et `bas/128057/128057_12_class_events.json` (~`12,3 Go` vérifiés sur disque). Note technique : ces GSR utilisent `"file_name": "000001.jpg"` et un `image_id` préfixé `"3913000001"`, à adapter en lecture streaming dans `soccertrack.py`.
- **Prochaines étapes du plan validé.** Lot 2 : Follow-Cam 16:9 / 9:16 côté worker + vitesse de tir (`km/h`) + modernisation dashboard App (`Home.tsx`, `Match.tsx` Shot Map / Pass Network / Physique) + adaptation streaming GSR `128057` ; Lot 3 : `SUNU Sync` T2 (2–3 téléphones).

## 06/12/2026 — Correctifs Studio (« Failed to fetch », poste caméra / homographie, repères) et convertisseur SoccerTrack v2 (Antigravity)

Suite sur `codex/alpha-terrain` (PR #12) à partir de l'incident réel sur `videoplayback_20261205-2254`.

- **Lot 1 (`57d0048`) — Résolution définitive des blocages Studio constatés sur `videoplayback_20261205-2254`.**
  - **« Failed to fetch » / expiration session (`server.py`, `app.py`).** Le serveur local n'envoyait plus le battement `/api/status` sur `/setup.html` et expirait au bout de 60 s (`IDLE_SECONDS`). `_desktop_page` active désormais `/api/status` toutes les 10 s sur toutes les pages bureau et le blocage d'attente setup utilise `SETUP_IDLE_SECONDS = 300` (sans toucher à `IDLE_SECONDS = 60` vérifié par `test_application_bibliotheque_locale`).
  - **Poste caméra incohérent (`calibration.py`, `server.py`, `setup.html`).** Un clic bord de touche `(68, 53, 20)` produisait `error_px = 145,3` en contrainte `spot`, alors que l'homographie sans `spot` donnait `2,7 px`. Ajout de `prefer_projection_for_landmarks` : dès 4 repères, si la pose contrainte dépasse 12 px et que l'homographie améliore nettement l'écart, le basculement est automatique (`used_homography = True`), `validate_studio_config` retire le `spot` obsolète (et vérifie chaque série à ≥ 4 repères) et `Calibrator._apply_landmarks` suit le même repli. `setup.html` ajoute une marge de 20 m autour du schéma pour placer un poste en tribune, trie les repères visibles d'abord, masque les `pitch_corner_*` redondants en mode terrain entier, ajoute « Nettoyer les instants incomplets », vide les boutons de préflight obsolètes lors du retour d'étape (`resetPreflightHints`) et signale « recalage par homographie » dans l'aperçu.
  - **Reconnaissance des lignes (`pitch_proposal.py`).** `_quad` et `support()` acceptent des coins extérieurs modérément rognés en bordure de cadre sans inventer de coins sur les gros plans/vues centrées (`test_plan_recadre_restitue_les_lignes_visibles_sans_inventer_de_coins` conservé).
  - **Preuve sur les données réelles de Miad (`videoplayback_20261205-2254`, `brouillon.json`, 11 repères à `00:26`, `spot=(68,53,20)`).** `preview_segments` passe à `ok=True`, `error_px=2.7`, `used_homography=True` ; `validate_studio_config` retire le `spot` invalide ; `preview_continuity` obtient **30/30** images recalées à `26,4 s` ; `Calibrator` sur `00:26`–`01:26` (750 images échantillonnées) recalibrées à **100 %** (`rate=1.000`, `{'reperes': 1, 'prediction': 220, 'lignes': 529}`). Tests de régression ajoutés dans `test_studio_server.py` et `test_studio_pitch_proposal.py`.
- **Lot 2 (`0d210a9` + correctif index 0 MOT) — Convertisseur SoccerTrack v2 -> `benchmark.py` et jeu d'essai local.** Ajout de `worker/runpod/soccertrack.py` (GSR JSON et MOT CSV/TXT avec auto-détection d'index 0 ou 1) + `worker/tests/test_runpod_soccertrack.py`. Clip court SoccerTrack v2 `128057` téléchargé hors dépôt (`C:\dev\soccertrack-sample\mot\clips\128057.mp4`, 4096×1080 @ 25 i/s, 240 s), transcodé en `clip_128057_720p.mp4` (`1280×338`, 2 Mb/s, ~58 Mo) et converti en `manifest_128057_mot.json` (`1 196` images échantillonnées à 5 i/s, 22 joueurs/image).
- **Suites vertes après les commits.** Web : `npm run lint`, `npm run typecheck`, `npm run test:local` (**56 passed**), `npm run build` (PWA construite). Worker : `ruff check worker` propre, `pytest worker -q -m "not gpu"` (**155 passed, 1 deselected**).
- **Déploiement et dépôt synchronisés.** Branche `codex/alpha-terrain` poussée sur `origin` ; aperçu Netlify `terrain-alpha` déployé (`deploy_id` `6b15007a21cd2a9b960894c4` sur https://terrain-alpha--sunu-match.netlify.app) depuis le build du commit `e8afbfb`.
- **Reste à faire côté Miad.** Relancer `videoplayback` dans **SUNU MATCH Studio Alpha** sur la RTX locale, tester la PWA sur téléphone (`https://terrain-alpha--sunu-match.netlify.app`), et télécharger un match SoccerTrack v2 pour `benchmark.py` (commandes exactes fournies).

## 05/12/2026 — Correctifs fiabilité moteur, parité PWA et rattachement privé (Antigravity)

Reprise de la branche `codex/alpha-terrain` (PR #12) après interruption de quota Codex.

- **Lot 1 (`905761d`) — Reprise Codex & tests de régression.** Finalisation du lot non commité (préflight `/api/preflight`, cadence effective `sample_fps = fps / stride` à 12,5 i/s, masquage des tracés sur images non recalées dans `write_control_images` / `write_annotated_excerpt`, masquage `non mesurable` dans `player.html` / `rapport.html` sous 60 % terrain ou 40 % ballon au sol). Ajout des tests `tests/studio-common.spec.ts`, `test_preflight_controle_le_recalage_sur_courtes_fenetres` et `test_cadence_reelle_et_image_non_recalee`.
- **Lot 2 (`3c9a930`) — Fiabilisation terrain, joueurs hors match et ballon.**
  - **Terrain (`calibration.py`).** Cause racine des 26/74 591 images sur `videoplayback_20261205-1112` : avec `spot` inconnu, `_correct_on_lines` et `_reinit_around` étaient inactifs et le masque blanc strict (`V >= 180` + ouverture 3×3) manquait les lignes compressées/ombragées. Ajout d'un repli adaptatif `white_mask(..., relaxed=True)` (top-hat 15×15), d'un affinement par similitude bornée sur lignes (`_correct_homography_on_lines`) et d'un ré-ancrage ORB par images-clés (`_reinit_homography`), vérifié après occultation de synthèse (`test_homographie_reancrage_apres_coupure`).
  - **Joueurs (`detect_worker.py`).** `_split_by_membership` apparie désormais les boîtes lissées `float32` de ByteTrack par IoU (`>= 0,35`) au lieu d'une égalité exacte de flottants qui gardait presque tous les spectateurs.
  - **Ballon (`detect.py`, `detect_worker.py`, `studio/analysis.py`).** `SourceDetector` garde le tuilage complet sous 30 px de hauteur joueur et ajoute un tuilage ciblé ballon (1 recadrage autour du dernier ballon ou 4 quarts toutes les 3 images) entre 30 et 85 px quand le plein cadre le manque ; filtre de ratio/taille et sélection du candidat dans le terrain et continu en position dans `build_studio`.
  - **Preuve GPU réelle sur extrait de 45 s (`00:00`–`00:45` de `videoplayback.mp4` 1920×1080 @ 25 i/s, RTX 4070, 564 images à 12,5 i/s, config manuelle `videoplayback_20261205-1112`)** : `calibrated_frame_rate` = **1,0** (`564/564`, erreur médiane **1,37 px**, p90 **1,91 px**) ; `persons_in_match` médiane **19,0** (`players_per_frame` retenus **21,0**, `7,72 %` hors terrain exclus) ; `ball_visibility` = **53,37 %** (`301/564` au sol = **53,4 %**) ; **54** pistes (médiane **116,5 images**) ; 4 passes, 4 passes perdues, 1 tir ; `gpu_seconds` = **144,94 s**.
- **Lot 3 (`ea4af9f`) — Parité PWA/Studio et publication privée.** `web_results.py` publie `ball_visibility` et `ball_ground_rate` dans `meta.json` ; `src/lib/analysis.ts`, `AnalysisSection.tsx` et `MatchReport.tsx` alignent `metaCoverage`, `fmtPercent`, encadrements gris si `!row.c` et « non mesurable » sous les seuils. Nouveau module `worker/src/eav/studio/publish.py` (`python -m eav.studio.publish ...`) pour rattacher une analyse Studio au stockage privé `proxies` (refus > 50 Mo sans `--skip-proxy`).
- **Suites vertes après les modifications.** Web : `npm run lint`, `npm run typecheck`, `npm run test:local` (**56/56**), `npm run build`. Worker : `ruff check worker` propre, `pytest worker -q -m "not gpu"` (**150 passed, 1 deselected**).
- **Reste à exécuter par Miad (non lancé automatiquement).** Pousser `codex/alpha-terrain`, relancer l'analyse complète des 99 min 27 s dans **SUNU MATCH Studio Alpha** sur la RTX locale et vérifier lecteur/rapport, tester la PWA mobile hors ligne sur `https://terrain-alpha--sunu-match.netlify.app` et `/admin?vue=roles` avec deux comptes, puis déployer l'aperçu Netlify (`netlify deploy --alias terrain-alpha`) et rattacher un match test privé avant bascule sur le domaine officiel.

## 05/12/2026 — Recette intégrale du Studio

L’archive locale `videoplayback_20261205-1112` est passée à `ready`. Configuration manuelle de dix repères au seul instant 00:00, profil déclaré plan fixe, poste inconnu. Le match dure 99 min 27 s et le calcul local a pris environ 2 h 30 à partir de la validation. Conserver cet essai comme référence. Le rapport intégral contient 74 591 images à environ 12,5 i/s, avec 10 i/s indiquées dans les métadonnées. Le pas arrondi à deux images sur la source à 25 i/s explique l’écart.

- **Terrain.** 26 images recalées, toutes de 00:00 à 00:02. La prédiction expire au bout de deux secondes quand les lignes ne confirment plus l’ancre, et l’initialisation existante demande un poste connu ou une nouvelle ancre. Le détecteur de marquages a trouvé 6 à 12 segments sur chacun des 14 instants contrôlés et aucun contour complet. Les images de contrôle montrent des panoramiques et des changements d’échelle. Le tracé hérité d’une ancre distante s’affiche à tort sur des images signalées non recalées.
- **Joueurs.** 22 détections de personnes par image en médiane et 4 353 fragments ByteTrack. La piste médiane comporte 165 images, soit environ 13 s à la cadence effective. Les images de contrôle montrent aussi des personnes hors de la pelouse encadrées. Les affectations d’équipe viennent de la couleur des maillots. Le rapport ne contient aucune identité de joueur validée.
- **Ballon.** Détection 2D sur 23 338 images (31,29 %), 125 interruptions de 5 s ou plus entre détections et jusqu’à 27,12 s. Aucune position au sol, aucune mesure exploitable des passes ou des tirs. Sur 60 images de trois passages, l’essai GPU a donné des candidats sur 9 images en plein cadre et sur 35 avec des tuiles supplémentaires quand le ballon manquait. Douze boîtes supplémentaires coexistent avec d’autres candidats sur la même image après suppression des doublons. Ces résultats mesurent la couverture des candidats avant filtrage, sans mesure de précision.

Le correctif proposé vérifie le recalage sur quelques secondes avant le calcul complet, transmet le profil du Studio au worker, utilise la cadence effective, masque le terrain sur une image non recalée et affiche « non mesurable » lorsque les données manquent. Comparer ensuite la continuité et les faux positifs du ballon sur des extraits annotés avant d’élargir son découpage. La nouvelle analyse intégrale reste à lancer après la recette courte.

## 05/12/2026 — Reprendre les repères et suivre l’analyse

Le Studio a deux raccourcis Windows. Utiliser **SUNU MATCH Studio Alpha**, relié à `C:/dev/sunu-match-accueil`. Le raccourci **SUNU MATCH** ouvre la PWA d’aperçu Netlify. Le commit apparaît dans l’accueil du Studio et le pied de page de la PWA. Le suffixe `+local` indique des modifications suivies non commitées.

Le dossier `videoplayback_20261205-1112` contient l’aperçu de 99 min 27 s, mais aucun fichier de repères de cette tentative. Dans **Mes analyses**, choisir **Reprendre la configuration** et, si demandé, sélectionner `videoplayback.mp4` dans Téléchargements. La durée du fichier source et celle de l’archive concordent. La reprise réutilise l’aperçu. Les nouvelles saisies sont écrites dans `brouillon.json`, séparé de la configuration validée. Si le poste de caméra est connu, renseigner sa hauteur réelle. Le gabarit vert se projette après une série complète et indique son écart. Les lignes détectées et le contour automatique ont leurs propres calques. Un instant enregistré peut être rouvert depuis la liste.

La recette HTTP couvre une écriture de configuration impossible suivie d’un nouvel essai, et la restauration de repères à deux instants. Dans le navigateur, sur un terrain de synthèse, le gabarit a suivi les lignes aux deux instants. Une barre à 37 % et son étape ont été retrouvées après rechargement. L’erreur simulée et ses détails ont été affichés. Ce contrôle ne valide ni la qualité des repères du match réel ni une exécution GPU intégrale.

Pour l’alignement en ligne, le site officiel renvoyait une 404 sans session lors du contrôle et la PWA installée ouvrait l’aperçu privé. Les résultats d’analyse locaux ne sont pas synchronisés. Le lecteur web consomme actuellement les aperçus et manifestes servis par le bucket privé Supabase `proxies`. L’aperçu intégral fait 665 Mo, au-delà de la limite de 50 Mo retenue par le worker Alpha. Valider le rattachement avec un extrait de démonstration sur un match privé, puis raccorder les aperçus longs à R2. La bascule sur le domaine officiel reste conditionnée à la recette d’accès et de lecture sur PC et téléphone.

## 05/12/2026 — Lecteur, terrain peint et reprise Qwen

Le lecteur de l’archive `recette-suivi-5fps_20261204-223143` a été vérifié dans Chrome sur le PC. Lecture de l’extrait de 35,04 s, progression jusque vers 8 s, pause, désactivation puis réactivation du suivi. Le calque interceptait les clics sur les commandes vidéo natives. Les archives prêtes ont reçu les nouveaux fichiers d’interface sans recalcul vidéo.

L’[ADR 009](../adr/009-recalage-et-apercu-roles.md) couvre le relevé des marquages, le score de concordance, le parcours indicatif et l’aperçu des rôles super admin. Sur l’extrait réel cadré partiellement, 9 à 12 segments ont été repérés à chacun des six instants. Aucun contour complet n’a dépassé le seuil. Un terrain complet et sa version recadrée ont été éprouvés sur des images de synthèse. 140 tests Python hors GPU et 55 tests Vitest locaux passent. Prochain jalon : recette sur un téléphone physique, profil super admin et relecture d’un vrai terrain peint au cadrage intégral. [Aperçu Netlify mis à jour](https://terrain-alpha--sunu-match.netlify.app), déploiement `6b13ca0f5c8bdc265ff26a38`.

La reprise dans le modèle local commence avec le [prompt Qwen 3.8 27B](PROMPT-QWEN.md). Les dossiers municipaux distincts se trouvent dans `Claude outputs/Presentations-partenaires/Mairies`. Les images proviennent de deux rendus d’une même séquence réelle de démonstration, avant et après suivi.

## 04/12/2026 — Alpha terrain Netlify et Studio PC

Branche `codex/alpha-terrain`, base `codex/accueil-netlify`, PR #11 pour l’accueil. La [prévisualisation terrain](https://terrain-alpha--sunu-match.netlify.app) utilise la même PWA que l’Alpha, déploiement `6b133c93100ad574489f3e72`. Le projet Lovable et ses ressources ne font plus partie du déploiement. Les tests d’un match complet se font dans le Studio sur le PC de Miad.

**Code.** `NewMatch`, `Record`, `InstallPwa`, `fieldDraft`, `localCapture`, `uploadPolicy` et la file TUS afin de préparer et capturer une rencontre, reprendre les segments après une fermeture et limiter le réseau. `Admin` distingue le Studio PC du futur GPU distant. `ingest.py` écrit un proxy temporaire avant publication et le Studio évite une fausse durée restante durant cette phase.

**Cloud.** Buckets R2 privés `sunu-match-netlify-input` et `sunu-match-netlify-output` créés. Jeton R2 de compte « SUNU MATCH Netlify Alpha - orchestrateur » créé après accord de Miad, lecture/écriture sur les objets de ces deux buckets, durée 30 jours. L’onglet Cloudflare reste ouvert pour permettre à Miad de récupérer une seule fois ses identifiants. Le raccord `0022_runpod_queue.sql` et `dispatch_c12.py` utilisent la file C12. `worker/runpod/jobs.sql` appartient à la piste historique Lovable. L’endpoint indépendant, l’enregistrement du jeton dans le coffre, la vérification réelle `check_r2.py` et le déploiement de la migration distante restent à réaliser avant le benchmark. La [PR #12](https://github.com/miad385/sunu-match/pull/12) inclut la procédure dans [ADR 008](../adr/008-alpha-terrain-netlify-runpod.md). L’activation ou la facturation RunPod requiert l’accord budgétaire de Miad.

**Validation.** 55 tests Vitest locaux, 134 tests worker hors GPU sur le lot initial, test RF-DETR sur la RTX 4070 et assertions SQL de droits, déduplication et reprise dans Postgres local. Un extrait réel de 35,04 s a vérifié le transcodage avec progression, le lecteur et le rapport. Le fichier intégral (99 min 27 s) a aussi produit un lecteur et un rapport local en 9 min 36 s sur proxy déjà prêt, à 0,5 i/s et 2 984 images, sans repères manuels. RF-DETR trouve une médiane de 23 personnes par image. ByteTrack ne confirme aucune trajectoire à cette cadence. La passe à 2 i/s, le test hors ligne sur téléphone physique et le benchmark Club constituent les prochaines preuves.

**Correction de suivi.** `track.py` transmet les durées à ByteTrack en unités de 30 i/s, comme attendu par `trackers` 2.7. Le code précédent convertissait la durée deux fois aux cadences sous 30 i/s. Le test de régression vérifie qu’une piste conserve son identifiant après une occultation de 1,2 s à 5 i/s. Sur l’extrait réel de 35,04 s à 5 i/s après correction, le worker a trouvé 185 fragments de trajectoires, dont 54 durent au moins 25 images. La durée médiane est de 11 images. Ces fragments ne sont pas des identités de joueurs. La prochaine mesure utile porte sur la continuité des pistes sur des plans délimités par l’utilisateur.

## 04/12/2026 — Prévisualisation Netlify de l’accueil PWA

L’accueil issu de Lovable est intégré dans la PWA React/Vite sur `codex/accueil-netlify`, commit fonctionnel `e66ff7a`, PR #11 basée sur la PR #10. La navigation publique comporte l’accueil, les tarifs HT et la feuille de route. Les liens d’accès ouvrent la connexion du dépôt et les utilisateurs connectés retrouvent leur liste de matchs. Les polices sont servies par la PWA. Dans une copie fraîche, utiliser `scripts/stage-landing-media.ps1 -ExportDirectory "DOSSIER DE L’EXPORT ASSAINI"` avant de compiler pour restaurer les clips publics de démonstration.

Prévisualisation sur le projet Netlify `sunu-match`, déploiement manuel `6b12b1424faa763afb4c1d3b). Build PWA, lint et 53 tests Vitest locaux réussis. Menu mobile, navigation à 1 366 px et tarif Club de 39 900 FCFA HT vérifiés localement. Les paramètres publics de l’aperçu proviennent du Supabase du dépôt `vxhxqqcsumbnazxourqe`. [Prévisualisation](https://accueil-alpha--sunu-match.netlify.app)

Miad confirme la séparation définitive de Lovable. La PWA du dépôt est la référence. Déployer manuellement sur le site Netlify détaché de GitHub. Pour la future production, créer des réglages et ressources propres au projet Netlify et conserver séparées les configurations héritées de Lovable pour R2 et RunPod. La recette PC utilise le worker GPU et le stockage locaux.

**Match tactique de 90 minutes sur le PC.** Le Studio est resté à 20 % et 11 secondes restantes sur « Création de l’aperçu » pendant plusieurs relevés. Le temps CPU du processus FFmpeg a continué d’augmenter. Après l’arrêt du serveur local, le dossier était marqué `interrupted` et contenait le proxy, sans rapport final. La cause de l’arrêt reste à établir. Pour le prochain lot Studio, relayer l’avancement réel de FFmpeg ou afficher une progression indéterminée, puis vérifier les vidéos longues.


## 04/12/2026 — RunPod pour la plateforme Lovable

**Détenteur pour la suite** Claude Cowork (contrôle, raccordement Lovable et validation). Lot moteur/file livré par Codex sur `codex/runpod-serverless`, base `origin/c12-web` à `7ef1d12`. Aucun changement de déploiement ni de base distante. Le moteur a tourné avec et sans autocast CUDA sur vidéo synthétique. 134 tests worker et assertions SQL sur base embarquée ont réussi. La facturation, le stockage et la sécurité du projet réel restent à vérifier.

[ADR 007 et commandes de passation](../adr/007-runpod-serverless-alpha-lovable.md). RunPod MCP connecté par OAuth côté Codex. Après le contrôle sur GitHub et l'accord de Miad, mettre en service l'Alpha locale de test, raccorder le flux Lovable et lancer le benchmark RunPod après confirmation du dépôt de 10 $.


> **Une IA qui reprend le projet lit d'abord `RELAIS.md`, puis ce fichier.**
> Il est réécrit à la fin de chaque cycle par le constructeur, dans le dernier
> commit du cycle : « relais: passation cycle Cn ».

## Détenteur
| Cycle | Détenteur | Statut | Depuis |
|-------|-----------|--------|--------|
| C10 | Claude (constructeur) | **Terminé** : studio livré sur `c10-studio` (`96f8dda`), PR #8 en brouillon (base `c9-carte-calibration`), CI verte. Jamais essayé sur une vraie vidéo | 02/12/2026, 15 h 45 |
| **C11** | **GPT (Codex)** | **En cours, J1 et J2 poussés. Reprise à J3** après confirmation d’une vidéo fixe ou arbitrage E-052. | 02/12/2026 |
| C12 | Claude (constructeur) — **rendu à Claude (contrôleur)** | **Livré sur `c12-web`, en attente de Miad** : worker (résultats web + job 'stats'), migration 0021 (vérifiée dans un Postgres en mémoire, PAS encore appliquée), section Analyse + rapport, repères en ligne. Reste : `scripts/c12-appliquer-0021.ps1` sur le PC de Miad (db push, tests RLS réels, verrou M1 = 21, préview). PR `c12-web → c10-studio` en brouillon | 02/12/2026, 21 h 30 |

## Plan C11

**Point de reprise.** D-36 en place au commit `9ccb486`. `npm run test:local` donne 7 fichiers et 44 tests réussis. La reprise hors GPU donne `120 passed, 1 deselected in 81.16s (0:01:21)`. CUDA actif sur la RTX 4070 Laptop.

- J1, `7f20ee8` : installateur Windows et bibliothèque locale, boîte de dialogue native, progression et annulation. L’installateur PowerShell a créé les deux raccourcis. Le lancement du raccourci du Bureau a affiché l’accueil dans Edge sur `127.0.0.1:48763`. Capture `docs/relais/captures/c11/01-accueil.png` (64 605 octets).
- J2, `70c23d3` : écran Le match, formats et profils de caméra, traitement de la source jusqu’en 1080p, tuiles 2 × 2. Ruff et 25 tests ciblés verts.
- `relais-check --full --sans-base` sur `70c23d3` : X1/X2 OK, X3 44 tests, X4 `126 passed, 14 warnings in 130.26s (0:02:10)`. D1 était orange à cet instant, le dernier commit portait le code. La CI GitHub sur ce SHA reste à vérifier.
- J3 : le fichier fourni dure 5 967,249705 s en 640 × 360 à 25 i/s. Le mouvement mesuré atteint 34,7 px entre 30 et 31 s. Aucune mesure calibrée sur vidéo réelle à ce stade. Le pilotage Windows a été interrompu par Échap avant validation du sélecteur. Reprendre avec un autre fichier fixe ou la décision de Claude pour un essai sous le profil Diffusion.

1. Valider l’environnement de départ, dont CUDA et les tests.
2. J1 — Réutiliser le Studio existant pour l’installateur Windows, l’accueil, la gestion locale des analyses et la progression.
3. J2 — Ajouter les formats, les profils de caméra, la détection à 1080p et les tuiles.
4. J3 — Vérifier l’installation et les deux analyses réelles sur le GPU, puis documenter les mesures et les écarts.
5. Clôturer sur `c10-studio` avec la passation, le journal, l’autocontrôle et la CI.

## Studio local (C10) — lancement

Dans `C:\dev\sunu-match`, après `git pull` sur `c10-studio` et `.\worker\.venv\Scripts\pip.exe install -e worker` :

```
.\worker\.venv\Scripts\python.exe -m eav.studio "CHEMIN\video.mp4" --venue-map data\venues\snboys.json --format 8x8
```

Sans `--venue-map`, la page de configuration demande les dimensions, le terrain loué (2 coins) et le poste. Sortie : dossier `<video>_sunu` à côté de la vidéo (`studio.json`, `player.html`, `rapport.html`, `configuration.json`, `equipes.json`). Rien n'entre dans Git (D-11).

## Point de reprise après J1

- Base et droits au commit `bd20d6e`. Migration `0020_venue_maps.sql` appliquée seule et verrouillée. Les 20 versions locales et distantes concordent. Les deux premiers tests de droits ont d’abord échoué avec PGRST205, puis réussi après migration.
- Interface et capteurs au commit `1212cf9`. Cinq tests C9 sur la base réelle et cinq tests de géométrie, de proximité GPS et de capteurs facultatifs réussis. Les relevés facultatifs utilisent la file locale et un fichier privé `segments/<match>/<recording>/sensors.json`. Les coordonnées GPS sont arrondies au millième de degré.
- Essai de navigateur local en 390 × 844 avec GPS simulé et compte synthétique supprimé après l’essai. Deux terrains et un poste enregistrés, redimensionnement vérifié en mètres, proposition GPS et choix du terrain, création d’un match privé et rappel du dernier poste au match suivant.
- CI du commit fonctionnel `1212cf9` verte, run `46859683737`. Ligne worker : `88 passed, 1 deselected in 19.19s`. PR #7 ouverte en brouillon pour déclencher la CI de chaque jalon.
- Reprendre au module de calibration et à la vidéo synthétique de J2. Aucun résultat C9 sur SN Boys et aucun parcours de préview J4 à ce stade. Les capteurs physiques du téléphone restent à vérifier. Les écarts de qualité sur SN Boys conservent leur statut.

## Plan C9 et point de reprise

1. J1 — Écrire les tests RLS sur comptes synthétiques, puis la migration 0020, la cartographie, le choix du terrain et la captation avec capteurs facultatifs.
2. J2 — Calibrer et mesurer la précision, le rappel et la reprojection sur une vidéo synthétique à vérité connue.
3. J3 — Mesurer SN Boys en local dans les bornes de D-30 et produire les extraits aux instants C8.
4. J4 — Exécuter les cinq parcours sur la préview avec des comptes de test, documenter, puis remettre la PR à Claude.

**Arbitrage avant de coder.** ADR-006 § 4a et § 8 annoncent trois repères lorsque l’initialisation automatique doute. J2 prescrit une homographie libre quand le poste est inconnu. Pour ce cas, un quatrième repère doit être obligatoire, bien réparti avec les trois autres (aucun triplet colinéaire). J4 prévoit déjà un quatrième repère possible. Avec un poste connu, garder la tâche courte si le modèle contraint permet une pose fiable.

**Contre-exemple vérifié avec OpenCV 5.1.0.** Sur des coordonnées image normalisées, les transformations (x, y) et (2x/(1+x), y/(1+x)) coïncident en (0,0), (1,0) et (0,1). Sur un terrain synthétique de largeur 60 m et de longueur 100 m, elles placent le pied (0,4 ; 0,4) en (24,00 m ; 40,00 m) et (34,29 m ; 28,57 m). Avec une séparation à x = 30 m, elles donnent deux appartenances opposées, même avec la marge de 1,5 m. `cv2.findHomography` refuse trois couples.

**Confiance (§ 4c).** Une droite peinte isolée sans extrémité identifiable peut corriger une dérive perpendiculaire à la droite. Un glissement le long de la droite conserve une erreur ligne-à-ligne nulle. Pour valider la pose complète, proposer à Claude de demander une contrainte indépendante ou une prédiction déjà fiable, puis d’utiliser les replis prévus si l’ambiguïté demeure.

## État prouvé de C8

- Migration `0019_capture_profiles.sql` appliquée et verrouillée (M1 = 19) :
  `recordings.capture_profile` (5 valeurs, la réponse de l'utilisateur) ;
  `pitch_calibrations` étendue **sans casser C7** (strategy polygon/far_line/
  none, far_line, match_side, side_lines, snap, proposed_by). Tests RLS verts
  (un joueur ne peut pas écrire ; far_line d'un point refusée ; contours C7
  lisibles ; capture_profile contraint).
- Question « Comment as-tu filmé ? » en un geste, facultative, à la captation
  comme à l'import ; proposition de stratégie sur la fiche (« Nous proposons :
  … ») ; tracé adapté (contour ordonné automatiquement — E-042 ; ligne du
  fond ordonnée de gauche à droite, limite latérale facultative) ; statuts
  honnêtes (E-041 : « En attente du moteur d'analyse » ≠ « Détection en
  cours ») ; 3 images de contrôle avec « C'est bon » / « Corriger ».
- Worker : mesures de captation (mouvement, lignes blanches, coupures, sol) →
  profil proposé ; `resolve_profile` (la réponse fait foi, contradictions de
  mouvement seulement) ; stratégies polygon/far_line/none ; ligne du fond
  raccrochée à la ligne blanche (D-23), propagée par chaînage affine,
  fausses coupures démenties par le mouvement LK ; ballon jugé sur sa
  trajectoire (E-039) ; images de contrôle par convention de chemin
  (`control-N.jpg`, pas de colonne ni de kind nouveau).
- Mesure SN Boys (locale) : ballon 32,3 % → **48,2 %** ; **snap 12,8 % et
  77,1 % d'images sans filtre — cibles E-043 non atteintes, expliquées**
  (ligne du fond hors champ la plupart du temps à ce cadrage, 64 % d'échecs
  « angle refusé » ; le filtre ne tranche qu'ancré). Tableau C6/C7/C8 et
  lecture honnête dans `docs/bench.md`.
- E2E (D-20, comptes `@seed.sunu-match.test`) : **5/5** avec captures dans
  `docs/relais/captures/c8/` — import « À la main » → proposition ligne du
  fond → tracé → re-détection → 3 images ; clip fixe sans réponse → contour
  proposé ; « Terrain fermé » → « rien à délimiter » en un geste
  (`proposed_by: auto`) ; worker arrêté → texte d'attente ; match C7 au
  contour polygon relu sans erreur. Deux défauts trouvés et corrigés par
  l'E2E : proposition « terrain fermé » contredite par un résumé antérieur à
  la réponse (la réponse fait foi, miroir de `resolve_profile`), et proxy de
  fixture en mpeg4 illisible par le navigateur (transcodé H.264 comme
  `make_proxy`).
- 84 tests worker verts (1 gpu désélectionné), 132 vitest, ruff propre.

## Plan C8 (exécuté par Kimi)

1. Migration 0019 (seule autorisée) : `capture_profile` + évolution de
   `pitch_calibrations` sans casser C7 ; tests RLS d'abord, push, `--update-lock`.
2. Interface : question de profil en un geste ; proposition « Nous proposons :
   … » ; tracé adapté par stratégie (ordre automatique) ; statuts honnêtes ;
   images de contrôle avec jugement humain. Tests vitest.
3. Worker : mesures de captation et proposition de profil ; stratégies
   polygon/far_line/none ; ligne raccrochée (D-23) avec chaînage affine et
   coupures démenties par le mouvement ; ballon par trajectoire ; images de
   contrôle JPEG. Tests pytest sans GPU.
4. Mesure SN Boys locale : tableau C6/C7/C8 dans bench.md, controle-c8.mp4 +
   3 extraits, diagnostics (far_line, coupures, dérive) versionnés en JSON.
5. Tests de bout en bout par moi (D-20) sur la préview : les 5 scénarios du
   prompt, captures < 300 Ko.
6. Autocontrôle --full vert, CI verte (ligne pytest), ECARTS E-039/E-041/
   E-042/E-043, passation, PR non fusionnée, préview c8-<sha> (jamais --prod).


## État prouvé de C7

- Migration `0018_pitch_calibrations.sql` appliquée et verrouillée (M1 = 18) :
  `expire_stale_jobs` ne marque l'enregistrement `failed` que pour un job
  `ingest` (E-034) ; `retry_analysis` relance le type échoué ; table
  `pitch_calibrations` (RLS lecture `can_read_match`, écriture `can_write_match`).
  22/22 tests RLS verts.
- Délimitation du terrain : tracé tactile sur l'image de référence (Début/
  Milieu/Fin), compensation du mouvement de caméra (LK pyramidal + ré-ancrage
  ORB toutes les 10 images échantillonnées), garde-fou d'honnêteté (polygone
  douteux → filtre désactivé sur l'image, `pitch_frames_unfiltered` dans le
  résumé). Première version sans ancrage excluant 96 % des personnes :
  diagnostiquée à l'œil sur la vidéo de contrôle et corrigée.
- ByteTrack (`trackers` 2.7.1, Apache 2.0) installé en `--no-deps` (documenté
  dans `docs/worker/LANCER-LE-WORKER.md`), testé en CI sans torch ; test
  anti-conflit opencv-python/headless. Repli association gloutonne signalé
  dans le résumé si `trackers` est absent.
- Mesure SN Boys (locale, rien n'a quitté le PC) : **41,3 % de personnes
  exclues** hors terrain, médiane 16 → 10 joueurs/image, pistes 6 087 → 3 670,
  durée médiane 4 → 6 images, confiance 0,687. **Cible E-035 (médiane ≥ 25)
  non atteinte** — dite honnêtement dans `docs/bench.md` ; la ré-identification
  d'apparence est l'objet de C8.
- E2E (D-20, comptes synthétiques `@seed.sunu-match.test`, purgés après
  essai) : import → aperçu + tuiles ; délimitation → relance detect seule ;
  coupure GPU → échec en ~150 s, aperçu conservé, « Relancer l'analyse » =
  detect seule ; coupure ingest → **correctif** (bail 3600 s jamais renouvelé
  → 300 s renouvelés toutes les 60 s) puis échec en ~5 min + relance ingest ;
  « Score non mesuré » sur un match sans vidéo. Captures dans
  `docs/relais/captures/c7/`.
- Limite d'environnement : le navigateur piloté en E2E ne décode aucun mp4
  (même le lecteur natif sur un fichier local) — la lecture vidéo et le tracé
  au doigt restent à confirmer par Miad sur son téléphone. La vidéo de test
  est synthétique (lavfi), aucune personne réelle.
- 66 tests worker verts (1 gpu désélectionné), 16 vitest, ruff propre.

## Plan C7 (reprise par Kimi)

1. Migration 0018 (seule autorisée) : `expire_stale_jobs` ne met l'enregistrement
   en `failed` que pour un job ingest ; `retry_analysis` relance le type échoué
   (detect si `proxy_uri` existe) ; table `pitch_calibrations` (recording_id
   unique, polygon jsonb ≥ 4 points normalisés 0-1, reference_ms, RLS lecture
   `can_read_match` / écriture `can_write_match`). Tests RLS d'abord, puis push,
   puis `--update-lock` (M1 = 18).
2. Interface : bouton « Délimiter le terrain » (responsables, aperçu existant),
   tracé de polygone tactile sur l'image de référence, Annuler/Valider/Effacer,
   bandeau « Terrain non délimité » sinon ; aperçu visible dès que `proxy_uri`
   existe + bandeau « détection interrompue » (E-034). Tests vitest.
3. Worker : compensation caméra (affine partielle, repli + confiance réduite),
   filtre pieds-dans-polygone (ballon : marge 5 %), ByteTrack (licence vérifiée)
   après le filtre, summary enrichi (pitch_calibrated, part exclue, durées de
   pistes), confiance plafonnée à 0,5 sans délimitation, FFmpeg silencieux +
   ligne lisible par étape (E-037). Tests pytest sans GPU.
4. Mesure SN Boys locale (D-11) : 1 image de référence, polygone excluant le
   2ᵉ terrain, `detect --pitch-polygon --reference-ms`, tableau AVANT/APRÈS
   dans bench.md (cible : durée médiane ≥ 25 images, sinon dit honnêtement),
   controle-c7.mp4 (polygone, exclus en gris, numéros stables).
5. Tests de bout en bout par moi (D-20, comptes synthétiques uniquement) sur la
   préview : import → tuiles ; délimitation → relance ; coupure GPU → aperçu
   conservé + relance detect seule ; coupure ingest → échec + relance ;
   « Score non mesuré ». Captures < 300 Ko dans docs/relais/captures/c7/.
6. Autocontrôle --full vert, CI verte (ligne pytest), ECARTS E-034/E-035/E-037/
   E-038 résolus, passation, PR non fusionnée, préview c7-aca8b02 (jamais --prod).

## État prouvé de C6

- GPU local : RTX 4070 Laptop, torch 2.11.0+cu128, `torch.cuda.is_available()` vrai.
  `nvidia-smi` échoue sur ce PC (NVML) mais CUDA fonctionne : mesure réelle à l'appui.
- `0017_detect_jobs.sql` appliquée et verrouillée (M1 = 17 migrations intactes) :
  `claim_next_job` filtrée par types, `expire_stale_jobs`, `renew_job_lease`,
  `retry_analysis`. 11 tests RLS C6 verts, aucun accès indu accordé.
- Job `detect` : enfilement automatique après chaque ingestion ; worker
  `local-gpu` (bail 180 s renouvelé toutes les 60 s) ; Parquet dans `datasets`,
  `summary.json` dans `proxies` ; échec propre au-delà de 50 Mo.
- 54 tests worker verts + 1 test « gpu » réel (désélectionné en CI) ; 8 tests
  vitest de la fiche honnête ; lint et build verts.
- Mesure locale SN Boys (rien n'a quitté le PC) : 11,7 images/s, 64,3 s GPU par
  minute de vidéo, médiane de 16 joueurs par image, ballon visible 48,2 % du
  temps, confiance 0,678 (affichée « indicatif »). Détails et projection Modal
  L4 (0,64 à 2,57 $ HT par match de 90 min) dans [docs/bench.md](../bench.md).
- **Limite connue** : les pistes se fragmentent (6 087 pistes, 4 images de durée
  médiane) — suffisant pour compter, pas pour suivre un individu. C'est C7.

## Plan C6 (reprise par Kimi)

1. GPU : `nvidia-smi` ; groupe `infer` (rfdetr figé, torch CUDA selon le pilote) ;
   preuve `torch.cuda.is_available()` ; test de licence (jamais rfdetr_plus/ultralytics).
   Pas de GPU CUDA = arrêt.
2. Migration 0017 (seule autorisée) : filtre de types dans `claim_next_job`,
   `expire_stale_jobs`, `retry_analysis`, `renew_job_lease` (bail 180 s, renouvelé
   60 s). Tests RLS d'abord, puis `db push`, puis `--update-lock` (M1 = 17).
3. Job `detect` : enfilement après ingest ; `work --provider local-gpu` ; RF-DETR
   (Base par défaut) à 10 i/s sur le proxy 720p ; `track.py` ; Parquet dans
   `datasets`, `summary.json` dans `proxies` ; échec propre > 50 Mo ; tests sans
   GPU (détecteur simulé) + marqueur `gpu` désélectionné en CI.
4. Fiche honnête (E-032) : « Score non mesuré », confiance calculée, tuiles
   Joueurs/Ballon depuis summary.json (gris < 0,7), bouton « Relancer l'analyse ».
   Tests vitest avec et sans source.
5. Mesure locale SN Boys (D-11, rien ne sort du PC) : `eav.cli detect`,
   bench.md (i/s, s GPU/min, VRAM, joueurs/image, ballon visible), extrait
   annoté 30 s local, projection Modal L4 en $ HT.
6. Autocontrôle --full vert, CI verte, LANCER-LE-WORKER (2 workers), passation,
   PR non fusionnée, préview `--alias c6-<sha>` (jamais --prod).

## Plan C5

1. Reproduire le doublon, puis préparer la migration 0016 et relier l’enfilement à l’envoi complet.
2. Ajouter le worker local et tester le succès, la limite de taille et le segment manquant.
3. Afficher l’aperçu privé et les pics selon les droits du match. Arrêter le sondage aux états terminaux.
4. Vérifier les accès et le trajet entier avec des données synthétiques. Mesurer le temps de calcul sur CPU.
5. Lancer l’autocontrôle, pousser la passation, ouvrir la PR et vérifier la prévisualisation.

## Tests de Miad sur la préview C4 (01/12, 07 h 30)
- Webcam de 2 min 30 relue en 3 segments ✓ ; import d'une vidéo lu ✓ ; « Vidéo reçue » après actualisation ✓.
- **Non testé à la main** : le refus d'un fichier de plus de 50 Mo (couvert par `tests/upload-limit.spec.ts`).

## État prouvé de C5

- Branche `c5-ingestion` depuis `main @ 26f9f96`. La passation est au dernier commit.
- `0016_local_ingestion.sql` est appliquée et verrouillée. Les quinze migrations précédentes sont intactes.
- Deux demandes concurrentes créaient deux jobs auparavant. Après la migration, une seule est acceptée.
- Trois segments synthétiques sont envoyés via TUS hors mode admin. Le worker local conclut `done` et `ready`. Le joueur aligné lit l’aperçu et les pics. Le tiers est refusé. Mesures dans `docs/bench.md`.
- La sonde des segments s’arrête après l’envoi. La sonde d’analyse s’arrête à `ready` ou `failed`.
- Lancement Windows dans [LANCER-LE-WORKER.md](../worker/LANCER-LE-WORKER.md). Les liens de la PR et de la prévisualisation sont dans le rapport C5.

## Plan C4

1. Reproduire le mélange des appartenances dans un test, puis filtrer les espaces et résoudre les noms publics.
2. Segmenter la captation à 60 secondes par défaut et garder les fichiers trop lourds dans la file locale avec un motif.
3. Ajouter la lecture des segments privés, par URL signées, pour **les responsables du match** (D-13 : `can_write_match`), et prouver les droits en base (3 comptes OUI, 3 comptes NON).
4. Mesurer la stabilité sur des paires d’images consécutives et relancer l’ingestion locale SN Boys.
5. Appliquer les correctifs npm compatibles, exécuter les contrôles, pousser la passation et suivre la prévisualisation de la PR #2.

## État PROUVÉ
| Élément | État |
|---------|------|
| `main` | `26f9f96` — sprint 2 fusionné (PR #2, D-15), point de départ C5 |
| `sprint-2-roles` | Reprise C4 à `149c856`. Dernier correctif `84e0a10`. Le commit « relais: passation cycle C4 » relève le plancher des tests et clôture le cycle |
| Phases du sprint 2 | A, B (`d396bdd`) puis C, D, E (`05d4376` à `9e9b40d`) : sur GitHub ✓ |
| Relais | fusionné dans `sprint-2-roles` (`f68a97c`) ✓ ; ordre de lecture ajouté dans `AGENTS.md` ✓ |
| Migrations | 0001 à 0015 présentes dans l’historique distant et verrouillées (verrou `26a3377`). |
| Tests | C4 : lint et build verts, 66 JS dont 63 RLS, 42 worker, aucun ignoré. Plancher statique relevé à 102 |

## Vérifications du constructeur, C4

- Test Espaces rouge avant le correctif, vert après `b8a3da6`. Appartenances filtrées et clés uniques.
- Captation de 60 s par défaut. Fichiers de plus de 50 Mo conservés dans la file locale avec leur motif.
- Lecture brute en complément du HLS. D-13 vérifiée en base sur trois comptes autorisés et trois refusés.
- SN Boys : indice de 0,269 en 9,77 s. Ancienne mesure conservée dans `docs/bench.md`.
- Audit npm et audit production à zéro alerte. Aucune migration C4.

## Vérifications du constructeur, reprise C3 v2

- D-01 : branche distante `sprint-1b-exec` supprimée, absence confirmée par `git ls-remote`.
- Les rôles du compte Google de Miad ont été vérifiés en lecture seule après l’amorçage (script `f74823a`). Les trois comptes de démonstration sont distincts et sans `super_admin`.
- La connexion par SMS est reportée selon D-02 (`f5b47d1`).
- Ingestion SN Boys terminée sans HLS. Les cinq étapes, l’indice de stabilité et les six pics sont consignés dans `docs/bench.md`.

## DÉCLARÉ, NON VÉRIFIÉ
- Le parcours caméra et le clic sur les marqueurs dans la prévisualisation C5 restent à tester par Miad. La preuve C5 est un essai API/TUS synthétique.
- La confirmation de Miad couvre sa première connexion Google. Le parcours complet de prévisualisation reste à tester, y compris la réception du lien magique.
- Les six pics sonores restent à comparer aux buts par Miad.
- Les parcours caméra de 2 min 30 et import trop volumineux restent à exercer depuis la prévisualisation.

## Décisions acquises
Voir `docs/relais/DECISIONS.md`, D-01 à D-33. **Ne pas les rediscuter.**

## Retours des tests de Miad (01/12, 01 h 45)
- Connexion Google, bandeau admin, invitation et création de match : fonctionnent.
- **Espaces** affiche des rôles et des équipes qui ne sont pas les siens → E-019.
- **Captation à la webcam** : la caméra et le chrono marchent, mais la vidéo n'est jamais relue sur la fiche → E-021 (pas de lecteur sans analyse), E-020 (segments trop lourds pour l'offre Free).

## Prochaine action
Claude contrôle la clôture C7 (CI verte sur le SHA final, préview
`https://c7-aca8b02--sunu-match.netlify.app` à l'état ready, derrière le SSO
d'équipe — D-03) puis la PR `c7-terrain-suivi → main` (non fusionnée).
**À TESTER PAR MIAD** (2 actions) : 1) regarder l'extrait annoté local
`data/out/snboys/detect-c7/controle-c7.mp4` (le 2ᵉ terrain est-il bien grisé ?
le polygone suit-il la caméra ?) ; 2) délimiter un terrain au doigt sur son
téléphone sur la préview (import → « Délimiter le terrain » → tracé → tuiles).
D-14 réserve la mise en production à un accord explicite.

## Plan C12 — état prouvé et suite (piste en ligne)

**Prouvé dans l'espace de Claude :**
- worker : 143 tests verts hors GPU (dont 9 nouveaux : fichiers web, échantillonnage 5 Hz, plafond 400 Ko, cache, job 'stats' avec correction validée, relance sans cache, repères horodatés) ;
- 0021 : les 21 migrations appliquées dans un Postgres 17 en mémoire (PGlite) avec les droits par défaut de Supabase ; 17 contrôles verts (RPC, refus du tiers et d'anon, écriture directe fermée, job 'stats' pris par local-gpu, D-31 par instant, 64 repères au plus, compatibilité 0020) ;
- web : lint, typecheck, build verts ; 53 tests JS hors base dont la PARITÉ avec le Studio local et les repères ; fiche, rapport et éditeur de repères vérifiés dans Chromium avec une base simulée et des données produites par le vrai moteur (captures `docs/relais/captures/c12/`).

**Pas encore prouvé (déclaré, non vérifié) :**
- 0021 sur la vraie base et les tests RLS réels (`tests/rls-analysis-c12.spec.ts`) ;
- un vrai job « detect » en ligne qui publie `analyse/` (le worker du PC tourne encore le code de `c10-studio`) ;
- la préview Netlify et le temps d'affichage en 3G.

**Suite :**
1. Miad : `powershell -ExecutionPolicy Bypass -File C:\dev\sunu-match-web\scripts\c12-appliquer-0021.ps1` (après `git worktree`, fait par le script lui-même depuis `C:\dev\sunu-match`).
2. Claude contrôle la sortie, puis le bout en bout réel se fait après la fusion des deux pistes (C11 puis C12), avec le worker GPU.


## 09/12/2026 — Suite de l'audit QA (Claude)

- **QA-01 (fusion)** : `main` avancé en avance rapide sur la branche de revue (`3a370d7`), sans PR (main était un ancêtre strict ; le jeton `gh` est invalide).
- **QA-09 (coût GPU)** : `dispatch-runpod` (v12, déployée) écrit enfin `jobs.gpu_seconds` (d'après `executionTime` de RunPod, en s) et `jobs.cost_cents` (centimes USD) à la fin d'une analyse, réussie ou en échec. Tarif par défaut 0,00031 $/s, réglable par le secret `SUNU_GPU_USD_PER_SECOND`. Les analyses passées restent à 0 (RunPod ne garde pas l'historique ici).
- **QA-10 (vidéos d'accueil 400)** : le bucket public `landing-media` est vide. Les 6 fichiers compressés (`demo-raw`, `demo-tracked`, `demo-follow`, `feat-raw`, `feat-tracking`, `feat-wide` en `.mp4`) sont à glisser par Miad dans Supabase > Storage > landing-media. Une fonction d'envoi temporaire a été refusée par le garde-fou ; non retentée.
- **QA-11 (année de naissance)** : décision proposée — figée une fois saisie ; correction seulement par le tuteur validé ou le super admin (à coder au prochain lot).
- **QA-05** : non assoupli, au constructeur du moteur. **QA-08** : liaison Netlify ↔ GitHub à faire par Miad.
- **Tests RLS** : en attente de l'accord de Miad sur le coût d'une branche Supabase.
- **QA-11 (suite)** : migration `0040_birth_year_figee.sql` écrite (déclencheur qui bloque toute modification de `birth_year` déjà saisie par l'utilisateur ; fonction `correct_birth_year` réservée au tuteur rattaché ou au super admin, tracée dans `audit_log`). **Non appliquée** : l'application en production a été refusée par le garde-fou ; à appliquer d'abord sur la branche de test `tests-rls`, puis en production avec l'accord de Miad. Les écrans Profil et Bienvenue affichent déjà le champ en lecture seule une fois l'année enregistrée.
- **QA-10 réglé (09/12)** : les 6 vidéos sont dans le bucket public `landing-media` (envoyées par le tableau de bord Supabase avec la session de Miad) ; les 6 adresses répondent 200.
- **QA-08 déjà réglé** : Netlify est relié à `github.com/miad385/sunu-match`, branche de production `main` (constaté dans Project configuration).
- **Base de test** : les branches Supabase exigent l'offre Pro (refus « PaymentRequired »). Alternative gratuite : un 2ᵉ projet Free `sunu-match-tests` dans l'organisation « miad bis » ; sa création par Claude a été refusée par le garde-fou → à créer par Miad.

## 09/12/2026 soir — Match de 90 min interrompu sur RunPod (#634) : diagnostic et correctifs (Claude)

**Diagnostic (journaux RunPod + base)** : vidéo panoramique de 99 min (caméra tactique, `fixed_wide`, 8 repères), 5 i/s → ~29 800 images analysées. Téléchargement 1 min ; détection 3 h 49 (13:26 → 17:15) ; suivi et statistiques tués à 17:25 par la limite de 4 h (`executionTimeout exceeded`). Rien n'était gardé : 4 h de GPU perdues (14 407 s, ~3 $ au tarif 24 Go de 0,75 $/h).
Causes : (1) ~0,46 s par image car une vue panoramique fait ~10 passages RF-DETR par image (3 bandes + tuiles + recherche du ballon) ; (2) RF-DETR tournait sans prédicteur optimisé (avertissement « Model is not optimized for inference ») ; (3) aucune reprise possible ni budget de temps ; (4) le point de reprise local était réécrit en entier toutes les 24 images.

**Correctifs** :
- worker : prédicteur RF-DETR optimisé (`model.inference(compile=False, dtype=fp16)`), vérifié sur le premier lot contre le modèle d'origine (repli automatique) ; désactivable par `SUNU_RFDETR_OPTIMIZE=0`.
- worker : budget de détection (`time_budget_s`, 3 h 30), pause propre (`DetectionPaused`), point de reprise toutes les 10 min envoyé sur R2 (`netlify/jobs/<id>/checkpoint.json.gz`, gzip) avec l'état du recalage ; reprise exacte (testée : mêmes détections qu'une passe continue).
- `dispatch-runpod` : URL de reprise, URL d'envoi valables 6 h, limite par tâche 5 h ; résultat « partiel » → reprise automatique (4 au plus, plafond 15 $ HT par analyse, secret `SUNU_MAX_JOB_COST_CENTS`) ; coût GPU cumulé sur la tâche ; refus propre du worker affiché ; tarif par défaut corrigé à 0,000208 $/s (24 Go, 0,75 $/h).
- Relance manuelle après un échec : reprend au point de reprise ; après une analyse terminée : repart de zéro.
- Ballon : ballon en l'air reconnu (saut au sol > 42 m/s ou sortie du terrain juste après le sol) ; sa position au sol devient la trace reconstruite entre départ et retombée ; trous de détection d'un ballon roulant comblés jusqu'à 4 s à vitesse plausible. Vue 2D : ballon levé dessiné avec son ombre (champ `oa`).
- Fiche du match : statut RunPod en mots simples, effacé quand la tâche n'est plus en cours, rechargement aussi sur échec et reprise.

**Reste ouvert** : la qualité de calage de cette vidéo (78 % des images recalées, géométrie douteuse sur 16 592 images) ; un vrai modèle ballon entraîné reste la piste de fond.
