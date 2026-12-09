# ADR 010 — Mode « 2 téléphones » : panoramique assemblé par SUNU MATCH

Date : 08/12/2026 · Statut : accepté (moteur prouvé sur vidéos réelles, intégration app à suivre)

## Contexte
Un seul téléphone ne couvre pas un terrain entier. Veo Go assemble deux iPhone posés sur
un support dédié, avec un abonnement et des iPhone compatibles. Nos clients filment avec
les téléphones qu'ils ont : modèles, résolutions, cadences et orientations différents,
démarrage non simultané. Test de Miad (08/12) : iPhone XS Max 4K 60 i/s retourné à 180°
+ second téléphone 1024×576 30 i/s, 0,73 s d'écart au démarrage.

## Options
1. Support et application dédiés qui démarrent les deux téléphones ensemble (modèle Veo).
2. Assemblage a posteriori de deux vidéos quelconques, sans matériel ni synchro manuelle.
3. Service d'assemblage tiers (coût, données hors de notre contrôle).

## Décision
Option 2, en local, avec `worker/src/eav/stitch.py` (OpenCV Apache 2.0 + ffmpeg) :
- synchro par corrélation des enveloppes audio, avec confiance ;
- calibration sur plusieurs instants synchronisés : SIFT, ajustement de faisceaux
  (focale + rotation par téléphone), projection cylindrique, ordre gauche/droite détecté ;
- rendu par tables précalculées : gains d'exposition, couture fixe de moindre différence
  (programmation dynamique, pas de scintillement), fondu de 48 px, recadrage sans bord noir ;
- version suivie 16:9 : activité (soustraction de fond) → médiane → lissage gaussien +
  vitesse bornée aller-retour ; l'IA ballon prend le relais via l'analyse complète.
Le panoramique est ensuite une vidéo « caméra fixe » ordinaire pour toute la chaîne.

## Conséquences
- Aucun support propriétaire ni modèle de téléphone imposé ; consigne : 10–15 % d'image
  commune, téléphones fixes, en hauteur.
- Mesuré sur le PC de Miad (CPU) : calibration 6 s, rendu 1682×524 ≈ 14 i/s. Pour 90 min
  en 4K, porter le remap dans ffmpeg (filtre `remap`) ou sur GPU avant production.
- À faire : téléversement de deux vidéos dans « Nouveau match », tâche `stitch` dans le
  worker RunPod, affichage des confiances (synchro, recouvrement), recalibration si un
  téléphone bouge (contrôle périodique des points communs).

## Complément (09/12/2026) — lots 7A à 7C

- **Placement** : `src/lib/placement.ts` porte le modèle sténopé de l'étude (`docs/etudes/placement_2_telephones*.py`), vérifié par tests contre ses résultats. Page `/materiel` et assistant de cadrage de l'écran « Filmer » (cible d'inclinaison, niveau à bulle, repères).
- **Appairage** : pas de jumelage radio ni d'horloge partagée (choix différent des systèmes à boîtier) : chaque téléphone rejoint le même match et choisit sa moitié (`duo:1` / `duo:2`) ; la synchro se fait après coup. L'app peut émettre un **signal de synchro** (3 bips 2 kHz + flashs, période 0,5 s) : `motion.find_beeps` le retrouve dans chaque piste ; la corrélation du bruit ambiant affine si elle concorde, sinon le bip fait foi.
- **Mouvement** : `motion.MotionWatch` contrôle chaque téléphone toutes les 2 s (ORB + RANSAC sur le décor fixe, image d'analyse 480 px). Au-delà de 0,4 % de largeur de déplacement, l'image est recalée vers la référence par homographie avant l'assemblage ; retour en place et perte de repères sont journalisés (`panorama.motion` dans le rapport).
