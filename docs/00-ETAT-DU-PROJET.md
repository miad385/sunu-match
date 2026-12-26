# ÉTAT DU PROJET — SUNU MATCH / eAfrica Vision

**26/12/2026 (13 h 15) — Lots A & B : Nouveau Match sans doublon, Satellite Plein Écran mobile, Dashboards graphiques & Notation joueur `/10` Super Admin (`main` uniquement).** Migration `0044_player_ratings.sql` appliquée et verrouillée (`44` migrations). `NewMatch.tsx` nettoyé en 3 étapes sans doublon (terrain d’abord avec dimensions héritées, zéro `veo`) ; `SatellitePitchPicker.tsx` passe en plein écran mobile/PC (`100dvh`, zoom 20, pinch-to-zoom, poignées ajustables). `WorkspaceHome.tsx` intègre compte à rebours en direct, KPIs, graphiques SVG (`DashboardCharts.tsx`) et onglets À venir / Joués. `/profil` et `/mes-stats` affichent la note moyenne `/10`, courbe d’évolution, radar 5 axes et historique noté (`playerRating.ts`, `ratingService.ts`) ; le Super Admin règle le barème global et ajuste les notes par match (`AdminRatingsPanel.tsx`). `codex/alpha-terrain` et `worker/` laissés intacts sur `08c8c14` jusqu’après le match du 27/12.

**26/12/2026 (après-midi) — Lots 2C, 2D & 3A Sélecteur comptes joueurs, Check-in/Countdown, Carte satellite 4 coins & Suivi ballon réaliste.** Migration `0043_match_checkin_schedule_gps.sql` appliquée sur `vxhxqqcsumbnazxourqe` et verrouillée (`43` migrations). `NewMatch.tsx` passe au sélecteur de comptes membres (`Tit./Remp. A/B` + invités) avec heure de check-in ; `MatchCountdownBar.tsx` affiche compte à rebours en direct, itinéraire Google Maps et édition du match avant captation avec notifications. `SatellitePitchPicker.tsx` permet de tracer les 4 coins d’un terrain sur vue satellite HD (sur place ou à distance) avec mesure géodésique exacte, et `VenueSelect.tsx` affiche des cartes visuelles avec sous-terrains (Complet / 1/2 / 1/4) synchronisés. Côté worker (`analysis.py`, `events.py`), anti-téléportation 2 images, `despike_ball_ground`, `detect_aerial_image_arcs` et garde-fous physiques sur `detect_shots` / `detect_passes` corrigent les tirs/passes fantômes (22/22 tests Python verts). Prod et `terrain-alpha` synchronisés.

**26/12/2026 (midi) — Lots UX-A & UX-B Menus PC/Mobile, accès direct `/groupe/:id`, Wizard Captation 4 étapes & Création 3 étapes.** Barre latérale PC et menu mobile dotés d’un accès direct 1 clic à **Mes groupes & équipes** (`SN Boys` → `/groupe/:id`) + **Terrains & complexes** + bouton `+ Nouveau match`. `Record.tsx` refondu en assistant guidé **4 étapes** (Mode → Place avec schéma → Cadrage & Appairage temps réel → Enregistrement épuré & Envoi Wi-Fi auto). Création d’espace dans `Spaces.tsx` passée en **3 étapes** (Type → Identité & Logo → Code & Accès direct). Production `sunu-match.netlify.app` et alias `terrain-alpha--sunu-match.netlify.app` synchronisés.

**26/12/2026 (fin matinée) — Lot 2B Invitations poste/numéro, Convocations & Check-in visuel tenue/ballons.** Migration `0042_invitations_convocations_checkins.sql` appliquée et verrouillée (`42` migrations) : invitations d’équipe avec poste & numéro (`InviteForm.tsx`), demandes de changement poste/numéro par le joueur validées par le manager/capitaine (`Spaces.tsx`), convocations titulaires/remplaçants + répartition A/B + check-in visuel pré-match (photo tenue joueur par lui-même ou caméraman + photo des ballons dans le bucket privé `match-checkins`, sans reconnaissance faciale) dans `MatchPrepCheckinPanel.tsx` / `Match.tsx`.

**26/12/2026 (suite) — Lot 2A Groupes vs Équipes fixes, 10v10, Logos, Adversaires externes & Terrains.** Migration `0041_groups_teams_opponents_10v10.sql` appliquée et verrouillée (`41` migrations) : ajout de `10v10`, distinction Groupe (`adhoc`) vs Équipe fixe (`fixed`), gouvernance Manager ou Capitaine sans Manager (`can_manage_team`, `update_team_member_roles`), upload de logos (`team-logos`) et photos panoramiques de terrain (`venue-photos`), table `external_opponents` + `opponent_history` (nommer ou inviter un adversaire externe avec historique), et `VenueMap` avec lien Google Maps + pré-découpages 1 clic (Complet / 1/2 / 1/4).

**26/12/2026 — Lot 1 Terrain SN Boys (DSC) & APK Caméra Tecno KL4.** Migration `0040_birth_year_figee.sql` appliquée et verrouillée (`40` migrations). Base prod nettoyée des anciens tests : **Groupe SN Boys** (`adhoc`, code `750BA6`) et complexe **DSC (Dakar Sacré-Cœur)** (`14.713307, -17.462186`, 7 zones dont Demi-terrains Vert & Bleu) créés. Parcours `NewMatch` → fiche match corrigé, `Record` reprend le mode 2/3 téléphones avec appairage guidé, `WakeLock` et envoi Wi-Fi automatique, `Login` accepte le code e-mail OTP, et **Vue 2D / Heatmap** masquées en alpha via `FEATURES.pitch2dHeatmap` (ROI conservée). APK Android Caméra (`android-camera/`, `sn.sunumatch.camera`) compilé et signé v2/v3 pour les 2 Tecno KL4.

