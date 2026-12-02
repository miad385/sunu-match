# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> **ÉTAT AU 02/12, 08 h 05 : AUCUN CYCLE À LANCER.** C8 est clôturé par Kimi et
> validé techniquement par Claude. On attend le jugement de Miad. Claude écrira
> ensuite le prompt C9. Un constructeur qui lit ce fichier dans cet état **ne
> fait rien** et le dit.
>
> Le prompt C8 v2, exécuté, est conservé ci-dessous pour mémoire.

```
RELAIS SUNU MATCH — CYCLE C8 v2 « TOUTES LES FAÇONS DE FILMER » — Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, écrit les prompts et
contrôle sur GitHub. Miad décide et juge à l'œil. Tu exécutes toi-même les
tests de bout en bout (D-20).
Ce prompt REMPLACE la première version de C8 (commit c13fd86). Si tu as déjà
commencé sur c8-terrain-v2 : garde ton travail, compare-le à ce prompt, et
adapte-le.

══ OÙ EN EST LE PROJET ══
SUNU MATCH : PWA de captation et d'analyse de matchs de foot amateur.
Dossier : C:\dev\sunu-match.
Fusionné dans main :
- C2-C6 : rôles, captation, ingestion automatique, détection RF-DETR sur le
  GPU local ;
- C7 : contour du terrain, ByteTrack (trackers 2.7.1, Apache 2.0), bail
  court.

Jugement de Miad sur C7 (01/12) :
- ✓ les personnes hors du contour sont bien grisées ;
- ✗ E-043 : le contour SUIVI dérive et coupe le terrain sur une caméra à la
  main ; des joueurs du match sont grisés à tort ;
- ✗ E-042 : un contour sur une vue partielle n'a pas de sens, et les points
  peuvent se croiser ;
- ✗ E-041 : « Détection en cours » s'affiche alors que le job attend ;
- E-039 : le ballon recule de 48 à 32 %.

Remarque de Miad, qui fixe le cap (D-25) : « les méthodes pour filmer
varient ».
- Certains filment en amateur, comme SN Boys, d'autres en pro.
- Certains montrent tout le terrain, d'autres non.
- Certains terrains sont tracés, d'autres pas.
Il faut tenir compte du maximum de cas.

══ OBJECTIF DE C8 v2 ══
La règle « qui fait partie du match » devient une STRATÉGIE choisie par
enregistrement, proposée automatiquement à partir des mesures, et toujours
contrôlée par l'humain DANS l'application (D-25). Les profils :
- A · fixe, plan large (trépied, tribune, drone), terrain entier visible :
  contour fermé ('polygon', le code de C7), sans propagation puisque la
  caméra ne bouge pas.
- B · à la main, qui suit le jeu, terrain tracé : ligne de fond RACCROCHÉE à
  la ligne blanche à chaque image (D-23) ('far_line').
- C · terrain sans lignes (sable, terre, quartier) : ligne tracée par
  l'utilisateur, propagée par le mouvement de caméra SANS raccrochage
  ('far_line', snap=false). Confiance plafonnée à 0,6 ; les images de
  contrôle sont obligatoires.
- D · enceinte fermée (city, futsal, cage), personne hors du jeu à l'image :
  aucune délimitation ('none'), confiance normale.
- E · montage ou plusieurs caméras : coupures de plan détectées ; chaque
  plan reçoit sa stratégie, et la ligne ou le contour repart à zéro à chaque
  coupure.
Plus : statuts honnêtes (E-041), et le ballon jugé sur sa trajectoire
(E-039).
PAS d'équipes ni de ré-identification : c'est C9 (D-24).

══ ÉTAPE 0 — DÉMARRAGE STANDARD ══
1. git fetch origin. Dernier commit de origin/main attendu :
   « relais: prompt C8 v2 », écrit par Claude. Sinon : ARRÊTE-TOI.
2. git checkout main, git pull --ff-only, puis git checkout -b c8-terrain-v2
   (ou reprends-la si elle existe).
3. Lis DECISIONS.md : D-23, D-24 et D-25 sont la spécification ; D-01 à D-25
   sont acquises. Lis aussi ECARTS.md : E-039, E-041, E-042, E-043.
4. Plan court (25 lignes au plus) dans « relais: reprise du cycle C8 v2 »,
   puis exécution. Si plus de 10 fichiers sont touchés : commits par étape.

══ ÉTAPE 1 — MIGRATION 0019 (la seule autorisée) ══
a) recordings.capture_profile, nullable : 'fixed_wide', 'handheld',
   'closed', 'multi_cam' ou 'unknown'. C'est la réponse de l'utilisateur.
b) pitch_calibrations évolue SANS casser les données de C7 :
   - strategy : 'polygon' (valeur héritée), 'far_line' ou 'none' ;
   - far_line jsonb (2 points ou plus, normalisés) ;
   - match_side : 'below' par défaut, ou 'above' ;
   - side_lines jsonb nullable : 0 à 2 lignes, chacune avec son côté ;
   - snap : booléen, true par défaut ;
   - proposed_by : 'user' ou 'auto'.
   Validation des formes selon la stratégie.
c) Tests contre la vraie base, sur des comptes synthétiques :
   - un joueur ne peut pas écrire ;
   - far_line d'un seul point refusée ;
   - les lignes 'polygon' de C7 restent lisibles ;
   - capture_profile ne prend que ses 5 valeurs.
d) supabase db push, puis --update-lock (M1 = 19).

══ ÉTAPE 2 — INTERFACE (téléphone d'abord) ══
1. À la captation et à l'import, une question en UN geste, facultative :
   « Comment as-tu filmé ? »
   - Trépied ou plan large ;
   - À la main, je suis le jeu ;
   - Terrain fermé (city, futsal) ;
   - Plusieurs caméras ou montage ;
   - Je ne sais pas.
   Elle s'enregistre dans capture_profile, et ne bloque jamais l'envoi.
2. Après l'ingestion, la fiche PROPOSE une stratégie : « Nous proposons :
   ligne du fond — la caméra bouge et des lignes blanches sont visibles. »
   L'utilisateur peut en changer. Selon la stratégie, l'écran de tracé
   s'adapte :
   - contour fermé : les points sont ordonnés automatiquement autour de leur
     centre, donc plus de croisement possible (E-042) ;
   - ligne du fond : 2 points ou plus, ordonnés de gauche à droite, avec une
     limite latérale facultative ;
   - « Rien à délimiter (terrain fermé) » : un seul bouton.
   Garde « Annuler le dernier point », « Effacer », et le choix de l'image
   (début, milieu, fin).
3. Après la détection, 3 IMAGES DE CONTRÔLE (début, milieu, fin), produites
   par le worker, avec :
   - la ligne ou le contour dessiné ;
   - les joueurs comptés en vert, les exclus en gris ;
   - les coupures de plan signalées s'il y en a.
   Boutons « C'est bon » et « Corriger ».
4. E-041, statuts :
   - queued → « En attente du moteur d'analyse — lance le worker GPU sur ton
     PC », avec un lien vers l'aide ;
   - running → « Détection en cours », avec un % si le worker l'écrit dans
     une colonne existante (pas de colonne hors de 0019).
5. Tests vitest :
   - ordre automatique (contour et ligne) ;
   - minimum de points par stratégie ;
   - textes queued et running ;
   - la question du profil n'empêche jamais l'envoi.

══ ÉTAPE 3 — WORKER ══
a) MESURES DE CAPTATION, d'abord, sur l'aperçu :
   - mouvement de caméra : médiane et p90 de la translation entre images ;
   - présence de lignes blanches : part des images où un masque blanc peu
     saturé donne des segments longs (HoughLinesP ou LSD d'OpenCV) ;
   - coupures de plan : différence d'histogrammes entre images successives,
     au-dessus d'un seuil, avec la liste des instants ;
   - part du sol vert ou terre : simple indice de couleur.
   Elles sont écrites dans summary.json (capture_metrics). Elles PROPOSENT un
   profil, que tu documentes comme une règle lisible dans le code :
   - mouvement faible → fixed_wide ;
   - mouvement fort avec lignes → handheld, avec raccrochage ;
   - mouvement fort sans lignes → handheld, sans raccrochage ;
   - coupures → multi_cam.
   La réponse de l'utilisateur est prise sauf si la mesure la contredit
   nettement. Dans ce cas, garde la mesure et écris-le
   (profile_overridden: true, avec la raison).
b) Stratégies :
   - 'polygon' : le code de C7. En fixed_wide, pas de propagation.
   - 'far_line' : prédiction par le mouvement de caméra. Si snap=true, la
     ligne se RACCROCHE à la ligne blanche dans une bande de ±40 px (segment
     d'angle proche et assez long) ; sinon, l'image est marquée
     « non raccrochée ». Une image restée plus de 3 s sans raccrochage →
     confiance basse et pas de filtre (dégradation gracieuse).
   - 'none' : aucun filtre de terrain.
   - multi_cam : à chaque coupure, la propagation repart. Le premier plan
     après une coupure reprend la ligne ou le contour de l'utilisateur
     seulement si l'image ressemble à la référence ; sinon, pas de filtre sur
     ce plan, et c'est signalé.
c) Appartenance : les pieds du bon côté de la ligne et des limites, ou dans
   le contour.
d) Premier plan (tous profils sauf 'none') : on exclut une boîte qui touche le
   bord de l'image ET dont la hauteur dépasse 2,5 fois la médiane. Compte-les
   dans foreground_excluded.
e) Ballon (E-039) : on juge la PISTE, pas l'image. Une piste qui passe au
   moins une fois dans la zone du match est gardée ; les détections isolées
   hors du match sont écartées.
f) Le worker écrit les 3 images de contrôle (JPEG < 200 Ko) et
   l'avancement.
g) summary.json : strategy, capture_profile, capture_metrics,
   profile_overridden, lines_snap_rate, unreliable_frames,
   foreground_excluded, ball_visibility et shot_cuts.
h) Tests pytest SANS GPU, sur des images ou séquences SYNTHÉTIQUES générées
   par le test :
   - proposition de profil pour chacun des 4 cas : fixe, à la main avec
     lignes, à la main sans lignes, coupures ;
   - raccrochage après translation et rotation ;
   - ligne absente → repli ;
   - côté du match, en dessous et au-dessus ;
   - contour fixe sans dérive ;
   - stratégie 'none' ;
   - remise à zéro à une coupure ;
   - premier plan exclu ;
   - piste de ballon gardée ou écartée.
   Les tests du polygone de C7 restent tous verts.

══ ÉTAPE 4 — MESURES ══
1. SN Boys, EN LOCAL (D-11), profil B, ligne de fond du match principal posée
   sur UNE image extraite. bench.md, tableau C6 / C7 / C8 :
   - joueurs par image ;
   - part exclue ;
   - lines_snap_rate (cible ≥ 90 %) ;
   - images non fiables (cible < 5 %) ;
   - ballon visible (cible ≥ 45 %) ;
   - foreground_excluded ;
   - pistes (médiane, p90) ;
   - profil proposé par la mesure (attendu : handheld).
   Une cible non atteinte : dis-le et explique pourquoi.
2. Profils A, C, D et E : vidéos SYNTHÉTIQUES générées par script.
   - A : plan fixe large avec lignes et personnages simplifiés ;
   - C : sol sans lignes ;
   - D : enceinte ;
   - E : deux plans avec une coupure.
   Pour chacune : le profil proposé, la stratégie appliquée, et le résultat
   (tableau). Aucune vidéo réelle, aucune dans Git.
3. controle-c8.mp4 (60 s, SN Boys, local), plus 3 extraits annotés aux
   endroits où C7 se trompait (environ t = 15 s, 27 s, et un grand
   panoramique).

══ ÉTAPE 5 — TES TESTS DE BOUT EN BOUT (D-20) ══
Préview C8, workers lancés, comptes synthétiques UNIQUEMENT, clips
synthétiques :
1. Import avec la réponse « À la main » : la stratégie proposée est affichée,
   puis le tracé de la ligne, la détection et les 3 images de contrôle.
2. Import d'un clip fixe sans réponse : le profil fixe est proposé, puis le
   contour.
3. « Terrain fermé » : aucune délimitation demandée, et les tuiles s'affichent.
4. Worker GPU arrêté → « En attente du moteur d'analyse » ; relancé →
   « Détection en cours », puis fini.
5. Un ancien match C7 au contour 'polygon' s'affiche toujours sans erreur.
Une capture par test (PNG < 300 Ko, sans personnes réelles), dans
docs/relais/captures/c8/, et un tableau OK/KO.

══ ÉTAPE 6 — CLÔTURE ══
1. relais-check --full : tout doit être vert. CI GitHub VERTE sur le SHA final :
   copie la ligne pytest du job worker.
2. ECARTS : E-039, E-041, E-042 et E-043 → RÉSOLU, ou RÉSOLU PARTIELLEMENT,
   avec leurs chiffres. RECOPIE les intitulés depuis ECARTS.md (E-040).
3. docs/09-captation.md (nouveau) : les 5 profils, comment l'application
   choisit, et ce que l'utilisateur gagne à filmer en plan fixe. C'est la base
   d'une future page d'aide « Bien filmer son match ».
4. PASSATION, JOURNAL (« C8 »), LANCER-LE-WORKER.md.
5. Dernier commit : « relais: passation cycle C8 », puis push. PR
   c8-terrain-v2 → main, NON fusionnée.
6. netlify deploy --alias c8-<sha court> du SHA FINAL, JAMAIS --prod.

══ POINTS D'ARRÊT ══
Mise en production · dépense ou création de compte · migration autre que
0019 · modification d'une migration verrouillée · licence autre que
MIT/Apache/BSD · PML ou AGPL · reconnaissance faciale · vidéo SN Boys sur la
plateforme · compte de Miad dans les tests · suppression de données réelles ·
SSO Netlify · conflit · SHA de départ inattendu · même erreur 3 fois.

══ RAPPORT (pour Claude, via Miad) ══
Format docs/relais/MODELE-RAPPORT.md, avec ses 10 sections. Copie les
chiffres et les intitulés DEPUIS les fichiers, jamais de mémoire.
« À TESTER PAR MIAD », 3 actions au plus :
1. regarder controle-c8.mp4 et les 3 extraits : plus aucun joueur du match
   grisé à tort ? la ligne suit-elle la ligne blanche ?
2. sur son téléphone, importer à nouveau SON match de 1 min 29 en répondant
   « À la main », accepter ou corriger la stratégie proposée, puis juger les
   3 images de contrôle ;
3. s'il a une vidéo filmée en plan fixe (trépied) ou en terrain fermé,
   l'importer pour voir le profil proposé.
```
