# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur

> Écrit par Claude. Il remplace le précédent (prévu pour Antigravity, qui n'a
> rien poussé : erreur de capacité). Constructeur de C11 : **GPT (Codex)**,
> D-35. Le périmètre est élargi à la demande de Miad : le studio devient le
> **logiciel complet SUNU MATCH en local**, pour tous les formats et toutes
> les caméras qui donnent une vue nette du jeu.

```
RELAIS SUNU MATCH — CYCLE C11 « SUNU MATCH STUDIO : LE LOGICIEL COMPLET EN LOCAL »

Tu es le CONSTRUCTEUR. Les rôles :
- Claude est l'architecte-contrôleur : il écrit les prompts et vérifie sur
  GitHub, jamais sur parole.
- Miad décide, juge à l'œil et transporte les messages. Il ne code pas.
  Ne lui pose que des questions qu'il peut trancher.
- Kimi, GPT et Claude ont construit les cycles précédents. Ce qui n'est pas
  poussé sur GitHub n'existe pas.

══ 0. AVANT TOUT (arrête-toi si un point échoue) ══
1. Travaille UNIQUEMENT dans C:\dev\sunu-match.
   `git rev-parse --show-toplevel` doit répondre C:/dev/sunu-match.
   Deux autres dossiers ne sont PAS le projet et tu n'y touches pas :
   - C:\Users\momoj : dépôt égaré, branche sprint-1b-exec ;
   - C:\Users\momoj\OneDrive\Desktop\SUNU MATCH : ancienne copie (D-04).
2. Récupère la branche :
     git fetch origin
     git switch c10-studio
     git pull --ff-only
   Le dernier commit doit être « relais: prompt C11 pour GPT + D-35 ».
   `git status` doit être propre. Les fichiers ignorés (data/, .venv) ne
   comptent pas.
   Si Miad a un studio en cours dans une fenêtre PowerShell, demande-lui de
   le fermer (Ctrl+C).
3. Lis, dans cet ordre :
   - RELAIS.md (protocole, points d'arrêt) ;
   - AGENTS.md (règles du produit) ;
   - docs/relais/PASSATION.md, puis DECISIONS.md (D-01 à D-35) ;
   - docs/relais/ECARTS.md (au moins E-035, E-047, E-049, E-050) ;
   - docs/adr/006-appartenance-au-match-carte-et-calibration.md, avec son
     amendement 1 ;
   - docs/relais/MODELE-RAPPORT.md.
   Puis inscris-toi comme détenteur dans PASSATION.md, cycle C11, « en cours ».
   Commit « relais: prise du bâton C11 (GPT) », puis push.
4. Python du worker : C:\dev\sunu-match\worker\.venv (Python 3.12, torch CUDA,
   RF-DETR 1.12.1, trackers 2.7.1 installé en --no-deps). La carte graphique
   est une RTX 4070 Laptop. `nvidia-smi` échoue sur ce PC (E-036) et c'est
   normal : vérifie CUDA avec torch.
   Lance :
     .\worker\.venv\Scripts\python.exe -m pytest worker -q -m "not gpu"
   puis `npm test`. Les deux doivent être verts AVANT toute modification.

══ LE PROJET EN BREF ══
SUNU MATCH (eAfrica Vision) transforme la vidéo d'un match de foot amateur en
statistiques, vue tactique 2D, clips et diffusion.

Deux formes, UN SEUL moteur d'analyse (worker/src/eav) :
1. la plateforme EN LIGNE : PWA React 18/TS/Vite/Tailwind sur Netlify
   (« sunu-match », déployée par le CLI, jamais reliée à Git), plus Supabase
   (projet vxhxqqcsumbnazxourqe, 20 migrations verrouillées) ;
2. le logiciel LOCAL « SUNU MATCH Studio » : objet de ce cycle. Il tourne sur
   le PC, sur la carte graphique, et rien n'est envoyé.

Ce qui marche déjà :
- détection RF-DETR et suivi ByteTrack ;
- calibration par repères (ADR-006, D-31) ;
- équipes par couleur du torse ;
- événements (events.py) et mesures (geometry.py).

Leçon des essais (E-049) : une caméra à la main en plan serré se recale mal.
D'où la règle :
- la V1 passe par une configuration GUIDÉE (D-32) : des repères touchés sur
  l'image ;
- avec une caméra qui bouge, on pose des repères à plusieurs instants (E-050).
- PRINCIPE N° 1 : chaque chiffre porte sa confiance et sa source.
  « Indicatif » ou « non mesurable » plutôt qu'un chiffre faux.

══ CE QUE C10 A LIVRÉ (réutilise, ne réécris pas) ══
Commande : python -m eav.studio VIDEO [--venue-map carte.json] [--format 8x8] [--out dossier]

worker/src/eav/studio/ :
- analysis.py : équipes, statistiques, studio.json ;
- server.py : 127.0.0.1, lecture par morceaux (Range), /api/setup,
  /api/frame.jpg, /api/preview, /api/config, /api/status, /api/teams ;
- __main__.py : aperçu, puis configuration, puis run_detect, puis
  build_studio ;
- static/ :
  - setup.html : parcours guidé, repères à plusieurs instants, aperçu des
    lignes projetées ;
  - player.html : vidéo avec surimpressions, statistiques en direct, vue 2D,
    frise, correction des équipes ;
  - rapport.html : imprimable en PDF.

Tests : worker/tests/test_studio*.py et tests/studio-common.spec.ts.
JAMAIS prouvé : une vraie vidéo avec la vraie détection.
Limites connues :
- gabarits de lignes full_11 et full_7 seulement ;
- détection sur l'aperçu 720p (trop petit pour un 11 contre 11 filmé large) ;
- la configuration suppose un « terrain loué » dans un grand terrain.

══ OBJECTIF C11 ══
Un vrai logiciel Windows :
- icône, fenêtre, double-clic ;
- on choisit une vidéo, il fait tout le travail ;
- il traite les matchs de TOUS les formats, filmés par TOUTE caméra qui donne
  une vue nette du jeu.
Et tu le PROUVES toi-même sur de vraies vidéos (D-20).

══ J1 — L'APPLICATION « SUNU MATCH Studio » (D-34) ══
Choix imposés, sans nouvelle dépendance :
- Fenêtre :
  - Microsoft Edge en mode application :
    `msedge --app=http://127.0.0.1:PORT/ --new-window` ;
  - repli : Chrome `--app`, puis le navigateur par défaut ;
  - pas d'Electron, pas de PyInstaller (torch CUDA ferait plusieurs Go), pas
    de pywebview.