**Téléchargement de la version sonorisée.** L’action privée de téléchargement R2 vérifie après autorisation si le dossier de la capture contient `normal-avec-son.mp4`. Le lien proposé pointe vers cette copie lorsque l’objet existe. L’original reste disponible comme repli. L’association ne requiert aucune modification des captures, des résultats ou des repères.

**13/12/2026 — Alpha, lot 1A.** Les liens des analyses terminées dans la bibliothèque Studio utilisent le port d’accueil fixe. L’URL de calcul reste réservée à la configuration et au suivi de la session. La frise corrigée est relue à chaque ouverture. Le téléchargement de la vidéo normale demande au clic un nouveau lien d’attachement privé pour la source R2, ou pour le proxy Supabase des anciennes captures. Les rendus de diffusion et les exportations avec cadres relèvent du lot 1B.

**10/12/2026 — Lot 2, ballon et arbitrage vérifiés sur la RTX 4070 Laptop du PC.** Le filtre suit la position des candidats dans le repère du terrain. Une détection fixe récurrente sans contexte de jeu est écartée, tandis que l’approche d’un joueur et le mouvement observé après une frappe permettent de conserver un vrai ballon arrêté. L’identification des arbitres combine maillot, short, présence sur le terrain et déplacement. Une tenue atypique sans preuve suffisante laisse le rôle à confirmer. Les pistes d’arbitrage sont exclues des deux équipes et du calcul de porteur.

**Recette #634.** Deux extraits de la copie vidéo locale étalonnés avec la géométrie enregistrée. RF-DETR Base FP16 et ByteTrack à 5 images/s sur la RTX. Les règles avant/après ont reçu les mêmes détections GPU. Sur 1:18–1:42, le faux objet récurrent est passé de 79 à 0 sur 120 images. La piste de l’arbitre central passe de 76 images étiquetées Équipe A à zéro et reçoit le rôle `referee`. Au coup franc, sur 88:01–88:05,8, le vrai ballon arrêté passe de 5 à 25 images retenues sur 25, dont 24 détections directes après correction. Les comparatifs sont dans `C:\Users\momoj\Videos\SUNU MATCH - lot 2`. La tâche RunPod #634 est restée terminée avec une tentative. Le calcul publié et la production Netlify restent sur la version précédente du worker.

**10/12/2026 — Lot 1, lecteur et rapport vérifiés sur le PC.** Les deux vues appliquent le même seuil de 40 % pour publier la possession. Le match #634 affiche « non mesurable » avec 13,6 % du temps vidéo attribué. La vue 2D différencie les positions estimées, redessine la frise chargée après un déplacement en pause et affiche le ballon reconstruit en pointillé. Les cartes de chaleur utilisent les positions observées sur terrain recalé, filtrées par rôle, limites et doublons de détection. La discipline sans saisie apparaît comme « Arbitrage non renseigné ».

**Recette et mise en production.** Chrome sur le PC a vérifié la 2D à 1:27 et le ballon reconstruit à 1:30,2, puis les cartes du lecteur et du rapport sur les 100 tranches existantes (29 837 images). La recette a utilisé un support vidéo neutre local pour piloter le temps de lecture. Les PR #13 et #14 sont fusionnées sur `main`. La vérification dans la PWA installée a révélé que le résumé d’équipe et la carte de partage lisaient encore le pourcentage brut du manifeste. Ces vues utilisent désormais la même mesure de couverture que le lecteur et le rapport. La tâche #634 reste `done`, une tentative. Les raccourcis Bureau SUNU MATCH ouvrent le site Netlify officiel, Edge via la PWA installée et Chrome avec son profil existant. Le Studio reste accessible pour le GPU local. Le traitement des faux candidats ballon relève du lot suivant.

**10/12/2026 — Audit de fiabilité du rapport #634.** Sur 20 images échantillonnées entre 1:24 et 1:28, le candidat ballon reste dans une zone de 0,3 × 0,5 m après projection et aucun porteur n’est identifié. L’objet reste à confirmer sur la vidéo. Le manifeste publié indique 77,24 % de calibration, 43,28 % de visibilité détectée du ballon et 41,57 % de positions 2D du ballon disponibles. La possession publiée (47,7 % / 52,3 %) est calculée sur 13 min 29,8 s attribuées, soit 13,6 % de la vidéo. Le seuil de 40 % annoncé dans le calcul du rapport manque dans son implémentation Python et le dénominateur de confiance exclut les intervalles sans attribution. La vue 2D peut interpoler et la carte de chaleur agrège les positions projetées des pistes classées dans une équipe. Aucune décision disciplinaire n’est enregistrée pour ce match.

**Lots suivants proposés.** Tester le duo avec deux fichiers sources et prévoir un mode d’import explicite pour un fichier côte à côte. Réutiliser la composition et la désignation d’arbitre existantes, avec approbation des demandes de rattachement par code avant attribution d’un compte.

**10/12/2026 — Récupération du calcul RunPod #634.** Le résultat du match de 99 min 27 s a été republié depuis R2 sans soumettre un nouveau job GPU. La PWA retrouve le rapport et les 100 tranches de suivi. Le correctif `dispatch-runpod` traite l’expiration du statut, contrôle les sauvegardes et accepte le manifeste de 850 Ko de ce match. Job, capture et match sont prêts. Voir la [passation](relais/PASSATION.md#10122026--récupération-runpod-634-sans-nouveau-calcul).

