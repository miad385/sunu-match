<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 2 — PRD : CAHIER DES CHARGES PRODUIT (module `08`)

## 2.1 Les 11 parcours utilisateurs à couvrir

| # | Parcours | Déclencheur | Résultat attendu |
|---|----------|-------------|------------------|
| P1 | **Créer un match en 60 secondes** | « On joue dans 10 minutes » | Match créé, format choisi, QR code affiché pour que les joueurs se rattachent |
| P2 | **Filmer depuis l'application** | Bouton « Filmer » | Enregistrement par segments de 5 min, upload progressif, résistant à la coupure réseau |
| P3 | **Uploader une vidéo existante** | Vidéo dans la galerie, ou export d'une caméra Veo/GoPro | Upload reprenable, détection auto de la durée/résolution |
| P4 | **Composer les équipes** | Avant ou après le match | Équipe fixe réutilisée, ou équipe du jour composée en 30 s ; invités autorisés sans compte |
| P5 | **Rattacher les joueurs à leur dossard** | Après l'analyse | Écran « qui est le n°7 ? » : 3 tapes et le reste se propage |
| P6 | **Consulter le match** | Notification « ton match est prêt » | Score, timeline d'événements, radar 2D, heatmaps, possession, vidéo synchronisée |
| P7 | **Récupérer ses clips** | Fiche joueur | Clips persos en 16:9 et 9:16, prêts pour WhatsApp/TikTok, avec habillage |
| P8 | **Diffuser en direct** | Avant le coup d'envoi | Lien public, score et stats live, chat/réactions, latence sous la seconde |
| P9 | **Piloter une compétition** | Rôle organisateur | Calendrier, classement auto, pages équipes, diffusion, branding, sponsors |
| P10 | **Analyser comme un coach** | Rôle coach/pro | Multi-caméra, annotations, comparaisons de matchs, export CSV/JSON, API |
| P11 | **Gérer ses données** | Paramètres | Consentements, floutage, suppression, export personnel |

## 2.2 Modèle de domaine — les 6 décisions structurantes

Ce modèle est **le cœur du projet**. Si Kimi se trompe ici, tout le reste est à refaire.

1. **Un match a des *compositions*, pas des *clubs*.** `match_lineups` lie un match, un côté (A/B) et un joueur — qui peut être un compte, ou un simple invité nommé. Une équipe « fixe » n'est qu'un modèle pré-rempli qui accélère la saisie.
2. **Un match a N *enregistrements*.** Un téléphone, deux téléphones, une caméra Veo, un drone : chaque source est un `recording` avec sa position, sa focale et son **décalage temporel** (`offset_ms`) par rapport à l'horloge du match.
3. **Un enregistrement a N *segments*.** C'est ce qui rend la capture mobile fiable : on enregistre par tranches de 5 minutes, chaque tranche part en upload dès qu'elle est fermée. Si le téléphone meurt à la 70ᵉ minute, on garde 70 minutes.
4. **La géométrie est une donnée** (`pitch_profiles`) : longueur, largeur, surface, type de marquage (terrain complet / demi-terrain / petit camp / sans marquage), dimensions de but. Toutes les statistiques spatiales sont exprimées en **mètres**, jamais en pixels.
5. **Le tracking brut ne vit pas dans Postgres.** 22 joueurs × 27 000 frames = ~600 000 points par match. On écrit les trajectoires en **Parquet** dans l'object storage, et Postgres ne garde que les **agrégats** (`player_match_stats`), les **événements** et les **segments de possession**. Sans cette règle, la base est morte au 500ᵉ match.
6. **Tout est multi-sport dès le schéma.** `sport` + `pipeline_profile` : le football est le premier profil, mais le basket, le handball et — c'est pertinent pour ton écosystème FESSEDA — **eFootball / jeu vidéo** (lecture du HUD à l'écran, score, buts, possession) ne demanderont pas une migration, juste un nouveau profil de pipeline.

## 2.3 Matrice de capacités par palier matériel (la promesse « aucun détail perdu »)

C'est le tableau à afficher dans l'application, honnêtement, pour que l'utilisateur sache ce qu'il obtient.

| | **T0 — Téléphone à la main** | **T1 — Téléphone sur trépied** | **T2 — Deux téléphones** | **T3 — Caméra panoramique (Veo/Pixellot) ou position haute** | **T4 — Multi-caméra calibrée** |
|---|---|---|---|---|---|
| Position | n'importe où, bougée | fixe, bord de touche, ~2 m | 2 côtés ou 2 buts | hauteur 4 à 6 m, 180° | 2 à 4 cams fixes synchronisées |
| Score, buts, temps de jeu | ✅ | ✅ | ✅ | ✅ | ✅ |
| Clips et montage auto | ✅ | ✅ | ✅ | ✅ | ✅ |
| Détection des joueurs | partielle (hors champ) | ✅ | ✅ | ✅ | ✅ |
| Suivi d'identité (dossards) | faible | moyen | bon | bon | excellent |
| Vue radar 2D | ⚠️ approximative | ✅ | ✅ | ✅ | ✅ |
| Heatmap, distance, vitesse | ⚠️ indicatif | ✅ (±10 %) 🟡 | ✅ (±7 %) 🟡 | ✅ (±5 %) 🟡 | ✅ (±3 %) 🟡 |
| Possession, passes, tirs | ⚠️ partiel | ✅ | ✅ | ✅ | ✅ |
| xG, réseau de passes, formation | ❌ | ⚠️ | ✅ | ✅ | ✅ |
| Hors-jeu indicatif | ❌ | ❌ | ⚠️ | ⚠️ | ✅ (indicatif, jamais arbitral) |
| Rejeu 3D | ❌ | ❌ | ⚠️ | ⚠️ | ✅ |
| **Confiance globale affichée** | 40-60 % | 70-80 % | 80-88 % | 85-92 % | 92-97 % |