- Lancement sans console : `worker\.venv\Scripts\pythonw.exe -m eav.studio.app`.
- Installation : « Installer SUNU MATCH Studio.cmd » à la racine du dépôt.
  Un double-clic lance scripts/installer-studio.ps1. Ce script :
  - vérifie le venv, torch avec CUDA et FFmpeg, et dit en français ce qui
    manque, sans rien installer de lui-même ;
  - crée les raccourcis Bureau et menu Démarrer « SUNU MATCH Studio »
    (icône .ico versionnée dans static/ : carré vert, « SM ») ;
  - est idempotent et n'exige pas les droits administrateur.
- Dossier de l'utilisateur : %USERPROFILE%\Documents\SUNU MATCH Studio\ :
  - analyses\<nom-video>_<AAAAMMJJ-HHMM>\ ;
  - complexes\*.json : terrains réutilisables (ADR-006). Au premier
    lancement, importe data\venues\*.json ;
  - studio.log : en rotation, 5 Mo au plus.
- ACCUEIL (JavaScript sans dépendance, même style que studio.css) :
  - « Nouvelle analyse » :
    - le serveur ouvre la boîte de dialogue Windows pour choisir la vidéo
      (tkinter.filedialog, dans un fil dédié ; jamais <input type=file>) ;
    - puis l'écran « Le match » (J2) ;
    - puis setup.html, l'analyse et le lecteur.
  - « Mes analyses » : liste avec date, durée, format, pastille de qualité
    (fiable ou indicatif), et les boutons Lecteur, Rapport, Ouvrir le dossier
    et Supprimer. Supprimer demande une confirmation et envoie à la
    CORBEILLE : jamais d'effacement définitif.
  - « Mes terrains » : voir, renommer et dupliquer les complexes.
- PROGRESSION RÉELLE :
  - étapes « préparation », « détection », « statistiques », avec
    pourcentage et temps restant ;
  - ajoute à run_detect un paramètre facultatif on_progress(fraction,
    message), None par défaut, sans changer le comportement ; un test le
    prouve ;
  - bouton « Annuler » : arrêt propre, dossier marqué « interrompu ».
- Instance unique : un 2ᵉ double-clic rouvre la fenêtre (verrou avec le
  port). Arrêt automatique quand aucune page n'a donné signe de vie depuis
  60 s (battement toutes les 10 s) ET qu'aucune analyse ne tourne.
- Toute erreur s'affiche en français dans la fenêtre, avec la fin du
  journal. Jamais d'écran blanc.
- `python -m eav.studio VIDEO …` continue de marcher, ses tests aussi.