**07/12/2026 (nuit++) — Correctif quad repères (0029) & Lot 4A (Rôles GB/ARB/ADT, Tracking persistant, Ballon & Synchro ±2,5 s).**
- **Validation repères (`0029_landmarks_general_quad.sql`)** : migration appliquée en base + `hasValidNonCollinearQuad` dans `src/lib/landmarks.ts` ; 5–64 repères incluant médiane/rond central passent dès qu'un quadruplet non aligné existe (D-31 intact sur 4 points dégénérés).
- **Lot 4A (Worker & Lecteur)** : `stitch_tracks` (ré-association couleur Lab + cinématique, IDs compacts `1..N`), `classify_actor_roles` (`goalkeeper` -> `#ID GB` couleur équipe, `assistant_referee` -> `#ID ADT`, `referee` -> `#ID ARB`), détection ballon panoramique multi-tuiles + filtre vitesse `<= 42 m/s`, alignement `CAP_PROP_POS_MSEC` + normalisation PTS, et curseur synchro interactif `±2500 ms` (`AnalysisSection.tsx`).
- **Tests vérifiés** : `py_compile`, `eslint`, `tsc --noEmit`, `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite), `vitest` local (`19` fichiers / `91` tests) + RLS live (`52/52` verts).
- **Prochaine étape** : Recette sur nouvelle analyse RunPod + déploiement Worker RunPod si souhaité, ou suite Phase 3 (Live Streaming Cloudflare Stream & Crédits).

**07/12/2026 (nuit+) — Calibration panoramique en 1 étape & Sous-lot 3B (Clubs, Stades Domicile & Recruteurs B2B).**
- **Calibration panoramique / fixe en 1 étape** (`c8629b3`) : `PitchCalibration.tsx` masque `Début / Milieu / Fin` sur caméra fixe / 180°, `LandmarkEditor.tsx` calcule et sauvegarde automatiquement `pitch_calibrations` + `recording_calibrations` en 1 clic (`deriveNormalizedPitchPolygon`), et `worker/src/eav/calibration.py` verrouille les repères uniques dès la frame `0` (`_static_locked`) sans dérive optique.
- **Sous-lot 3B (Clubs, Stades & Recruteurs)** : migration `0028_clubs_venues_scout.sql` appliquée en base (`update_org_club_settings`, `scout_players` opt-in adultes stricts, `my_club_match_presets`), gestion stade domicile/couleurs dans `Spaces.tsx`, pré-remplissage Club/Domicile/Extérieur dans `NewMatch.tsx` + `fieldDraft.ts`, et annuaire `/recruteurs` (`Recruiters.tsx`).
- **Tests vérifiés** : `eslint` + `tsc --noEmit` + `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite) + `vitest` local (`19` fichiers / `91` tests) + RLS live (`tests/rls.spec.ts`, `52/52` verts).
- **Prochaine étape** : Prêt pour la suite Phase 3 (Live Streaming Cloudflare Stream & Monétisation B2B / Crédits) ou recette terrain alpha.

**07/12/2026 (nuit) — Calibration panoramique / Sans-Veo & Sous-lot 3A (Profil Joueur + Rôle Arbitre).**
- **Panoramique & multi-caméras** : `src/lib/landmarks.ts` + `src/components/LandmarkEditor.tsx` supportent désormais les caméras fixes standard **et** les caméras panoramiques 180° / grand angle (projection cylindrique courbe + sélecteur `Auto` / `Panoramique / 180°` / `Normale`), sans aucune mention du concurrent « Veo » dans l'interface publique ou privée.
- **Sous-lot 3A (Profils & Arbitrage)** : migration `0027_profiles_and_referee.sql` appliquée en base (`record_referee_event`, `referee_validate_match`, `can_read_match` + `match_staff`, `my_role_level` pour invitations arbitre), page `/profil` (`src/routes/Profile.tsx`), intégration `/espaces` (`src/routes/Spaces.tsx`), et `RefereePanel` (`src/components/RefereePanel.tsx`) sur `Match.tsx`.
- **Tests vérifiés** : `eslint` + `tsc --noEmit` + `vite build` (`VITE_ENABLE_LOCAL_ADMIN=false`, zéro fuite) + `vitest` local (`18` fichiers / `90` tests) + RLS live (`tests/rls.spec.ts`, `51/51` verts).
- **Prochaine étape** : Sous-lot 3B (Clubs, Stades Domicile/Extérieur, Tournois & Recruteur B2B opt-in).

**07/12/2026 (soir) — Sous-lot 2D Diffusion TV stable, Repères Plein Écran & Vue 2D/Actions.** Diffusion TV 16:9 dotée d’une zone morte centrale + lissage prédictif ±1 s (`videoExport.ts`), éditeur de repères (`LandmarkEditor.tsx`) doté du plein écran, glisser-déplacer quand zoomé, et d’un schéma horizontal cliquable par défaut avec auto-vérification dès 4 points. Côté worker (`dispatch_c12.py`, `detect_worker.py`, `events.py`, `studio/analysis.py`), transmission `pitch_profiles -> venue_map` + `landmarks` vers RunPod pour débloquer la Vue 2D/Heatmap, filtre anti-faux-porteur sur passe rapide et seuils de tirs adaptés au format du terrain. Vérifié : **176/176** `pytest`, **87/87** `test:local`, `lint`, `typecheck`, `build` et zéro fuite admin.

**07/12/2026 (fin d’après-midi) — Sous-lot 2C Synchro tracking, Ballon/Arbitres, Mode Diffusion TV 16:9 & Téléchargements.** Horodatage réel décodé (`iter_frames_with_pts` + `CAP_PROP_POS_MSEC`) dans le worker, prédiction de vitesse sur `track_ball`, tuiles ballon RunPod élargies et détection d’outlier maillot arbitre/gardien renforcée. Côté PWA : synchronisation `requestVideoFrameCallback` + réglage fin `±800 ms` mémorisé par match, **Mode Cinéma** (plein écran universel mobile/desktop), lecture **Diffusion TV 16:9 (Follow-Cam IA)** en direct et exports locaux WebM/MP4 + JSON (`src/lib/videoExport.ts`). Vérifié : **175/175** `pytest`, **87/87** `test:local`, `lint`, `typecheck`, `build` (`VITE_ENABLE_LOCAL_ADMIN=false`) et zéro fuite admin.