**Règle d'affichage, à coder dans le composant de stats :** toute valeur dont la confiance est inférieure à 0,7 s'affiche en gris avec la mention « indicatif » et un lien « améliorer » qui explique quoi changer (monter le téléphone, le poser, ajouter un deuxième appareil). **Ce lien est le moteur de montée en gamme du produit.**

## 2.4 Catalogue des statistiques à produire

**Par joueur :** minutes jouées · distance parcourue (m) · nombre de sprints · vitesse de pointe (km/h) · touches de balle · passes tentées/réussies · passes clés · tirs / tirs cadrés / buts · duels gagnés · interceptions · tacles · fautes · possession individuelle (s) · zone d'influence (heatmap) · position moyenne · carte « joueur du match » (note composite transparente, formule documentée).

**Par équipe :** possession (%) · nombre de passes et précision · réseau de passes · formation moyenne détectée · tirs, xG 🟡 (modèle simple distance+angle, assumé comme approximatif) · corners, touches, hors-jeux indicatifs · hauteur du bloc · largeur et profondeur de l'équipe · centre de gravité · séquences de plus de 5 passes.

**Par match :** timeline complète d'événements horodatés · chronologie du score · temps fort/temps faible (intensité par tranche de 5 min) · carte des tirs · temps de jeu effectif.

**Par compétition :** classement auto · buteurs · passeurs · cartons · statistiques cumulées · meilleurs clips de la journée.

## 2.5 Découpage V1 / V2 / V3 (MoSCoW)

**V1 — « Le match existe » (8 semaines, c'est ce que construisent les sprints de la Partie 4)**
- *Must* : auth par téléphone/OTP ; création de match (tous formats de 1v1 à 11v11) ; capture dans la PWA par segments + upload reprenable ; upload de fichier existant ; worker d'analyse (détection, suivi, terrain, équipes, ballon, buts, possession, passes, tirs) ; écran de rattachement des dossards ; page match (vidéo + timeline + radar 2D + heatmaps + stats) ; fiche joueur ; montage auto (temps forts 3-5 min + clips par but) ; partage public par lien et export 9:16 ; crédits et paliers d'offres ; consentements et floutage ; PWA installable + mode hors-ligne pour la capture.
- *Should* : live simple (diffusion + score manuel) ; page compétition basique.
- *Could* : commentaire IA en voix off.
- *Won't (V1)* : multi-caméra fusionnée, 3D, API publique, hors-jeu.

**V2 — « L'analyse sérieuse » (+8 semaines)** : multi-caméra avec synchronisation audio automatique ; action spotting par modèle temporel (12 classes type SoccerNet) ; xG et réseau de passes ; live avec stats temps réel ; annotations coach ; exports CSV/JSON ; intégration des vidéos de caméra Veo ; régie sponsors pour les compétitions ; commentaire IA multilingue (français, wolof) 🟡.

**V3 — « La plateforme »** : API publique et webhooks ; rejeu 3D par estimation de profondeur monoculaire ; marketplace de scouting ; autres sports (basket, handball) ; **profil eFootball/esport** (lecture du HUD, branchement sur eachampionship) ; modèles affinés sur le jeu de données local.

## 2.6 Critères d'acceptation de la V1 (Definition of Done produit)

La V1 est livrable si, et seulement si, sur **5 matchs réels filmés par 3 personnes différentes avec 3 téléphones différents** :

1. ✅ 5/5 vidéos sont uploadées sans perte, dont au moins une avec coupure réseau volontaire pendant l'upload.
2. ✅ 5/5 matchs produisent une page match consultable en moins de **30 minutes** après la fin de l'upload.
3. ✅ Le score détecté automatiquement est correct sur **4/5 matchs** (le 5ᵉ corrigible en 2 tapes).
4. ✅ Au moins **80 % des buts** sont détectés et transformés en clip partageable. 🟡
5. ✅ Le rattachement des 22 joueurs à leur dossard prend moins de **3 minutes** d'intervention humaine.
6. ✅ La possession automatique est à **±8 points** d'un comptage manuel de référence. 🟡
7. ✅ La PWA s'installe et fonctionne sur Android (Chrome) **et** iOS (Safari), capture incluse.
8. ✅ Un match complet coûte moins de **0,35 $ HT** de ressources cloud (mesuré, pas estimé).
9. ✅ Aucune donnée d'un match privé n'est accessible sans autorisation (test de pénétration RLS automatisé).
10. ✅ Le parcours de consentement est en place et le floutage fonctionne sur demande.

---
