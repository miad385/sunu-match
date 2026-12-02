# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (GPT ou Kimi)

> Écrit par Claude. Il fonctionne avec n'importe quel constructeur qui a accès au
> dossier du projet. Il remplace le précédent à chaque cycle.

```
RELAIS SUNU MATCH — CYCLE C9 « CARTE DU TERRAIN ET CALIBRATION » — reprise par Kimi à J2

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, écrit les prompts et
contrôle sur GitHub. Miad décide et juge à l'œil. Tu exécutes toi-même les
tests de bout en bout (D-20). Ce cycle est LE cœur de la plateforme : prends
le temps de bien faire, et mesure tout.

══ REPRISE PAR KIMI À J2 (02/12, 10 h 45) — À LIRE EN PREMIER ══
GPT a livré le jalon J1 (commits bd20d6e, 1212cf9 et 63d10e2), contrôlé et
validé par Claude :
- migration 0020_venue_maps.sql appliquée et verrouillée (M1 = 20) ;
- tables venue_fields, venue_pitches, venue_camera_spots et
  recording_calibrations, avec la fonction save_venue_map ;
- écran de cartographie, choix du terrain loué et du poste, sensors.json ;
- D-31 appliquée en base.
GPT a épuisé son crédit. TOI, Kimi, tu reprends EXACTEMENT au jalon J2, puis
J3, puis J4. Ne refais pas J1. AUCUNE nouvelle migration : 0020 est
verrouillée, et toute modification de schéma est un point d'arrêt.
Démarrage :
- dernier commit attendu sur origin/c9-carte-calibration :
  « relais: contrôle J1 + reprise Kimi à J2 » ;
- la PR #7 est en brouillon : laisse-la en brouillon jusqu'à la passation
  finale, puis passe-la en « prête pour relecture », SANS la fusionner.
Lis la passation de GPT : PASSATION.md, section « Point de reprise après
J1 ».
Rappels :
- un jalon fini, poussé, avec la CI verte et une ligne dans JOURNAL.md, avant
  de passer au suivant ;
- si ta limite approche, finis le jalon en cours et écris la passation.

══ ARBITRAGE DU 02/12, 09 h 50 (à lire en premier si tu reprends) ══
Ton arrêt avant J1 était juste. E-048 est tranché par D-31, inscrit comme
amendement 1 d'ADR-006 :
- poste inconnu : 4 repères obligatoires ;
- poste connu : 3 repères, puis vérification ; un 4ᵉ si la pose est douteuse ;
- une seule ligne visible : correction perpendiculaire seulement.
Partout où ce prompt dit « 3 repères », applique cette règle.
Reprise : sur c9-carte-calibration, dernier commit attendu « relais: D-31 +
reprise C9 », au jalon J1.

══ CONTEXTE EN 12 LIGNES ══
SUNU MATCH : PWA d'analyse de matchs de foot amateur, pour le Sénégal et
l'Afrique de l'Ouest.
Stack : React et TypeScript, Supabase (RLS), worker Python 3.12 sur le GPU
local (RTX 4070 Laptop), Netlify.
Dossier : C:\dev\sunu-match. Lis RELAIS.md : les règles du relais y sont, et
la hiérarchie de la vérité est Git poussé > commandes > documents.
Fusionné dans main, de C2 à C8 :
- captation et import, ingestion automatique ;
- détection RF-DETR, suivi ByteTrack ;
- profils de captation ;
- images de contrôle, statuts honnêtes.
L'ÉCHEC À RÉGLER (E-038, E-043, E-044, E-047) : sur la vidéo SN Boys, des
joueurs du match sont grisés à tort et des joueurs d'un AUTRE match sont
comptés.
La cause, établie par le schéma de Miad sur une vue satellite :
- le match se joue sur UN QUART d'un grand terrain de 11 contre 11 ;
- les lignes peintes visibles sont celles du GRAND terrain ;
- la limite entre ce match et le voisin n'est peinte NULLE PART ;
- le caméraman reste presque toujours au même endroit, sur la ligne de
  touche, et pivote.
C'est le cas ORDINAIRE des terrains de location. Aucune règle « dans
l'image » ne peut le régler.

══ LA SPÉCIFICATION : docs/adr/006-appartenance-au-match-carte-et-calibration.md ══
Lis-la EN ENTIER avant tout. Elle fait foi, avec D-26, D-27 et D-28.
En une phrase : on décrit UNE FOIS le complexe en mètres :
- le grand terrain et ses lignes peintes ;
- les terrains de location ;
- les postes de caméra.
Puis chaque vidéo est recalée sur cette carte. Les pieds de chaque joueur
deviennent une position au sol, et l'appartenance au match devient de la
géométrie.
HORS PÉRIMÈTRE C9 : les équipes, les photos des joueurs et l'identité
(ADR-006 § 7, c'est C10) ; la réservation (ADR-003) ; la production.

══ ORGANISATION EN JALONS (important si tu atteins ta limite) ══
C9 se fait en 4 jalons, dans l'ordre. À la fin de CHAQUE jalon :
- commits poussés ;
- CI verte ;
- une ligne dans JOURNAL.md.
Si ta limite approche, termine le jalon en cours, puis écris une passation
propre et ARRÊTE-TOI : un jalon fini vaut mieux que quatre à moitié faits.
- J1 : base de données et interface de cartographie (sans calibration).
- J2 : calibration et appartenance dans le worker, validées sur une vidéo
  SYNTHÉTIQUE dont on connaît la vérité.
- J3 : mesure sur SN Boys, puis les extraits de contrôle pour Miad.
- J4 : tests de bout en bout sur la préview, puis la clôture.

══ ÉTAPE 0 — DÉMARRAGE STANDARD ══
1. git fetch origin. Dernier commit de origin/main attendu :
   « relais: ADR-006 + prompt C9 », écrit par Claude. Sinon : ARRÊTE-TOI.
2. git checkout main, git pull --ff-only, puis git checkout -b c9-carte-calibration.
3. Lis RELAIS.md, PASSATION.md, ADR-006, DECISIONS.md (D-01 à D-31,
   acquises) et ECARTS.md (ouverts, dont E-035, E-044, E-046, E-047).
4. Plan (30 lignes au plus) dans « relais: reprise du cycle C9 », avec les
   jalons. Dis AVANT de coder si un point d'ADR-006 te semble faux ou
   irréalisable (AGENTS.md, règle 5).

══ J1 — BASE DE DONNÉES ET CARTOGRAPHIE ══
1. Migration 0020 (la seule de C9 ; aucune migration verrouillée modifiée).
   La table venues existe déjà (0001) : complète-la sans la casser.
   - venue_fields : venue_id, length_m, width_m, marking_template
     ('full_11', 'full_7', 'none', 'custom'), custom_lines jsonb nullable
     (segments et arcs en mètres), is_estimated.
   - venue_pitches : field_id, name, polygon_m jsonb (au moins 4 points, en
     mètres, dans le repère du grand terrain), goals jsonb (positions), et ses
     propres lignes peintes facultatives.
   - venue_camera_spots : field_id, name, x_m, y_m, height_m (1,6 par défaut).
   - matches : venue_pitch_id et camera_spot_id, nullable.
   - venues : verified (booléen, faux par défaut) et created_by s'il manque.
   - recording_calibrations : recording_id, method ('auto', 'landmarks' ou
     'fallback'), landmarks jsonb (au moins 3 couples image ↔ terrain),
     quality jsonb, created_by.
   RLS :
   - lecture des complexes, grands terrains, terrains de location et postes
     par tout compte connecté (ce sont des lieux publics) ;
   - écriture par le créateur ou un admin (has_role) ;
   - recording_calibrations : lecture via can_read_match, écriture via
     can_write_match.
   Validations par contraintes : polygone de 4 points ou plus, dimensions
   plausibles (pitch_profiles donne les bornes).
   Tests contre la vraie base, sur des comptes synthétiques :
   - un inconnu ne modifie pas la carte d'un autre ;
   - un joueur n'écrit pas de calibration ;
   - un polygone invalide est refusé.
   supabase db push, puis --update-lock (M1 = 20).
2. Interface « Cartographier un complexe » (téléphone d'abord), environ 3 min
   (niveau 3 de l'échelle d'effort).
   - nom ;
   - GPS proposé (permission explicite ; refus possible, et l'écran marche
     quand même) ;
   - dimensions du grand terrain (en mètres, avec la mention « estimées » si
     elles ne sont pas mesurées) ;
   - gabarit des lignes ;
   - SCHÉMA du terrain dessiné à l'échelle. Sur ce schéma, on fait glisser
     et redimensionner des rectangles (terrains de location : 1 à 6), on les
     nomme, on place les buts (aimantés aux bords), puis on touche des points
     (postes de caméra).
   AUCUNE tuile de carte ni image satellite (D-28).
3. Création du match : proposition du complexe le plus proche (GPS, moins de
   300 m), choix du terrain loué et du poste de caméra (le dernier utilisé
   par défaut, niveau 1).
4. Capteurs (D-28) : pendant une captation DANS l'application, l'orientation
   est enregistrée (DeviceOrientationEvent, environ 30 Hz, permission
   demandée sur un geste de l'utilisateur, comme l'exige iOS) avec un seul
   relevé GPS, dans sensors.json (bucket segments). Refus des permissions →
   la captation marche normalement.
5. Tests vitest :
   - schéma : coordonnées en mètres et en pixels, glisser-redimensionner, buts
     aimantés ;
   - proposition du complexe par la distance ;
   - captation sans permission de capteurs.

══ J2 — CALIBRATION ET APPARTENANCE (worker) ══
Nouveau module worker/src/eav/calibration.py ; geometry.py contient déjà
pitch_template, homography_from_points, project_to_pitch et
smooth_homographies : réutilise-les.
a) Gabarit du terrain en mètres : lignes, arcs échantillonnés en segments,
   points remarquables nommés (pour la tâche des repères). Le gabarit
   'custom' et les lignes propres d'un terrain de location sont pris en
   charge.
b) Modèle de caméra : poste connu (x, y et hauteur), inconnus = pivotement,
   inclinaison, roulis (petit) et focale. Écris la projection monde → image
   d'une caméra « sténopé » posée sur le poste. Sans poste connu : retombe sur
   une homographie libre à 8 paramètres.
c) Initialisation :
   - AUTOMATIQUE : masque des pixels blancs (peu saturés, clairs, sur le vert),
     puis recherche de l'orientation qui maximise la superposition du
     gabarit projeté (recherche grossière sur le pivotement et
     l'inclinaison, puis optimisation fine, par exemple scipy.optimize sur
     une distance de chanfrein). Confiance = part des lignes projetées qui
     tombent sur du blanc, et erreur médiane en pixels.
   - Si la confiance est sous le seuil : par les REPÈRES de
     recording_calibrations (au moins 3 couples image ↔ terrain), puis
     résolution de la pose (cv2.solvePnP si le poste est connu, sinon
     findHomography).
d) Propagation et correction, image par image analysée :
   - prédiction par le mouvement : points du décor suivis, en EXCLUANT les
     boîtes des personnes. Avec un poste fixe, ajuste une ROTATION et un
     zoom ; avec sensors.json, utilise l'orientation du gyroscope comme
     prédiction prioritaire ;
   - correction : recalage du gabarit projeté sur le masque blanc (ICP ou
     chanfrein) autour de la prédiction. Accepte-la seulement si l'erreur
     baisse ;
   - confiance par image ; une coupure de plan → nouvelle tentative autour
     du dernier état connu ;
   - lissage temporel des paramètres.
e) Appartenance (ADR-006 § 5) :
   - pieds (milieu du bas de la boîte) ramenés au sol en mètres ;
   - dans le polygone du terrain loué + 1,5 m → membre ;
   - hystérésis par piste : il faut 5 images analysées consécutives pour
     entrer ou sortir ;
   - le format du match (matches.format) sert de contrôle de vraisemblance
     (nombre attendu ± 2, arbitre compris) : un écart durable baisse la
     confiance, sans rien exclure de lui-même.
f) Replis dans l'ordre d'ADR-006 § 6 : continuité des pistes, puis modèle de
   perspective appris SUR LES IMAGES CALIBRÉES de la même vidéo (taille
   attendue selon la position des pieds dans l'image ; une personne trop
   petite d'un facteur 0,6 ou moins est écartée), puis stratégies de C8,
   puis pas de filtre. Le repli utilisé est écrit image par image.
g) Sorties :
   - tracks.parquet gagne x_m, y_m, in_match, membership_source et
     calib_conf ;
   - summary.json gagne calibrated_frame_rate, reproj_error_px (médiane et
     p90), membership_by_source, persons_in_match (médiane, p10, p90),
     expected_from_format et needs_landmarks (booléen) ;
   - les 3 images de contrôle montrent le GABARIT PROJETÉ (les lignes doivent
     tomber sur les lignes peintes) et le terrain loué en surimpression : le
     juge visuel est immédiat ;
   - si needs_landmarks : la fiche propose la tâche des 3 repères (étape J4).
h) Validation sur VÉRITÉ CONNUE. Écris un générateur de vidéo synthétique
   (tests/fixtures, généré, jamais commité en binaire) avec :
   - un grand terrain peint rendu en perspective depuis un poste fixe ;
   - une caméra qui pivote et zoome ;
   - des silhouettes qui jouent DANS un quart, et d'autres DANS le quart
     voisin ;
   - des sorties de champ de la ligne de fond, un flou de bougé, une coupure.
   Tu connais donc la position réelle de chaque silhouette. Tests pytest :
   - erreur de reprojection médiane inférieure à 4 px sur la vidéo
     synthétique ;
   - appartenance : précision ≥ 0,97 et rappel ≥ 0,97 ;
   - gyroscope simulé → moins d'images perdues dans le flou ;
   - repères manuels → initialisation exacte ;
   - poste inconnu → homographie libre, qui fonctionne encore ;
   - aucun test existant retiré.

══ J3 — SN BOYS, EN LOCAL (D-11 : rien sur la plateforme) ══
1. Carte du complexe SN Boys en fichier local
   (data/venues/snboys.json, HORS Git), d'après les MESURES de Miad (D-30) :
   - grand terrain de 11 contre 11 : 105,5 m × 67,5 m (mesuré sur une vue
     satellite, incertitude ±1,5 m) ; repère en mètres, origine au coin
     nord-ouest, x vers l'est (largeur), y vers le sud (longueur) ;
   - terrain loué = le quart sud-est : x de 33,75 à 67,5 m (de l'axe
     longitudinal à la ligne de touche est), y de 52,75 à 105,5 m (de la ligne
     médiane à la ligne de but sud). Mesures de Miad : 52,71 × 34,12 m ;
     l'écart avec la moitié du grand terrain est d'environ 40 cm, dans
     l'incertitude ;
   - petits buts au milieu des deux petits côtés (sur la ligne médiane et sur
     la ligne de but sud) ;
   - poste de caméra : x ≈ 68,5 m (environ 1 m hors de la ligne de touche
     est), y ≈ 78 m (environ 25 m après la ligne médiane, près d'un but posé
     sur la ligne de touche) ; hauteur 1,6 m ; incertitude ±3 m ;
   - format 8 contre 8.
   INCERTITUDE : la calibration peut ajuster la longueur et la largeur dans
   ±3 %, et la position du poste dans ±3 m, SI cela fait nettement baisser
   l'erreur de reprojection. Elle écrit les valeurs retenues dans
   summary.json (venue_adjustment) et ne les reporte jamais en silence dans
   la carte.
2. Lance la calibration automatique. Si elle doute, place TOI-MÊME 3 ou 4
   repères sur des IMAGES FIXES extraites (tu as le droit de regarder des
   images fixes) : c'est la tâche de niveau 2, simulée. Dis-le.
3. bench.md, tableau C6 / C7 / C8 / C9 :
   - images calibrées (cible ≥ 90 %) ;
   - erreur de reprojection (médiane et p90) ;
   - personnes dans le match par image (médiane, p10, p90 ; attendu 16-18) ;
   - part de l'appartenance décidée par la calibration, par chaque repli et
     sans filtre ;
   - ballon visible ;
   - pistes (médiane, p90) ;
   - images par seconde et temps GPU.
   Une cible non atteinte : dis-le et explique pourquoi.
4. controle-c9.mp4 (60 s) et les 3 extraits, AUX MÊMES INSTANTS que ceux de
   C8, avec le gabarit projeté, le terrain loué, les membres en vert et les
   autres en gris. Local uniquement.

══ J4 — BOUT EN BOUT (D-20) ET CLÔTURE ══
1. Interface de la tâche des repères (niveau 2), si needs_landmarks :
   - « Touche ce repère » : le repère est surligné sur le schéma, avec 3 ou 4
     repères proposés parmi les plus visibles ;
   - annuler un point, passer un repère ;
   - à la validation, recording_calibrations, puis un nouveau job detect.
2. Tes tests sur la préview C9 (workers lancés, comptes synthétiques
   UNIQUEMENT, vidéo SYNTHÉTIQUE de J2 importée) :
   1. cartographier un complexe (2 terrains loués, 1 poste) ;
   2. créer un match → le complexe est proposé, choisir le terrain loué et le
      poste ;
   3. importer → calibration automatique, puis images de contrôle avec le
      gabarit ;
   4. forcer le doute (seuil abaissé en test) → tâche des 3 repères, puis
      nouvelle détection ;
   5. un ancien match de C8 (sans complexe) s'affiche toujours, avec ses
      replis.
   Une capture par test (moins de 300 Ko, sans personnes réelles) dans
   docs/relais/captures/c9/, et un tableau OK/KO.
3. E-046 : renumérote docs/09-*.md en un ordre unique (09, 10, 11…) et
   corrige les liens.
4. relais-check --full : tout doit être vert. CI verte sur le SHA final :
   copie la ligne pytest du job worker.
5. ECARTS : statuts d'E-035, E-038, E-043, E-044 et E-047 avec leurs chiffres
   (RÉSOLU seulement si les cibles sont atteintes). Intitulés RECOPIÉS depuis
   le fichier (E-040).
6. PASSATION, JOURNAL (« C9 »), LANCER-LE-WORKER.md, et docs/09-captation.md
   (ou son nouveau numéro) complété par « Cartographier son complexe ».
7. Dernier commit : « relais: passation cycle C9 », puis push. PR
   c9-carte-calibration → main, NON fusionnée. Préview : netlify deploy
   --alias c9-<sha court>, JAMAIS --prod.

══ LICENCES ET INTERDITS ══
- Tout nouveau paquet, code repris ou modèle : MIT, Apache ou BSD seulement,
  à vérifier sur le paquet installé. Un dépôt de recherche sur la calibration
  sportive n'entre QUE si son code ET ses poids sont sous ces licences ;
  sinon, géométrie classique (c'est suffisant ici).
- Aucune image satellite ni tuile de carte de tiers traitée par la
  plateforme (D-28).
- Aucune reconnaissance faciale. Aucune vidéo réelle dans Git ni sur la
  plateforme.
- Le GPS n'est jamais montré à d'autres utilisateurs.

══ POINTS D'ARRÊT ══
Mise en production · dépense ou création de compte · migration autre que
0020 · modification d'une migration verrouillée · licence non conforme ·
compte de Miad dans les tests · suppression de données réelles · SSO
Netlify · conflit · SHA de départ inattendu · même erreur 3 fois · un point
d'ADR-006 que tu juges faux (dis-le avant de coder).

══ RAPPORT (pour Claude, via Miad) ══
Format docs/relais/MODELE-RAPPORT.md, avec ses 10 sections. Chiffres et
intitulés COPIÉS depuis les fichiers. Indique jalon par jalon ce qui est fait.
« À TESTER PAR MIAD », 3 actions au plus :
1. regarder les 3 extraits C9 (mêmes instants qu'en C8) : le gabarit
   tombe-t-il sur les lignes peintes ? les joueurs du match sont-ils tous
   verts, et ceux du fond gris ?
2. sur son téléphone, cartographier lui-même le complexe SN Boys sur la
   préview (environ 3 min) : est-ce simple ?
3. (si J4 est fait) importer sa vidéo d'1 min 29, choisir le terrain loué et
   le poste, puis juger les images de contrôle.
```