**07/12/2026 (après-midi) — Sous-lot 2B Revue visuelle équipes & Tagging viral WhatsApp.** Migration `0026_player_tags_claim.sql` appliquée (`identities_insert_assisted`, `identities_delete_assisted`, RPC `tag_player_track` + `claim_match_lineup`). Front : `src/services/playerTagService.ts`, `PlayerReviewPanel.tsx` (filtres équipe, bouton `Voir ▶` avec surbrillance sur la vidéo, correction 1-clic, tagging prénom/dossard + invitation WhatsApp) et support `?code=&lineup=` dans `Join.tsx`. Vérifié : `test:local` **16 fichiers / 84 tests**, `tests/rls.spec.ts` **50/50**, `lint`, `typecheck`, `build` (`VITE_ENABLE_LOCAL_ADMIN=false`) et scan zéro fuite admin verts.

**07/12/2026 (nuit · suite) — Sous-lot 2A Parcours guidé Match & Carte WhatsApp.** Extraction `src/services/matchService.ts` + `src/hooks/useMatchData.ts`, ajout du stepper 5 étapes (`MatchStepper.tsx` + `matchProgress.ts` avec alerte `terrain < 60 %` et bouton direct `Poser 4 repères`), formulaire score rapide inline `#score-review`, et générateur local Canvas 4:5 PNG WhatsApp (`ShareMatchCard.tsx`). Suite `test:local` **15 fichiers / 80 tests**, `lint`, `typecheck`, `build` (`VITE_ENABLE_LOCAL_ADMIN=false`) et scan zéro fuite admin verts.

**07/12/2026 (nuit) — Lot 1 SaaS Alpha (Durcissement 0025 + Isolation Admin + R2 Multipart 4G).** Migration `0025_alpha_security_hardening.sql` appliquée sur `vxhxqqcsumbnazxourqe` (fermeture `profile_guardians`, révocation `anon` sur RPC, masquage mineurs `profiles_public`, `GRANT UPDATE` par colonne sur `matches`, bucket `clips` privé, verrou atomique `claim_runpod_dispatch`). Edge Functions déployées : `presign-r2-upload` (`v19`, préfixe `{matchId}/{recordingId}/` + S3 Multipart), `dispatch-runpod` (`v6`, `RUNPOD_WEBHOOK_SECRET` dédié + verrou atomique + défaut `5 fps` ADR-007), `signed-clip-url` (`v1`, ADR-005). Côté PWA : séparation stricte via `features.ts` + `useSuperAdmin.ts` + `netlify.toml` (`VITE_ENABLE_LOCAL_ADMIN=false` en prod, CSP stricte, zéro chunk Admin/RunPod dans `dist/`), `sanitizeNextPath` anti-open-redirect, S3 Multipart **8 Mo** reprenable en IndexedDB avec backoff 4G (`upload.ts`), purge de ~11 Mo de médias morts (`landing/media.ts`), et support URL Supabase Storage en entrée RunPod (`handler.py`). Suites vertes : **81/81** RLS + Edge (`rls.spec.ts`, `rls-roles.spec.ts`), **76/76** Vitest locaux, **174/174** pytest hors GPU, `eslint`, `tsc` et `vite build`.

**07/12/2026 (soir) — Parité RunPod (`10 fps` + repères + ballon), lissage 60 FPS & plein écran avec boîtes.** `dispatch-runpod` (`v5`) transmet `landmarks`, `venue_map`, `batch_size: 8`, tuiles actives et `sampleFps: 10` par défaut (`Précision RTX 10 fps` / `Éco 5 fps` dans `Match.tsx`), et accepte la relance d’analyses `done`/`failed`. `worker/runpod/engine.py` aligne `BatchedDetector` sur `SourceDetector` (bandes `panoramic_strips`, passe ballon ciblée à `<= 0.22`, `landmarks_to_frames`). Côté lecteur (`analysis.ts`, `AnalysisSection.tsx`, `player.html`), `interpolateTimelineRow` / `interpolateStudioFrame` lissent les boîtes joueurs + ballon entre frames et `#playerStage` / `stageRef` conservent le calque canvas aligné en plein écran. `LandmarkEditor.tsx` fonctionne désormais même sans terrain loué via repli sur `pitch_profiles`. Suites vertes : **69/69** Vitest, **173/173** pytest hors GPU, `eslint`, `tsc` et `vite build`. Note : vérifier sur RunPod `?tab=builds` la reconstruction de l’image Docker suite au push de `worker/runpod/engine.py`.

**07/12/2026 (après-midi · suite) — Affichage complet lecteur + radar 2D + recalage sur vidéos R2.** Extension de `presign-r2-upload` (`v18`, `action: 'get'`) et ajout de `recordingMedia.ts` pour résoudre les flux vidéo `r2://...` dans `Match.tsx`, `AnalysisSection.tsx`, `ProxyMatchVideo.tsx`, `PitchCalibration.tsx` et `LandmarkEditor.tsx` même lorsque `proxy_uri` est `null`. Tous les composants d’analyse RunPod (lecteur, boîtes IA, radar 2D, frise, statistiques, validation d’équipes, délimitation/repères) s’affichent désormais automatiquement dès publication.

**07/12/2026 (après-midi) — Preuve RunPod Serverless en production (`cs5onxw5avevo0`) & webhook autonome.** Endpoint officiel `sunu-match-netlify-alpha` (`cs5onxw5avevo0`, `miad385/sunu-match`, `codex/alpha-terrain`, `worker/runpod/Dockerfile`, `Active: 0`, `24 GB` `$0,75/h`, `CUDA >= 12.0`) déployé et relié via `RUNPOD_API_KEY` + `RUNPOD_ENDPOINT_ID` dans Supabase Secrets. Tâche réelle **`#594`** exécutée sur GPU `NVIDIA L4` (`scwzizv9a3e35n`), artefacts R2 publiés sur Supabase Storage, notification temps réel délivrée (`Analyse IA terminée`) et résultats visibles sur le match `f52efbd5...` (`17` joueurs détectés, `54 %` ballon visible, `/rapport` avec `4261` fragments). Ajout du webhook HMAC RunPod (`dispatch-runpod` v4) + auto-sondage `15 s` dans `Match.tsx`.