══ J2 — TOUS LES FORMATS, TOUTES LES CAMÉRAS ══
Écran « Le match », avant setup.html.

FORMAT, avec des préréglages modifiables :
- 11x11 :
  - terrain de 90 à 120 × 45 à 90 m ; 105 × 68 par défaut ;
  - gabarit full_11.
- 9x9, 8x8, 7x7, 5x5 :
  - gabarits proportionnés et bornés, comme le fait marking_segments ;
  - ajoute les gabarits manquants (full_9, full_5).
- Futsal :
  - 40 × 20 m ;
  - gabarit futsal : surface en arcs de 6 m, point à 6 m, 2ᵉ point à 10 m.
- Personnalisé : dimensions libres, gabarit « aucun » ou le plus proche.
- Nombre de joueurs attendus : expected_from_format, à compléter pour tous
  les formats.

TERRAIN :
- « Le match occupe tout le terrain » est le choix PAR DÉFAUT : le polygone
  du match est le terrain entier.
- « Une partie d'un grand terrain » : c'est le cas SN Boys, avec le terrain
  loué sur un schéma.
- Un complexe enregistré peut être réutilisé.

CAMÉRA : profils avec leur consigne de repères (D-31, D-32) :
a) caméra tactique fixe, large et en hauteur : UNE série de repères suffit.
   C'est le profil recommandé.
b) caméra de diffusion qui suit le jeu (panoramique, zoom) : repères à
   plusieurs instants, et au moins une série après chaque changement de plan.
c) drone ou vue du dessus : les 4 coins du terrain ; homographie.
d) caméra à la main : repères à plusieurs instants (toutes les 20 à 30 s).
Le poste de caméra reste facultatif : 3 repères s'il est connu, 4 sinon.

RÉSOLUTION D'ANALYSE (indispensable pour un 11 contre 11 filmé large) :
- La détection tourne sur la vidéo d'ORIGINE, jusqu'en 1080p, et non sur
  l'aperçu 720p. L'aperçu sert seulement à l'affichage. Les coordonnées sont
  ramenées à l'échelle de l'aperçu pour le lecteur.
- Découpage en TUILES quand les joueurs sont petits (hauteur médiane des
  boîtes inférieure à 40 px à l'échelle d'analyse) :
  - 2×2 tuiles avec 15 % de recouvrement, fusionnées par NMS ;
  - le ballon est cherché sur toutes les tuiles ;
  - implémentation maison avec numpy, sans nouvelle dépendance.
- Mesure, AVANT et APRÈS, sur la vidéo tactique (J3) : personnes détectées
  par image (attendu : 22 joueurs + arbitres), visibilité du ballon, durée.
  Les résultats vont dans docs/bench.md.

ÉQUIPES pour 22 joueurs et plus : 2 équipes, et « autres » (arbitres,
gardiens). Un gardien peut être rattaché à une équipe à la main dans le
lecteur, comme aujourd'hui.

Tests J2 :
- gabarits par format (proportions et bornes) ;
- polygone « terrain entier » ;
- tuiles : fusion NMS, coordonnées remises à l'échelle, sur des boîtes
  synthétiques ;
- expected_from_format pour chaque format ;
- profils de caméra : nombre de repères exigé.

══ J3 — ESSAIS RÉELS, PAR TOI (D-20), SUR LA CARTE GRAPHIQUE ══
1. Double-clique « Installer SUNU MATCH Studio.cmd », puis le raccourci du
   Bureau. Fais une capture de l'accueil.
2. Vidéo TACTIQUE : 11 contre 11, plan fixe et large.
   - MIAD la télécharge lui-même pour des tests locaux. Demande-lui son
     chemin. Ne la télécharge JAMAIS toi-même.
   - Profil a) ; format 11x11 ; terrain entier ; une série de repères.
   - Avant de lancer, valide « Vérifier les lignes » : écart inférieur à
     15 px, et lignes blanches sur les lignes peintes.
3. SN Boys :
   - vidéo data\out\snboys\proxy.mp4 ; complexe data\venues\snboys.json
     (terrain loué = quart sud-est, poste connu) ; format 8x8 ;
   - profil d) ; repères à au moins 4 instants.
4. Pour chaque vidéo, relève :
   - durée d'analyse, part calibrée, médiane des pistes ;
   - personnes par image, équipes ;
   - passes, tirs et buts avec leur confiance.
   Puis :
   - lis 30 s : les cadres suivent-ils ? les couleurs sont-elles justes ? la
     vue 2D est-elle au bon endroit ?
   - corrige 2 pistes, puis vérifie le recalcul ;
   - imprime le rapport en PDF.
   Les captures vont dans docs/relais/captures/c11/ (PNG de moins de 300 Ko,
   AUCUN visage lisible). Les vidéos, le PDF et data/ restent hors de Git.
