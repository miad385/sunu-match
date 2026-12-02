# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur

> Écrit par Claude. Il remplace le précédent. C9 s'arrête à J2 validé plus une
> partie de J3 (E-049) ; la suite de C9 (écran des repères, bout en bout) est
> reprise dans C10, sous la forme guidée de D-32.

```
RELAIS SUNU MATCH — CYCLE C10 « STUDIO D'ANALYSE LOCAL + CONFIGURATION GUIDÉE »

Tu es le CONSTRUCTEUR. Claude dirige et contrôle sur GitHub, Miad décide et
juge à l'œil. Lis d'abord : RELAIS.md, AGENTS.md, ADR-006 avec son amendement 1,
puis DECISIONS.md jusqu'à D-33, et ECARTS.md (E-035, E-047, E-049).
Dossier : C:\dev\sunu-match.
Branche : c10-studio, créée à partir de origin/c9-carte-calibration, dont le
dernier commit attendu est « relais: D-32, D-33 + prompt C10 ».

══ OBJECTIF ══
Un outil local qui MONTRE ce que la plateforme est censée faire, sur une vraie
vidéo, sans rien envoyer (D-11, D-33) :
  python -m eav.studio "C:\chemin\video.mp4" [--venue-map carte.json]
                       [--format 8x8] [--out dossier]
Il fait, dans l'ordre :
1. préparation : il crée un aperçu (proxy) si nécessaire, avec run_ingest et
   sans HLS ;
2. configuration guidée (D-32) : il ouvre le navigateur sur une page locale ;
3. analyse : détection, recalage, appartenance, suivi ; puis équipes et
   statistiques ;
4. lecteur : la vidéo avec ses surimpressions et les stats en temps réel ;
5. rapport : un HTML imprimable en PDF.

══ J1 — CONFIGURATION GUIDÉE (page locale, JavaScript sans dépendance) ══
- Serveur local minimal : http.server de Python, lié à 127.0.0.1 seulement.
  Il sert les pages du dossier de sortie et reçoit les réponses du
  formulaire.
- Étape 1 : « Comment as-tu filmé ? ». Le plan fixe et surélevé est
  RECOMMANDÉ, avec une phrase sur pourquoi. Ensuite, le format du match.
- Étape 2 : la carte du complexe. On charge un .json existant
  (data/venues/*.json), ou on saisit les dimensions et le terrain loué sur un
  schéma (réutilise la logique du schéma de J1 de C9 si elle s'y prête).
- Étape 3 : le poste de caméra, en touchant le schéma.
- Étape 4 : les REPÈRES (D-31) sur une image de la vidéo, au choix début,
  milieu ou fin.
  - Les repères proposés viennent des points remarquables du gabarit (coins de
    surface, intersections avec la ligne médiane, point de penalty, coins).
  - Le repère est surligné sur le schéma, puis l'utilisateur le touche sur
    l'image.
  - 3 repères si le poste est connu, 4 sinon, et jamais 3 alignés.
  - Aperçu immédiat : le gabarit projeté est dessiné sur l'image. Boutons
    « C'est bon » et « Recommencer ».
- Le tout est enregistré dans <out>/configuration.json, puis l'analyse est
  lancée avec --landmarks et --venue-map.

══ J2 — ANALYSE ET STATISTIQUES (worker, réutiliser l'existant) ══
- Détection : run_detect existant (GPU local), avec la carte et les repères.
- Équipes (premier niveau de D-22) :
  - couleur du torse (HSV, la tête exclue : AUCUNE reconnaissance faciale) ;
  - regroupement en 2 équipes plus « autres » (arbitre, gardiens), sur les
    membres du match seulement ;
  - confiance par piste.
  La page du lecteur permet de corriger une piste (A, B ou autres) d'un clic.
  La correction est enregistrée, puis les statistiques sont recalculées.
- Positions au sol en mètres (calibration) → movement_stats (distance,
  vitesse, sprints), carrier_series, possession_segments, possession_share,
  detect_passes, detect_shots, xg_simple, detect_goals.
- Ces fonctions viennent de events.py et geometry.py : n'en réécris pas la
  logique, branche-les.
- AUCUN chiffre sans sa confiance et sa source. Si la calibration couvre moins
  de 60 % du temps, ou si les pistes sont trop courtes (E-035), le chiffre est
  affiché « indicatif » ; s'il n'est pas mesurable, il est affiché « non
  mesurable ». C'est le principe n° 1 : mieux vaut « indicatif » qu'un
  chiffre faux présenté comme sûr.
- Sortie : <out>/studio.json. Il contient, image par image, les boîtes, le
  ballon, l'appartenance, l'équipe, les positions en mètres, puis les
  événements horodatés, les statistiques par équipe et par piste, et les
  cartes de chaleur (grilles).

══ J3 — LECTEUR (studio.html, JavaScript sans dépendance externe) ══
- <video> sur la vidéo locale (le proxy MP4 H.264) et un <canvas> superposé :
  - boîtes vertes (équipe A) et bleues (équipe B), « autres » en jaune, hors
    match en gris ;
  - le ballon ;
  - le terrain loué et le gabarit projeté (activables) ;
  - une étiquette par piste.
- Panneau de statistiques EN TEMPS RÉEL, cumulées jusqu'à l'instant lu :
  score, possession, passes, tirs, distance par équipe. Elles se mettent à
  jour pendant la lecture.
- Vue 2D synchronisée : le terrain loué vu de dessus, avec les points des
  joueurs et du ballon, comme une caméra tactique.
- Frise des événements, cliquable : passes, tirs, buts, pics sonores.
- Cartes de chaleur par équipe et par piste, activables.
- Tout fonctionne hors ligne ; aucune bibliothèque chargée depuis Internet.

══ J4 — RAPPORT (rapport.html, imprimable en PDF depuis le navigateur) ══
- Résumé du match, profil de captation et QUALITÉ DES DONNÉES (part calibrée,
  longueur des pistes, confiance) en tête : on dit ce qu'on sait et ce qu'on
  ne sait pas.
- Statistiques par équipe, puis par piste-joueur. Les noms sont saisissables
  dans le lecteur ; aucune identité n'est gardée d'un match à l'autre.
- Cartes de chaleur (PNG intégrés), vue 2D de moments clés, liste des
  événements avec horodatage et confiance.
- Facultatif : un résumé vidéo des temps forts, avec build_reel (render.py),
  en local.

══ TESTS ET PREUVES ══
- pytest : regroupement en équipes sur des couleurs synthétiques ; calcul des
  statistiques sur des pistes synthétiques à vérité connue ; studio.json
  valide ; le serveur n'écoute que sur 127.0.0.1.
- Tests du JavaScript : logique de cumul des statistiques à l'instant t, et
  ordre des repères. Utilise vitest, qui est déjà dans le dépôt.
- Essai réel, en local seulement : la vidéo SN Boys (data\out\snboys\proxy.mp4)
  avec la carte data\venues\snboys.json, et 3 repères posés par Miad.
  Captures du lecteur et du rapport dans docs/relais/captures/c10/ (PNG de
  moins de 300 Ko). Elles ne doivent montrer AUCUN visage lisible : floute ou
  recadre.
- relais-check --full vert, CI verte, passation, puis PR c10-studio → main,
  NON fusionnée.

══ INTERDITS ET POINTS D'ARRÊT ══
- Rien n'est envoyé sur la plateforme ni sur Internet.
- Aucune vidéo dans Git.
- Aucune reconnaissance faciale.
- Licences MIT, Apache ou BSD seulement.
- Aucune migration dans ce cycle.
- Jamais --prod.
- Ne télécharge aucune vidéo de YouTube, ni d'une diffusion protégée par des
  droits.
- Points d'arrêt habituels de RELAIS.md.

══ RAPPORT (pour Claude, via Miad) ══
Format MODELE-RAPPORT.md, avec les chiffres recopiés depuis les fichiers.
« À TESTER PAR MIAD », 2 actions au plus :
1. lancer le studio sur SN Boys, poser les 3 repères ;
2. regarder le lecteur et le rapport.
```