**07/12/2026 (matin) — Fichier sélectionné visible, RunPod Serverless branché, lanceur `sunu-studio://` & délimitation IA zoomable.** Retour visuel synchrone du fichier choisi (nom, taille, progression R2) dans `Record.tsx` et `RealMatch.tsx`. Déploiement de l’Edge Function `dispatch-runpod` (`v1`, `vxhxqqcsumbnazxourqe`) pour soumettre/suivre réellement les jobs RunPod (et signaler clairement les secrets `RUNPOD_API_KEY` / `RUNPOD_ENDPOINT_ID` manquants au lieu d’afficher un faux succès), plus enregistrement Windows du protocole `sunu-studio://open?match=<id>` (`installer-studio.ps1`, `app.py`, `home.html`, `studioLauncher.ts`) pour ouvrir le Studio local depuis `Match.tsx` / `Admin.tsx`. Refonte calibrage terrain (`setup.html`, `LandmarkEditor.tsx`, `PitchCalibration.tsx`, `calibrationView.ts`) : chronologie IA-d’abord (pré-placement automatique des 4 coins), zoom `1×–6×`, pan, poignées glissables, pastilles numérotées non superposées et légende complète. Suites vertes : **67** Vitest locaux, **172** pytest hors GPU, `eslint`, `tsc` et `vite build`. Note restante : coller `RUNPOD_API_KEY` et `RUNPOD_ENDPOINT_ID` dans les Secrets Edge Functions Supabase pour activer l’exécution GPU distante sur RunPod.

**06/12/2026 (nuit · suite 2) — Notifications temps réel, RunPod autonome & sync compte Studio PC.** Migration `0024_notifications.sql` appliquée (`notifications` + `trg_jobs_notify_finish` Realtime + politiques Storage `proxies/*/analyse/*` pour propriétaires). Cloche `NotificationBell.tsx` temps réel + alertes navigateur dans `App.tsx`. Sur Studio PC (`cloud.py`, `app.py`, `home.html`) : connexion au même compte Supabase que la PWA, liste des matchs/complexes du compte, synchronisation automatique/manuelle des résultats vers Supabase, toast Windows, suivi persistant RunPod (`runpod_job.json` sans annulation à la fermeture) et sauvegarde immédiate de `detect_checkpoint.json` toutes les 24 images ou sur interruption (`detect_worker.py`). Suites vertes : **63** Vitest locaux, **169** pytest hors GPU, `eslint`, `tsc`.

**06/12/2026 (minuit) — Quota 50 Mo levé (R2 5 Go par défaut) & navigation multi-matériel.** `r2UploadEnabled()` passe actif par défaut dans `upload-limit.ts`, et `local_worker.py` / `publish.py` basculent à `R2_MAX_FILE_BYTES = 5 Go` dès que R2 est configuré. Refonte de navigation globale via `PageHeader` (bouton `← Retour`, fil d’Ariane, action suivante) sur toutes les routes (`NewMatch`, `Record`, `Match`, `MatchReport`, `Invite`, `VenueMap`), barre mobile fixe (`App.tsx`), 4 présélections matériel en 1 clic dans `NewMatch.tsx`, vue `Importer (5 Go)` vs `Filmer en direct` adaptée au matériel et progression R2 temps réel (`sunu-upload-progress`) dans `Record.tsx` / `upload.ts`. Suites vertes : **63** Vitest locaux, **167** pytest hors GPU, `eslint`, `tsc`.

**06/12/2026 (fin de soirée) — Fiabilisation création/envoi PWA, R2 E2E & délai Studio.** `NewMatch.tsx` synchronise `await syncDraft(ready)` (avec `owner_id` de session active dans `fieldDraft.ts`) avant d’ouvrir `/filmer` et remplace `.upsert(..., { ignoreDuplicates: true })` par `.insert(...)` tolérant `23505` sur `pitch_profiles`, `matches`, `match_teams`, `match_lineups` et `recordings` (évitant le blocage RLS `42501` sous PostgreSQL). `presign-r2-upload` (`v15`) autorise `x-application-name` en CORS, corrige `can_write_match({ p_match })` et nettoie les guillemets des secrets (PUT R2 vérifié `HTTP 200`) ; `Admin.tsx` lit `tl.side.toUpperCase()`. `Record.tsx` resynchronise tout brouillon non envoyé ; `readUploadMode()` passe à `mobile` par défaut si `NetworkInformation.type` est absent et laisse **Envoyer ou reprendre maintenant** actif en ligne. Côté Studio PC : `SETUP_IDLE_SECONDS` passe à `7200` s dans `app.py` avec réveil sur `focus`/`visibilitychange` et guidage explicite si le serveur s’est arrêté dans `setup.html`. Suites vertes : **62** Vitest locaux, **166** pytest hors GPU, `eslint`, `tsc`.

**06/12/2026 (nuit · suite) — Console Admin/Rôles, création d’espaces, suppression de matchs, pause/reprise Studio & RunPod direct.** Migrations `0021`, `0022`, `0023` appliquées sur Supabase `vxhxqqcsumbnazxourqe` et verrouillées (`23` migrations). Console `Admin.tsx` modernisée (gestion des matchs/suppressions/RunPod 1 clic, création et attribution de `custom_roles` multi-portées via `admin_assign_role` / `admin_revoke_role`, sessions & audit), création d’espaces (`create_space`) dans `Spaces.tsx`, et suppression douce (`delete_my_match`) dans `Home.tsx`/`Match.tsx`/`Admin.tsx`. Côté Studio PC : pause/reprise en cours d’analyse (`/api/pause`, `/api/resume`), checkpoint `detect_checkpoint.json` toutes les 100 images pour reprise après interruption, lancement RunPod direct sans redirection externe, et raccourcis bureau réinstallés vers `C:\dev\sunu-match-accueil`. Suites vertes : **61** Vitest locaux, **166** pytest hors GPU, `eslint`, `tsc`.