5. Chaque défaut va dans un écart E-051 et suivants (même format).
   Tu corriges ce qui est dans le périmètre. Le reste est consigné.

══ INTERDITS (absolus) ══
- Rien n'est envoyé sur Internet ni sur la plateforme. Le serveur n'écoute
  que sur 127.0.0.1.
- Aucune vidéo, aucun fichier de data/, aucun journal complet dans Git.
- Pas de reconnaissance faciale. L'identité ne dure que le temps d'un match.
- Nouvelles dépendances :
  - aucune dans ce cycle sans l'accord de Claude ;
  - licences MIT, Apache ou BSD seulement ;
  - jamais Ultralytics/YOLO (AGPL), jamais rfdetr[plus] (D-18).
- Aucune migration. Ne touche à aucune migration verrouillée.
- Jamais `netlify deploy --prod`. Ni Supabase ni Netlify ne sont touchés dans
  ce cycle.
- Ne fusionne AUCUNE PR : c'est le geste de Miad. Pousse sur c10-studio
  seulement ; la PR #8 (brouillon) se met à jour toute seule.
- Secrets : ne colle aucune clé nulle part. N'utilise jamais le compte Google
  de Miad. Ne tape jamais de mot de passe ni de code 2FA.
- Ne télécharge aucune vidéo YouTube ni aucune diffusion protégée.
- Ne contourne jamais un refus d'outil ou de sécurité.
- Prix, s'il en apparaît : toujours HT.

══ POINTS D'ARRÊT (tu t'arrêtes, tu écris pourquoi, tu demandes) ══
- Un test vert est devenu rouge sans explication.
- Une décision ou une règle te semble fausse : dis-le AVANT de coder.
- Plus de 10 fichiers par jalon : propose un découpage.
- Il faut une dépense, une nouvelle dépendance ou une donnée personnelle.
- Ton crédit va manquer : pousse ce qui est vert, écris la passation, arrête.

══ FIN DE CYCLE ══
- PASSATION.md réécrit :
  - état prouvé ;
  - installation et lancement ;
  - « Détenteur : rendu à Claude ».
- Une ligne C11 dans JOURNAL.md.
- `node scripts/relais-check.mjs --full` : sortie recopiée.
- CI verte sur le dernier commit.
- Rapport au format MODELE-RAPPORT.md. Les chiffres sont RECOPIÉS des
  fichiers et des sorties de commande. « Déclaré, non vérifié » pour tout ce
  qui n'est pas prouvé.
- « À TESTER PAR MIAD », 2 actions au plus :
  1. double-clic sur « SUNU MATCH Studio », puis ouvrir l'analyse de la vidéo
     tactique ;
  2. regarder le lecteur 1 minute : cadres, couleurs, vue 2D justes ?
```

## AVENANT C11 — J4 « reprise » et arbitrage d'E-052 (D-37)

> Écrit par Claude après le rapport C11 du 02/12 (17 h 16, `0f68e7c`). À coller
> au constructeur qui détient C11. Il s'ajoute au prompt ci-dessus ; tout le
> reste (interdits, points d'arrêt, D-36, fin de cycle) reste valable.

```
AVENANT C11 — J4 « REPRISE APRÈS PAUSE OU ARRÊT » ET J3 ARBITRÉ (D-37)

Départ : git pull --ff-only sur c10-studio. Le commit « relais: avenant C11 J4 + prompt C12 (D-37, D-38) » doit être présent.
Contrôle de Claude sur 0f68e7c : J1 et J2 VALIDÉS (125 tests worker et 44 tests JS repassés par Claude, serveur sur 127.0.0.1, suppression vers la Corbeille).

══ E-053 À VÉRIFIER EN PREMIER ══
GitHub Actions ne s'est plus déclenché depuis 38e621f : aucune exécution pour e454ea6, 9ccb486, 7f20ee8, 70c23d3 ni 0f68e7c.
Ouvre l'onglet Actions du dépôt dans le navigateur et dis ce que tu y vois (exécutions en attente, workflow désactivé, alerte).
Ne modifie pas le workflow sans le signaler. Si un commit vide relance la CI, c'est permis : `git commit --allow-empty -m "ci: relance"`.

