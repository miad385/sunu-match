# ADR-006 — Qui fait partie du match : carte du terrain et calibration de la caméra

**Statut :** adoptée · **Date :** 2026-12-02 · **Remplace :** la méthode de D-21 et
D-23 (le but de D-21 reste ; les stratégies de D-25 deviennent des replis)

## Contexte

Le but premier de la plateforme : **n'importe qui, sur n'importe quel terrain,
filmé n'importe comment, doit obtenir des statistiques justes sur SON match**.
Cela vaut que les maillots soient semblables ou non, qu'un autre match se joue
derrière ou non, qu'on filme en amateur ou en professionnel. Demande de Miad du
02/12 : « trouver une définition définitive ».

Trois cycles ont échoué sur la vidéo SN Boys, et la raison est maintenant
claire.
- **C7, contour dessiné sur une image** : il dérive quand la caméra pivote ;
  joueurs du match grisés à tort, joueurs du fond comptés.
- **C8, ligne du fond raccrochée à la ligne blanche** : la ligne est hors champ
  77 % du temps ; le filtre est alors coupé et le fond est de nouveau compté.
  Jugement de Miad sur les extraits C8 : « des joueurs du match sont grisés à
  tort, et ceux qui ne sont pas dans le match sont sélectionnés ».
- **Cause de fond**, révélée par le schéma de Miad sur la vue satellite : le
  match SN Boys se joue sur **un quart d'un grand terrain de 11 contre 11**.
  - Les lignes peintes visibles (rond central, surfaces, lignes de touche)
    appartiennent au **grand** terrain.
  - La limite entre le match et celui d'à côté **n'est peinte nulle part** :
    au mieux, quelques plots.
  - Le caméraman se tient à peu près **au même endroit** (sur la ligne de
    touche, au milieu de son quart) et pivote.

C'est la situation **ordinaire** des terrains de location en Afrique : un grand
synthétique découpé en 2, 3 ou 4 terrains, des matchs simultanés, des chasubles
qui se ressemblent, des caméras tenues à la main. Une méthode qui raisonne
seulement **dans l'image** ne peut pas savoir où passe une limite invisible.
Il faut raisonner **sur le sol, en mètres**.

## Options envisagées

### A. Continuer à raffiner des règles dans l'image
Contour, ligne, taille apparente. Rejetée comme méthode principale : aucune
règle dans l'image ne voit une limite qui n'est pas peinte. Ces règles restent
des **replis** (voir plus bas).

### B. Tout demander à l'utilisateur à chaque match
Contour, photos, désignation des joueurs. Rejetée : trop d'effort, abandon
garanti. C'est contraire à la consigne de Miad : « ne pas faire faire à
l'utilisateur tout ce travail ».

### C. Carte du terrain réutilisable + calibration de la caméra sur cette carte — retenue
On décrit **une fois** le complexe : ses dimensions réelles, ses lignes peintes,
son découpage en terrains de location et les endroits d'où l'on filme
d'habitude. Ensuite, chaque vidéo est **recalée sur cette carte**. Chaque
joueur détecté reçoit une position au sol, en mètres, et l'appartenance au
match devient une question de géométrie simple : ses pieds sont-ils dans le
rectangle du terrain loué ? C'est la méthode des systèmes professionnels
(recalage de terrain), adaptée à l'amateur par trois choses :
1. la carte est **réutilisable** ;
2. le caméraman fixe est une **contrainte forte** ;
3. l'effort humain est **gradué**, et demandé seulement quand l'IA doute.

## Décision

### 1. La carte du terrain (une fois par complexe, réutilisée pour tous les matchs)
Elle prolonge directement le module stade d'ADR-003 : `venues` et `pitches`
deviennent la base de l'analyse **et** de la future réservation.
- **Complexe** (`venues`, table existante) : nom, position GPS (pour le
  proposer automatiquement aux utilisateurs proches), surface.
- **Grand terrain peint** (`venue_fields`) : dimensions réelles en mètres et
  gabarit des lignes peintes. Le gabarit vaut 11 contre 11, 7 contre 7, sans
  lignes, ou personnalisé ; ce sont des paramètres (principe n° 2), jamais
  une constante.
- **Terrains de location** (`venue_pitches`) : des rectangles, ou des
  polygones, **dans le repère du grand terrain**, en mètres. Par exemple, le
  « quart sud-est », avec la position de ses buts. Le gabarit gère aussi le
  cas inverse : un terrain de location qui a ses propres lignes peintes.
- **Postes de caméra habituels** (`venue_camera_spots`) : un point au sol, en
  mètres, plus une hauteur approximative.
- **Saisie sur un schéma, pas sur une image satellite.** On dessine sur un
  schéma du terrain : on fait glisser des rectangles et on touche un point.
  La plateforme ne traite aucune image satellite de tiers ; les conditions
  d'utilisation des fournisseurs de cartes l'interdisent souvent. Un
  utilisateur peut s'aider de sa propre vue satellite, comme Miad l'a fait,
  pour reporter les proportions.