**06/12/2026 (nuit) — Panoramique 4K complet, Follow-Cam ancrée ballon, radar 60 FPS & upload direct R2 5 Go.** Sur `codex/alpha-terrain` (`a7735b8`, `ff0aec5`, `da46500`), `SourceDetector` découpe les flux panoramiques en 3 bandes horizontales jusqu’à `3840 px` (`panoramic_strips`), `followcam.py` ancre le recadrage sur le ballon jusqu’à `2,5 s` d’occlusion, et la démo réelle (`demo.json`, `demo-follow.mp4`, `demo-tracked.mp4`) couvre tout le `105×68 m` (**175/175** recalées, **59** détections ballon, **26 A / 26 B / 5 autres**). Côté web : interpolation 60 FPS du radar 2D + traînée ballon (`RealMatch.tsx`, `AnalysisSection.tsx`, `player.html`), Hero Follow-Cam + plan large `object-contain`, interface responsive PC/tablette/mobile (`lg:max-w-6xl`), test rapide **5 min max (`<= 300 s`)**, upload direct Cloudflare R2 **5 Go** (`presign-r2-upload` + `r2://` dans `dispatch_c12.py`) et `/registerSW.js` non mis en cache. Suites vertes : **61** Vitest locaux, **164** pytest hors GPU, `ruff`, `lint`, `typecheck` et `build` PWA.

**06/12/2026 (soir) — Médias `/assets/*`, démo réelle `demo.json`, équipes, panoramique & vue 2D `A + B`.** Sur `codex/alpha-terrain` (`62f9151`..`80fb67b`), les médias publics passent par `/assets/*` (compatible CI sans `.mp4`), `RealMatch.tsx` consomme le jeu calibré `demo.json` (**11 A / 11 B / 4 autres**) avec essai local **1 min max**, la séparation d’équipes préserve blanc/noir sans capture par un gardien isolé, `PanoramicProjection` + Follow-Cam TV (`followcam.py`, `/api/export-tv`) couvrent le mode panoramique / 1–3 téléphones, `Admin`/`Match`/`home.html`/`setup.html` offrent le choix **Local PC RTX vs RunPod**, et la vue 2D/heatmap affiche **`A + B` simultanément** avec statistiques mesurées. Suites vertes : **60** Vitest locaux, **163** pytest hors GPU, `ruff` et `build` PWA.

**06/12/2026 (après-midi) — Refonte vitrine façon Veo, correctif SW et téléchargement 90 min `128057`.** Sur `codex/alpha-terrain` (`10822da`), la vitrine publique (`src/landing/`) a été refondue sur un système éditorial clair/stade inspiré de Veo sans double `pin` GSAP ni rendu verre « IA », avec démonstrateur interactif 4 vues (Follow-Cam IA + Avant/Après, Radar 2D, Vitesses `km/h`, Tirs/Clips `9:16`), schéma `SUNU Sync` 2–3 téléphones Android/iOS et correctif Workbox (`skipWaiting`, `clientsClaim`, `cleanupOutdatedCaches`). Suites web vertes : **58** Vitest locaux, `lint`, `typecheck`, `build`. Le match complet de 90 min SoccerTrack v2 `128057` (~`12,3 Go` vidéos 4K + GSR + actions) est téléchargé hors dépôt dans `C:\dev\soccertrack-sample`. Reste à enchaîner les lots 2–3 du plan validé (Follow-Cam FFmpeg + Shot Map / vitesse de tir + refonte App connectée `Home`/`Match` + `SUNU Sync` T2).

**06/12/2026 — Correctifs Studio (homographie/timeout/repères) et convertisseur SoccerTrack v2.** Sur `codex/alpha-terrain` (`57d0048`, `0d210a9`), la cause racine du « Failed to fetch » (`server.py` sans battement `/api/status` sur `/setup.html` + `IDLE_SECONDS = 60` dans `app.py`) et du blocage à `145,3 px` avec un `spot` mal placé (`prefer_projection_for_landmarks` + repli homographie à `2,7 px` dans `calibration.py` / `server.py`, schéma avec marge tribune 20 m + nettoyage instants incomplets dans `setup.html`) a été corrigée et vérifiée sur le brouillon réel `videoplayback_20261205-2254` (**30/30** en préflight, **100 %** sur `00:26`–`01:26`). `worker/runpod/soccertrack.py` convertit désormais les annotations GSR JSON / MOT CSV de SoccerTrack v2 en manifeste `benchmark.py`. Suites vertes : **56** Vitest locaux, **155** pytest hors GPU, `ruff` et `build` PWA verts.

**05/12/2026 (soir) — Fiabilisation recalage/ballon/hors-terrain, parité PWA et rattachement privé.** Sur `codex/alpha-terrain` (`905761d`, `3c9a930`, `ea4af9f`), le lot Codex interrompu a été finalisé et testé, puis le recalage sans `spot` (masque blanc adaptatif top-hat, similitude sur lignes, ré-ancrage ORB), l'exclusion IoU sous ByteTrack, le tuilage ballon ciblé et la continuité ballon ont été livrés. Vérifié sur extrait réel de 45 s (`videoplayback.mp4` 1080p sur RTX 4070) : **564/564** images recalées (médiane **1,37 px**), **7,72 %** hors terrain exclus (**21** joueurs/image), ballon au sol **53,4 %** (**144,94 s** GPU). Parité PWA (`AnalysisSection`, `MatchReport`) et `eav.studio.publish` ajoutés. Suites vertes : **56** Vitest locaux, **150** pytest hors GPU. Reste à relancer les 99 min complètes, exécuter la recette mobile/admin et pousser/déployer l'aperçu Netlify.