══ E-052 ARBITRÉ (D-37) ══
- La vidéo tactique fournie (640 × 360, 99 min 27 s, caméra qui bouge) est testée sous le profil b) « Diffusion », et non en plan fixe.
- Pour les mesures J3 (gabarit, tuiles avant et après, lecteur, corrections, PDF), crée un extrait local de 10 min, hors Git :
    ffmpeg -ss 600 -t 600 -i <vidéo> -c copy data\local\tactique-10min.mp4
  Repères : au moins une série par plan, plus une toutes les 30 s environ.
- La basse résolution est notée dans le rapport. Les chiffres concernés restent marqués « indicatif ».
- La vidéo complète de 99 min sert à l'essai d'endurance et de reprise de J4.
- Si Miad a une vidéo en 1080p, plan fixe et large, elle s'ajoute. Ce n'est pas bloquant.

══ J4 — REPRENDRE APRÈS UNE PAUSE OU UN ARRÊT IMMÉDIAT (demande de Miad) ══
But : une analyse de 1 h 40 ne repart JAMAIS de zéro, quelle que soit la cause de l'arrêt : bouton Pause ou Arrêter, fenêtre fermée, plantage, coupure de courant, redémarrage de Windows.

1. L'analyse tourne dans un PROCESSUS ENFANT (multiprocessing), pas dans le serveur.
   - Le serveur et l'accueil restent vivants si l'analyse plante.
   - « Arrêter » peut tuer l'analyse tout de suite sans fermer l'application.
2. TRONÇONS :
   - le travail long (détection sur la carte graphique) est découpé en tronçons d'environ 30 s de vidéo ;
   - chaque tronçon terminé est écrit de façon ATOMIQUE (fichier temporaire, puis renommage) dans analyses\<…>\reprise\ : boîtes, scores, ballon et calibration par image ;
   - un tronçon incomplet ou illisible est ignoré, puis refait.
   - Le suivi, l'appartenance et les statistiques sont recalculés à partir des tronçons : c'est rapide et déterministe.
   - Si le découpage oblige à toucher run_detect, ajoute des paramètres facultatifs sans changer son comportement par défaut. Les tests existants doivent rester verts.
3. ÉTAT :
   - analyses\<…>\etat.json contient : phase, tronçons faits, empreinte de la vidéo (taille, date, durée), empreinte de la configuration (configuration.json et version du moteur).
   - Si une empreinte a changé, la reprise est REFUSÉE. On propose alors « Recommencer ».
   - L'étape de préparation (aperçu FFmpeg) écrit dans un fichier temporaire puis le renomme. Interrompue, elle recommence proprement.
4. BOUTONS :
   - Pause : termine le tronçon en cours, puis attend. La mémoire de la carte graphique est libérée (torch.cuda.empty_cache).
   - Reprendre.
   - Arrêter : immédiat, on perd au plus le tronçon en cours.
   - La progression affiche « reprise à 43 % » et recalcule le temps restant.
5. AU LANCEMENT : une section « Analyses interrompues » propose Reprendre, Recommencer ou Supprimer. Supprimer envoie à la Corbeille, après confirmation.
6. VEILLE : Windows ne se met pas en veille pendant une analyse (SetThreadExecutionState, avec ctypes de la bibliothèque standard). L'état normal revient à la pause, à l'arrêt ou à la fin.
7. TESTS (pytest, détecteur simulé, sans carte graphique) :
   - interruption après k tronçons (exception, puis processus tué), puis reprise : studio.json est IDENTIQUE à celui d'une analyse sans interruption (hors horodatages) ;
   - tronçon tronqué : il est refait ;
   - empreinte changée : reprise refusée ;
   - pause et reprise par l'API ;
   - veille (appel simulé).
8. ESSAI RÉEL (D-20), sur la vidéo complète de 99 min :
   - lance l'analyse ;
   - Pause pendant 1 min, puis Reprendre ;
   - vers 50 %, tue le processus d'analyse (Stop-Process) ;
   - ferme puis relance l'application, et clique Reprendre ;
   - mène l'analyse jusqu'au bout.
   Relève : durée totale, temps perdu à chaque interruption, tronçons refaits, et égalité des résultats avec une courte analyse témoin sans interruption (sur l'extrait de 10 min).
   Mets les chiffres dans docs/bench.md.

Fin de cycle inchangée :
- `node scripts/relais-check.mjs --full --sans-base` ;
- CI verte sur le dernier commit (voir E-053) ;
- passation ;
- rapport.
« À TESTER PAR MIAD », 2 actions au plus :
1. lancer une analyse, cliquer Pause, fermer la fenêtre, relancer, cliquer Reprendre ;
2. regarder le lecteur de l'extrait tactique 1 minute.
```