- **Qui la remplit ?** Le premier organisateur qui joue dans le complexe, ou
  son gestionnaire (rôle de portée `venue` d'ADR-003). Une modération simple
  est prévue : une carte proposée devient « vérifiée » après un match calibré
  avec succès.

### 2. Chaque match pointe vers la carte
- `matches.venue_pitch_id` : le terrain loué.
- Poste de caméra choisi : par défaut, le dernier utilisé dans ce complexe.
- Sans complexe connu, on garde les stratégies de D-25 comme replis (voir
  point 6).
- **À la création du match**, le GPS du téléphone propose le complexe le plus
  proche s'il est à moins de 300 m. Le GPS sert seulement à cette
  proposition : il n'est **jamais** montré aux autres utilisateurs, ni gardé
  plus précisément que le complexe.

### 3. Les capteurs du téléphone, enregistrés pendant la captation dans l'application
Ils servent d'indices pour le recalage. Une vidéo importée n'en a pas ; ce
n'est pas grave.
- **Orientation de la caméra** : boussole et gyroscope
  (`DeviceOrientationEvent`, avec la permission explicite exigée par iOS),
  environ 30 relevés par seconde, horodatés par rapport au début de
  l'enregistrement. Le gyroscope donne le **pivotement relatif** de la caméra
  bien plus fiablement que l'image quand celle-ci est floue ou bouge vite.
- **Position** : un seul relevé GPS au démarrage. Il confirme le poste de
  caméra le plus proche.
- **Stockage** : un `sensors.json` par enregistrement, dans le bucket privé
  `segments`, avec les mêmes droits que la vidéo brute (D-13).

### 4. Calibrer chaque vidéo : de l'image vers le sol
- **a. Initialisation.**
  - **Automatique d'abord.** À partir du poste de caméra connu (position et
    hauteur), seuls restent inconnus le pivotement, l'inclinaison et le zoom.
    On cherche l'orientation qui superpose le mieux les lignes du gabarit
    projetées aux pixels blancs de l'image. Avec un poste connu, c'est un
    problème à 3 ou 4 inconnues, pas 8 : il est bien plus stable.
  - **Si la confiance est insuffisante**, la plateforme confie à
    l'utilisateur **une petite tâche** : « Touche ces 3 repères sur l'image »
    (un coin de surface, le point de penalty, l'intersection du rond central
    et de la ligne médiane, un but…). Le repère demandé est surligné sur le
    schéma : environ 20 secondes, une fois par vidéo.
- **b. Propagation d'image en image.** Caméraman immobile : le mouvement est
  une rotation plus un zoom, modèle à 4 paramètres, bien plus contraint que
  l'affine libre de C7. Elle est estimée par le suivi de points du décor
  lointain (bâtiments, arbres, en excluant les joueurs détectés), et
  **corrigée par le gyroscope** quand il existe.
- **c. Correction permanente.** À chaque image analysée, les lignes du gabarit
  projetées sont recalées sur les pixels blancs (rapprochement de lignes,
  type ICP). **N'importe quelle** ligne peinte visible suffit : arc du rond
  central, bord de surface, ligne de touche… et non plus une seule ligne
  précise. L'erreur de reprojection en pixels donne la **confiance par
  image**.
- **d. Changement de plan, ou caméraman qui se déplace** : nouvel essai
  automatique autour du dernier état connu ; sinon, la séquence est marquée,
  et une tâche de 3 repères est proposée si elle est longue.
- **Sortie** : pour chaque image analysée, la transformation image → sol et
  sa confiance. Toutes les positions des joueurs et du ballon deviennent des
  **mètres sur le terrain**. Ce même recalage ouvre la vue 2D, les cartes de
  chaleur, les distances et les vitesses : ce n'est pas un coût de plus, c'est
  le socle des statistiques.

### 5. Appartenance au match (règle principale)
- Une personne fait partie du match si **ses pieds, ramenés au sol, sont dans
  le terrain loué** élargi d'une marge (1,5 m par défaut, réglable).
- **Hystérésis par piste** : il faut plusieurs images consécutives pour entrer
  ou sortir. Cela évite de clignoter sur une limite invisible.