**05/12/2026 — Première analyse intégrale à cadence de suivi.** Le Studio a terminé le match de 99 min 27 s en environ 2 h 30 sur le PC. Il a produit un lecteur et un rapport. 26 images sur 74 591 sont recalées, toutes sur les deux premières secondes. Le ballon apparaît dans 31,29 % des images analysées et aucune position au sol n’est disponible. Le rapport est indicatif. Voir les mesures et les correctifs proposés dans la [passation](relais/PASSATION.md#05122026--recette-intégrale-du-studio).

**05/12/2026 — Reprise Studio et référence de version.** Le Studio sauvegarde les repères à chaque instant, permet de rouvrir une analyse interrompue en réutilisant son aperçu, et distingue chargement, détection, suivi et rapport. Le gabarit sur l’image et la progression après réouverture ont été vérifiés sur une recette de synthèse. La PWA et le Studio indiquent le commit Git. La publication privée d’un résultat Studio vers un match en ligne reste à valider. Voir la [passation](relais/PASSATION.md).

**05/12/2026 — Lecteur, terrain peint, aperçu des rôles.** Lecture, pause et suivi vérifiés dans Chrome sur une archive réelle de 35,04 s. Le Studio propose un contour si les marquages concordent, et propose des repères ou une analyse indicative sur un cadrage partiel. La console super admin affiche les rôles sur un match fictif. Voir la [passation](relais/PASSATION.md) et le [prompt de reprise Qwen](relais/PROMPT-QWEN.md).

**04/12/2026 — Alpha terrain Netlify et Studio PC.** La branche `codex/alpha-terrain` apporte création guidée, installation PWA, segments persistants et contrôle des envois, console GPU et préparation d’aperçu atomique. La [prévisualisation terrain](https://terrain-alpha--sunu-match.netlify.app) sert à la recette mobile. La [recette et le relais RunPod](adr/008-alpha-terrain-netlify-runpod.md) détaillent la file C12, les ressources dédiées, puis les étapes à valider sur un match intégral. RunPod et l’offre Club restent en attente du benchmark réel.

**Recette PC.** Un fichier tactique de 99 min 27 s a été parcouru de bout en bout en FP16 à 0,5 image/s sur la RTX 4070. Le lecteur et le rapport rendent les résultats disponibles. Les détections seules sont indicatives et le suivi individuel exige une passe plus dense avec repères de terrain.

**04/12/2026 — Prévisualisation Netlify de l’accueil PWA.** Voir la [passation](relais/PASSATION.md) et la PR #11. Le premier match complet depuis le Bureau reste le jalon de l’Alpha.


**04/12/2026 (Dakar) — Piste GPU Lovable.** Le lot `codex/runpod-serverless` ajoute RunPod Serverless, le pilote GPU local, la file asynchrone et le benchmark. RTX 4070 : essai synthétique FP16/FP32 avec ROI et tuiles réussi. SQL exercé dans PGlite et 134 tests worker réussis. Le raccordement de la route Lovable au worker, les contrôles Supabase/R2 réels et les mesures de coût du Club restent à valider. [ADR 007 et passation](adr/007-runpod-serverless-alpha-lovable.md).


**Piste en ligne, cycle C12 (branche `c12-web`).** Résultats d'analyse sur la fiche du match (lecteur, stats en direct, radar 2D, rapport, corrections d'équipe, repères en ligne). Migration 0021 écrite et vérifiée hors base, à appliquer par Miad (`scripts/c12-appliquer-0021.ps1`). Voir la [passation C12](relais/PASSATION.md#plan-c12--état-prouvé-et-suite-piste-en-ligne).

**Studio local, cycle C11.** Le mode CI local D-36, le lanceur Windows et l’écran « Le match » sont sur `c10-studio`. L’accueil Edge est vérifié. Les essais GPU sur les vidéos réelles reprennent à J3. Voir la [passation C11](relais/PASSATION.md#plan-c11).
**Dernière mise à jour** 06/12/2026 (Dakar) · **Dépôt** `miad385/sunu-match` · **Branche** `codex/alpha-terrain`

> Ce fichier détaille l’avancement. Pour reprendre un cycle, lire d’abord
> `RELAIS.md` puis `docs/relais/PASSATION.md`. Mettre cette page à jour en fin
> de session.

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
- `docs/12-roles-et-permissions.md` **validée** (décisions A–G intégrées) :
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
Le SSO d’équipe Netlify est conservé jusqu’au premier testeur extérieur (D-03).
Bundle vérifié : aucune clé service_role côté client.
`src/lib/capture.ts` et `src/lib/upload.ts` : non touchés (partie délicate).

**Sprint 2 phases C/D/E — livré côté front :**
- **Phase C (auth)** : connexion Google et lien magique par e-mail. Miad a
  configuré OAuth et confirmé sa première connexion le 01/12. La connexion
  SMS est reportée après la V1 (D-02). Voir `docs/13-authentification.md`.
- **Phase D** : `scripts/bootstrap-admin.ts` exécuté sur le compte existant.
  Rôles vérifiés en lecture seule : `super_admin`, propriétaire de SN Boys et
  du club de test, organisateur, cadreur et marqueur pour la Coupe SN Boys
  2026, manager et capitaine de SN Boys A et joueur de SN Boys Loisir.
- **Phase E** : sélecteur d'espace (`src/lib/roles.ts` + `src/routes/Spaces.tsx`)
  avec 4 tableaux de bord (joueur / équipe / organisation / compétition
  avec classement `standings`), écran Inviter (`Invite.tsx` : création de
  lien `/inviter/<jeton>` + bouton WhatsApp wa.me, liste et révocation),
  page d'acceptation (`AcceptInvite.tsx`), console admin (`Admin.tsx` :
  sessions + audit), bandeau mode admin/support (`AdminBanner.tsx`,
  rafraîchi 30 s). Navigation : Espaces · Inviter · Déconnexion.
  **Lint + build + 57/57 tests verts après ces ajouts.**

**Cycle C4** : Espaces est filtré sur le compte courant. La capture utilise
des segments de 60 s par défaut et affiche les fichiers trop volumineux dans
la file locale. La fiche relit les segments reçus pour les responsables du
match selon D-13. La lecture HLS reste prioritaire lorsqu’elle est disponible.
Le rapport C4 donne la nouvelle prévisualisation.

**Cycle C5** : la fin de l’envoi déclenche un job d’ingestion. Le worker
local publie l’aperçu MP4 et les pics pour les membres autorisés à lire
le match. L’essai synthétique a pris 8,78 s de calcul pour 2 min 10 s de
vidéo. Voir `docs/bench.md` et `docs/worker/LANCER-LE-WORKER.md`.

### Worker d'analyse — **88 tests verts** (+ 1 test « gpu » local, désélectionné en CI)
`worker/` : ingestion, géométrie, événements, rendu. **Cycle C6** : le job
`detect` tourne sur la carte NVIDIA locale (D-17, zéro dépense) — RF-DETR
Base (Apache 2.0), classes COCO brutes (1 = personne, 37 = ballon), suivi
simple, Parquet dans `datasets`, `summary.json` dans `proxies`. Prouvé sur
la vidéo SN Boys : 16 joueurs/image en médiane, ballon visible 48,2 % du
temps, 64,3 s GPU par minute de vidéo (`docs/bench.md`).
**Cycle C7 (livré, fusionné)** : délimitation du terrain au doigt
(`pitch_calibrations`, migration 0018), homographie + ré-ancrage ORB sur les
lignes, filtrage des personnes hors terrain, suivi **ByteTrack** (`trackers`
2.7.1, Apache 2.0, installé en `--no-deps` avec dépendances déclarées —
test anti-conflit OpenCV en CI), baux de travail renouvelés (ingestion et
analyse : 300 s, reprise en ~5 min après coupure du worker).
**Cycle C8 (livré, en PR)** : stratégies de délimitation par profil de
captation (D-25, migration 0019) — question « Comment as-tu filmé ? » en un
geste, proposition de stratégie mesurée par le moteur, contour ordonné
automatiquement (E-042), ligne du fond raccrochée à la ligne blanche avec
chaînage affine et fausses coupures démenties par le mouvement (D-23),
statuts honnêtes (E-041), ballon jugé sur sa trajectoire (**32,3 → 48,2 %**,
E-039), 3 images de contrôle jugées dans l'application. Mesure C8 sur la
vidéo SN Boys : snap 12,8 %, 77,1 % d'images sans filtre — **cibles E-043
non atteintes, expliquées** (ligne du fond hors champ la plupart du temps à
ce cadrage ; le filtre ne tranche qu'ancré). 5/5 tests E2E, captures dans
`docs/relais/captures/c8/`. Modal : non déployé.

### Infrastructure
| Service | État |
|---------|------|
| **GitHub** | ✅ `miad385/sunu-match` ; sprint 1b mergé (PR #1) ; branche `sprint-2-roles` active |
| **Netlify** | ✅ prévisualisation en ligne avec SSO d’équipe (D-03). |
| **Supabase** | ✅ 19 migrations dans l’historique distant et verrouillées (0019 = `capture_profile` + stratégies de délimitation), tests RLS verts. CLI v3.4.0 (`--remote`). |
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
| Décisions A–G | Voir `docs/12-roles-et-permissions.md` §5 | Validées au point d'arrêt A du sprint 2. |

---

## 3. La prochaine action, dans l'ordre

1. **Contrôle C8** : Claude vérifie la PR `c8-terrain-v2 → main` (CI verte,
   préview `c8-*` à l'état ready), puis Miad juge à l'œil :
   `data/out/snboys/detect-c8c/controle-c8.mp4` et ses 3 extraits (plus
   aucun joueur du match grisé à tort ? la ligne suit-elle la ligne
   blanche ?), puis sur son téléphone un import « À la main » jusqu'aux
   3 images de contrôle.
2. **E-035 (ouvert)** : pistes encore fragmentées (médiane 6 images) —
   la ré-identification d'apparence limitée au match est l'objet de C9 (D-24).
3. **C9 (proposé)** : équipes et ré-identification (D-24), puis statistiques
   d'équipe (possession, vue 2D) à partir des Parquet.
4. **Réglages dashboard Supabase** (manuels) : Storage → 5 Go (au passage
   Pro) ; Auth → protection mots de passe compromis, expiration OTP.
5. 🔴 Validation juridique (droit à l'image, mineurs, CDP) avant ouverture
   publique.

---

## 4. Ce qui n'a jamais été vérifié et reste à prouver

- ✅ ~~Migrations sur une vraie base~~ — prouvé (57/57 dont 33 sprint 1b).
- ✅ ~~`detect.py` et `track.py` n'ont jamais vu une image de match réel~~ —
  prouvé en C6 sur SN Boys (16 joueurs/image en médiane, ballon 48,2 %) ;
  le suivi individuel reste à stabiliser (C7).
- 🔵 La capture mobile n'a jamais tourné sur un vrai téléphone (risque iOS).
- 🔵 Miad a ouvert la prévisualisation Netlify pour sa première connexion.
  Le parcours complet et les erreurs console restent à vérifier.
- 🔵 Les invitations et le mode admin sont câblés à l'interface (phase E) ;
  les RPC `propose_score` / `validate_score` restent prouvées par tests
  d'intégration mais sans écran de saisie de score.
- 🟡 Les seuils des règles d'événements sont des hypothèses raisonnées.
- 🔴 Aucune validation juridique. **Obligatoire avant mise en ligne publique.**
