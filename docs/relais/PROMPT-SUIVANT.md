# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> Écrit par Claude. Il fonctionne avec n'importe quel constructeur qui a accès au
> dossier du projet. Il remplace le précédent à chaque cycle.

```
RELAIS SUNU MATCH — CYCLE C8 « TERRAIN V2 » — constructeur : Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, écrit les prompts et
contrôle sur GitHub. Miad décide et juge à l'œil. Tu exécutes toi-même les
tests de bout en bout (D-20).

══ OÙ EN EST LE PROJET ══
SUNU MATCH : PWA de captation et d'analyse de matchs de foot amateur.
Dossier : C:\dev\sunu-match.
Fusionné dans main :
- C2-C6 : rôles, captation, ingestion automatique, détection RF-DETR sur le
  GPU local ;
- C7 : délimitation du terrain par contour, ByteTrack (trackers 2.7.1,
  Apache 2.0), bail court, tests de bout en bout par le constructeur.

Jugement de Miad sur C7 (01/12, 22 h 59, avec captures) :
- ✓ les personnes hors du contour sont bien grisées ;
- ✗ E-043 : le contour SUIVI est faux sur une bonne partie de la vidéo. Il
  change souvent et coupe le terrain, si bien que des joueurs du match sont
  grisés à tort ;
- ✗ E-042 : sur une vue partielle du terrain, un contour n'a pas de sens
  quand la caméra pivote. Et les points touchés dans le désordre font se
  croiser le contour ;
- ✗ E-041 : la fiche dit « Détection des joueurs en cours » alors que le job
  attend, faute de worker GPU lancé ;
- reste de C7 : E-039, le ballon recule de 48 à 32 %.

══ OBJECTIF DE C8 (D-23, D-24) ══
Remplacer le contour fermé par une LIGNE DE FOND raccrochée à la vraie ligne
blanche à chaque image. Montrer à l'utilisateur, DANS l'application, 3 images
de contrôle qu'il valide.
Rendre les statuts honnêtes, et récupérer le ballon.
PAS d'équipes, PAS de ré-identification : c'est C9.

══ ÉTAPE 0 — DÉMARRAGE STANDARD ══
1. git fetch origin. Dernier commit de origin/main attendu :
   « relais: prompt C8 », écrit par Claude. Sinon : ARRÊTE-TOI.
2. git checkout main, git pull --ff-only, puis git checkout -b c8-terrain-v2.
3. Lis PASSATION.md, DECISIONS.md (D-01 à D-24, acquises : D-23 est la
   spécification de ce cycle) et ECARTS.md (ouverts : E-035, E-039, E-041,
   E-042, E-043, plus les anciens).
4. Plan court (20 lignes au plus) dans « relais: reprise du cycle C8 »,
   puis exécution sans attendre.

══ ÉTAPE 1 — MIGRATION 0019 (la seule autorisée) ══
pitch_calibrations évolue SANS casser les calibrations existantes :
- kind : 'polygon', valeur héritée de C7, ou 'lines' ;
- far_line jsonb : 2 points ou plus, normalisés ;
- side_lines jsonb nullable : 0 à 2 lignes, chacune avec son côté ('left'
  ou 'right') ;
- match_side : 'below', valeur par défaut, ou 'above'. C'est le côté de la
  ligne de fond où se trouve le match.
Ajoute aussi la validation des formes et des tests contre la vraie base, sur
des comptes synthétiques :
- un joueur ne peut pas écrire ;
- une ligne d'un seul point est refusée ;
- une ancienne ligne 'polygon' reste lisible.
supabase db push, puis --update-lock (M1 = 19).

══ ÉTAPE 2 — INTERFACE (au doigt, sur téléphone d'abord) ══
1. « Délimiter le terrain » devient « Tracer la ligne du fond ».
   - Aide : « Touche 2 points ou plus sur la ligne blanche qui sépare ce
     match du terrain d'à côté (en général, la ligne la plus éloignée de la
     caméra). »
   - Les points sont reliés dans l'ordre gauche → droite automatiquement :
     plus aucun croisement possible.
   - Garde les boutons « Annuler le dernier point » et « Effacer », et le
     choix de l'image (début, milieu, fin).
2. Bouton facultatif « Ajouter une limite de côté » (gauche ou droite),
   seulement si une ligne latérale est visible.
3. Après validation et une fois la détection faite, la fiche affiche 3 IMAGES
   DE CONTRÔLE (début, milieu et fin), produites par le worker dans le bucket
   proxies :
   - la ligne suivie y est dessinée ;
   - les joueurs comptés sont en vert, les exclus en gris.
   Boutons « C'est bon » et « Corriger la ligne ».
4. E-041, statuts :
   - job queued → « En attente du moteur d'analyse — lance le worker GPU sur
     ton PC (voir l'aide) », avec un lien vers l'aide ;
   - running → « Détection en cours », avec l'avancement en % si le worker
     l'écrit dans jobs.progress, ou dans une colonne existante équivalente ;
     n'ajoute pas de colonne hors de 0019.
5. Tests vitest :
   - ordre automatique des points ;
   - au moins 2 points exigés ;
   - textes des statuts queued et running.

══ ÉTAPE 3 — WORKER : LIGNE RACCROCHÉE + EXCLUSIONS ══
a) Prédiction : la ligne de fond est propagée d'image en image par le
   mouvement de caméra. Garde le code de C7 (homographie ou affine), mais
   seulement comme PRÉDICTION.
b) Raccrochage : dans une bande de ±40 px autour de la ligne prédite, cherche
   la ligne blanche (masque des pixels blancs peu saturés, puis
   HoughLinesP ou LSD d'OpenCV, en Apache 2.0 ou BSD). Si un segment cohérent
   est trouvé (angle proche, assez long), la ligne s'y RACCROCHE.
   - Sinon : garde la prédiction et marque l'image « non raccrochée ».
   - Une image non raccrochée plus de 3 s après le dernier raccrochage
     → confiance basse, et pas de filtre ; c'est la dégradation gracieuse
     de C7.
c) Règle d'appartenance : une personne compte si ses pieds sont du côté
   match_side de la ligne de fond, et du bon côté des limites latérales
   s'il y en a.
d) Premier plan (D-23, point 4) : on exclut une boîte qui touche le bord de
   l'image ET dont la hauteur dépasse 2,5 fois la médiane des hauteurs. Elle
   est comptée à part, dans summary.json (foreground_excluded).
e) Ballon (E-039) : il n'est plus filtré image par image. Une piste de ballon
   compte si elle passe au moins une fois du côté du match ; les détections
   de ballon isolées hors du match sont écartées.
f) Le worker produit les 3 images de contrôle (JPEG < 200 Ko chacune) et
   écrit l'avancement.
g) summary.json ajoute :
   - lines_snap_rate (part des images raccrochées) ;
   - foreground_excluded ;
   - ball_visibility.
   La méthode « lines » est indiquée.
h) Tests pytest SANS GPU, sur des images synthétiques générées par le test :
   - une ligne blanche décalée par translation ou rotation → raccrochage
     retrouvé ;
   - ligne absente → repli, et image marquée ;
   - côté du match, en dessous et au-dessus ;
   - exclusion du premier plan ;
   - piste de ballon qui entre dans le match → gardée ; détection isolée
     hors du match → écartée.
   Garde les tests de C7 du polygone : le kind 'polygon' reste pris en charge.

══ ÉTAPE 4 — MESURE SN BOYS, EN LOCAL (D-11) ══
1. Sur UNE image extraite, place la ligne de fond du match principal : la
   ligne blanche qui le sépare du terrain du fond.
2. Relance la détection en local, avec --far-line "<points>" et
   --reference-ms <ms>.
3. bench.md, tableau C6 / C7 / C8 :
   - joueurs par image ;
   - part exclue ;
   - lines_snap_rate (cible ≥ 90 %) ;
   - images non fiables (cible < 5 %) ;
   - ballon visible (cible ≥ 45 %) ;
   - foreground_excluded ;
   - pistes (médiane, p90) ;
   - images par seconde.
   Si une cible n'est pas atteinte : dis-le et explique pourquoi.
4. controle-c8.mp4 (60 s, local), plus 3 extraits annotés pris à 3 endroits
   où C7 se trompait (environ t = 15 s, 27 s, et un grand panoramique).

══ ÉTAPE 5 — TES TESTS DE BOUT EN BOUT (D-20) ══
Préview C8, workers lancés, comptes synthétiques UNIQUEMENT, clip
synthétique. Si une vidéo d'essai a des lignes, génère-la avec des lignes
blanches.
1. Tracer la ligne : 2 points, puis la détection, puis les 3 images de
   contrôle affichées.
2. Worker GPU arrêté → « En attente du moteur d'analyse » (et NON « en
   cours ») ; worker relancé → « Détection en cours », puis fini.
3. « Corriger la ligne » → nouvelle détection, puis nouvelles images de
   contrôle.
4. Un ancien match C7 au contour 'polygon' s'affiche toujours sans erreur.
Une capture par test (PNG < 300 Ko, sans personnes réelles), dans
docs/relais/captures/c8/, et un tableau OK/KO dans le rapport.

══ ÉTAPE 6 — CLÔTURE ══
1. relais-check --full : tout doit être vert. CI GitHub VERTE sur le SHA final :
   copie la ligne pytest du job worker.
2. ECARTS : E-039, E-041, E-042 et E-043 → RÉSOLU, ou RÉSOLU PARTIELLEMENT,
   avec leurs chiffres. RECOPIE les intitulés depuis ECARTS.md : en C7, le
   rapport en avait mal recopié (E-040).
3. PASSATION, JOURNAL (« C8 »), LANCER-LE-WORKER.md.
4. Dernier commit : « relais: passation cycle C8 », puis push. PR
   c8-terrain-v2 → main, NON fusionnée.
5. netlify deploy --alias c8-<sha court> du SHA FINAL, JAMAIS --prod.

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
2. sur son téléphone, tracer la ligne du fond sur SON match de 1 min 29, puis
   juger les 3 images de contrôle ;
3. vérifier que le message d'attente s'affiche bien quand le worker GPU est
   éteint.
```