- **Contrôle de vraisemblance par le format** : un 8 contre 8 donne
  normalement de 16 à 18 personnes dans la zone (avec l'arbitre). Un écart
  durable baisse la confiance, et le signale au lieu de le cacher.
- **Le ballon** est jugé sur sa piste (comme en C8), mais au sol.

### 6. Replis, dans l'ordre, quand la calibration manque sur une séquence
1. **Continuité des pistes** : une piste reconnue dans le match y reste tant
   qu'elle est suivie.
2. **Modèle de perspective appris sur les images calibrées de la même vidéo** :
   à hauteur égale dans l'image, la taille attendue d'un joueur du match ;
   les personnes beaucoup trop petites pour leur position sont écartées.
3. **Couleurs des équipes du match** (C10) : un groupe de couleur étranger aux
   deux équipes est écarté.
4. **Stratégies de D-25** (contour, ligne, rien), avec leur confiance plafonnée.
5. **Sinon : pas de filtre et confiance basse**. Jamais une exclusion inventée.

### 7. Équipes et identité des joueurs (C10, conçu ici pour la cohérence)
- **Facultatif, avant le match** : une **photo de chaque équipe**, ou de face
  et de dos par joueur.
  - Elle ne sert qu'à apprendre l'**apparence du corps** pour CE match :
    couleurs du haut, du bas, des chaussettes et des chaussures, silhouette,
    numéro s'il y en a.
  - **La tête est masquée avant tout calcul** : AUCUNE reconnaissance
    faciale, interdit absolu d'AGENTS.md.
  - Les photos ne servent qu'à ce match. Elles sont supprimées 30 jours après,
    et leur prise exige un consentement. Pour un mineur, le consentement du
    tuteur est requis (déclencheur `trg_minor_consent` existant).
- **Sans photo** : regroupement automatique des couleurs dans la zone du
  match, puis **un écran de validation** : on fait glisser des vignettes vers
  A, B ou « autres ».
- Le nom de chaque joueur vient de la composition (`match_lineups`) et d'une
  validation humaine. Aucune identité n'est gardée d'un match à l'autre.

### 8. L'échelle d'effort (règle générale de la plateforme)
| Niveau | Ce que fait l'utilisateur | Quand |
|---|---|---|
| 0 | Rien : le complexe est connu, le recalage automatique réussit | Cas visé, dès le 2ᵉ match dans un complexe |
| 1 | Choisir le terrain loué et le poste de caméra (2 touches) | Premier match d'un utilisateur dans un complexe déjà cartographié |
| 2 | Toucher 3 repères sur une image (environ 20 s) | La confiance du recalage automatique est insuffisante |
| 3 | Cartographier le complexe sur le schéma (environ 3 min, une seule fois pour tous) | Complexe inconnu |
| 4 | Valider les équipes (glisser des vignettes) ; photos facultatives | C10, si le regroupement doute |

L'IA travaille d'abord. Elle ne demande une tâche que si sa confiance mesurée
est sous un seuil. Chaque tâche est courte, guidée, et son effet se voit tout
de suite sur les images de contrôle.

## Conséquences positives
- Les limites invisibles (terrains de location découpés) sont enfin traitées ;
  ce cas est central en Afrique.
- Un seul recalage alimente le filtre, la vue 2D, la carte de chaleur et les
  distances.
- L'effort humain est rare et réutilisé : une carte sert à tous les matchs de
  tous les utilisateurs du complexe.
- C'est la base naturelle du module stade et réservation (ADR-003).

## Conséquences négatives acceptées
- Un complexe inconnu demande une cartographie d'environ 3 min la première
  fois.
- La qualité dépend de lignes peintes visibles. Sur un terrain sans aucune
  ligne, on retombe sur les replis, avec une confiance plus basse ; ce sera
  dit à l'utilisateur.
- Le chantier est plus gros qu'une règle dans l'image ; il est découpé en
  jalons (C9 : carte et calibration ; C10 : équipes et identité).
- Un caméraman qui se déplace beaucoup est moins bien traité que s'il reste
  fixe. La page d'aide « Bien filmer son match » (docs, C8) le dira.

## Amendement 1 — 2026-12-02 (E-048, D-31) : combien de repères ?

Le § 4a et le niveau 2 du § 8 disaient « 3 repères » sans condition. C'est
**faux quand le poste de caméra est inconnu**. GPT l'a montré sur un
contre-exemple : avec les mêmes 3 repères, deux projections valides placent le
même pied à x = 24 m et à x = 34,3 m, de part et d'autre d'une limite à
x = 30 m.

Une transformation libre de l'image vers le sol a 8 inconnues ; chaque repère
en fixe 2. Il en faut donc 4, dont aucun trio aligné. Quand le poste est
connu, il ne reste que 4 inconnues (pivotement, inclinaison, roulis faible,
focale) : 3 repères donnent 6 équations, ce qui suffit, à condition que la pose
obtenue soit vérifiée.

**Règle retenue :**
1. **Poste inconnu** : **4 repères obligatoires**, bien répartis, sans trois
   alignés. L'interface refuse de valider sinon, et dit pourquoi en une
   phrase.
2. **Poste connu** : **3 repères**, puis vérification. Si l'erreur de
   reprojection sur les lignes peintes visibles dépasse le seuil, ou si la
   pose est mal conditionnée, l'interface demande un 4ᵉ repère.
3. **Une seule ligne peinte visible** : elle ne corrige que le décalage
   **perpendiculaire** à elle. La position **le long** de la ligne exige un
   second indice indépendant : autre ligne non parallèle, arc, but, point
   remarquable, ou une prédiction récente jugée fiable. Sinon, l'image passe
   au repli d'ADR-006 § 6 et la confiance baisse.
