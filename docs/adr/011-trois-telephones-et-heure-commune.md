# ADR 011 — 2 ou 3 téléphones, heure commune et vue préparée avant l'analyse

Date : 23/12/2026 · Statut : accepté, à valider sur le terrain (complète l'ADR 010)

## Contexte
Test de Miad sur un mini-terrain grillagé : aucun recul possible, deux téléphones n'ont pas tout
filmé. Trois causes trouvées : l'application ouvrait l'objectif principal (1×, ~65°) alors que le
calculateur supposait le 0,5× (~100°) ; l'analyse ne recevait que les 30 premières secondes d'une
capture faite dans l'application ; l'assembleur d'OpenCV donnait un résultat différent à chaque
exécution et échouait parfois avec peu de zone commune.

## Décision
1. **Places** : `recordings.device_label` = `duo:1..2` ou `trio:1..3` (gauche → droite), suffixe
   `:sync` si l'heure vient de l'horloge commune. Aucune migration.
2. **Heure commune** : le téléphone 1 fait référence ; écart mesuré par aller-retour (meilleur RTT)
   sur le canal temps réel. Départ programmé 4 s plus tard. Le son affine le calage (±1,5 s) ; sans
   réseau, il fait tout le travail. Remplace le choix « pas d'horloge partagée » de l'ADR 010.
3. **Segments** : chaque segment garde son heure (`worker/src/eav/timeline.py`) ; un trou est
   comblé, jamais refermé, donc aucune dérive. Un seul téléphone : réunion en `match.mp4`.
4. **Géométrie** : `rig_geometry.py` (SIFT sur plusieurs instants, focale commune, ajustement
   robuste) remplace `cv2.Stitcher`. Résultat identique à chaque calcul.
5. **Deux tâches** : la première réunit les vidéos (`panorama.mp4`), la seconde analyse. Les
   repères se posent donc sur la vraie vue. La tâche préparée est `cancelled` avec un message.
6. **Courbure connue** : la vue porte son modèle (étiquette du MP4 et `jobs.payload.view`) ; la
   projection au sol est exacte au-delà de 90° (`panoramic_known`, `fitKnownPanorama`).

## Conséquences
- Mesuré sur scène de synthèse : 1 cm d'erreur médiane en conditions idéales ; 10 à 50 cm avec
  objectifs écartés de 12 cm, téléphones penchés et pelouse unie. **Pas encore mesuré sur un vrai match.**
- Objectifs à moins de 12 cm les uns des autres : au-delà, les joueurs proches se dédoublent.
- Réunion : ~10 images/s sur 2 cœurs ; l'encodage passe sur la carte graphique si elle le permet.
- iPhone : capture dans l'app à l'essai seulement ; l'app Caméra + import reste la voie sûre.
