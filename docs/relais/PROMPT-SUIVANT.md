# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur

> Écrit par Claude. Il remplace le précédent. Le studio C10 a été construit par
> Claude (`96f8dda`, PR #8 en brouillon, CI verte). Le constructeur suivant est
> **Antigravity** (Gemini), qui découvre le projet : ce prompt se suffit à
> lui-même, mais les fichiers du dépôt font foi.

```
RELAIS SUNU MATCH — CYCLE C11 « SUNU MATCH STUDIO : APPLICATION LOCALE + ESSAIS RÉELS »

Tu es le CONSTRUCTEUR. Tu découvres ce projet. Voici les rôles :
- Claude est l'architecte-contrôleur. Il écrit les prompts et vérifie ton travail
  sur GitHub, jamais sur parole.
- Miad décide, juge à l'œil et transporte les messages. Il ne code pas.
  Ne lui pose que des questions qu'il peut trancher.
- Kimi, GPT et OpenCode ont été constructeurs avant toi, et Claude a construit
  C10. Ce qui n'est pas poussé sur GitHub n'existe pas.

══ 0. AVANT TOUT (arrête-toi si un point échoue) ══
1. Le dossier de travail est C:\dev\sunu-match et rien d'autre.
   `git rev-parse --show-toplevel` doit répondre C:/dev/sunu-match.
   Le dossier C:\Users\momoj contient un dépôt Git égaré, sur la branche
   « sprint-1b-exec ». N'y touche pas.
   Si ton espace de travail est ouvert sur ce dossier : arrête-toi et dis-le
   à Miad.
2. Récupère la branche c10-studio :
     git fetch origin
     git switch c10-studio
     git pull --ff-only
   Le dernier commit doit être « relais: prompt C11 (Antigravity) + D-34 ».
   Ensuite, `git status` doit être propre.
3. Lis, dans cet ordre :
   - RELAIS.md : protocole, hiérarchie de vérité, points d'arrêt ;
   - AGENTS.md : règles du produit ;
   - docs/relais/PASSATION.md, puis DECISIONS.md (D-01 à D-34) ;
   - docs/relais/ECARTS.md (au moins E-035, E-047, E-049, E-050) ;
   - docs/adr/006-appartenance-au-match-carte-et-calibration.md, avec son
     amendement 1 ;
   - docs/relais/MODELE-RAPPORT.md.
   Puis inscris-toi comme détenteur dans PASSATION.md, cycle C11, « en cours ».
   Commit « relais: prise du bâton C11 », puis push.
4. Python du worker : C:\dev\sunu-match\worker\.venv (Python 3.12, torch CUDA,
   RF-DETR 1.12.1, trackers 2.7.1 installé en --no-deps). La carte graphique
   est une RTX 4070 Laptop. `nvidia-smi` échoue sur ce PC (E-036) et c'est
   normal : vérifie CUDA avec torch.
   Lance :
     .\worker\.venv\Scripts\python.exe -m pytest worker -q -m "not gpu"
   puis `npm test`. Les deux doivent être verts avant que tu ne modifies quoi
   que ce soit.

══ LE PROJET EN BREF ══
SUNU MATCH (eAfrica Vision) est une PWA et un SaaS. Ils transforment la vidéo
d'un match de foot amateur sénégalais en statistiques, vue tactique 2D et
clips.

Stack :
- React 18, TypeScript, Vite, Tailwind et PWA, sur Netlify (site
  « sunu-match », déployé à la main par le CLI, jamais relié à Git) ;
- Supabase (projet vxhxqqcsumbnazxourqe, Postgres avec RLS, 20 migrations
  verrouillées) ;
- worker Python 3.12 (FFmpeg, OpenCV, RF-DETR Apache 2.0, ByteTrack), qui
  tourne sur la carte graphique du PC de Miad (D-17).

Ce qui marche déjà :
- connexion Google et rôles ;
- captation par segments et import ;
- ingestion automatique (aperçu H.264) ;
- détection locale sur la carte graphique ;
- carte du complexe et calibration par repères (ADR-006) ;
- studio d'analyse local (C10).

Le problème central :
- la vidéo SN Boys est filmée À LA MAIN, en plan serré, avec un 2ᵉ match en
  arrière-plan ;
- le recalage automatique ne s'accroche pas (E-049) ;
- la V1 passe donc par une configuration GUIDÉE (D-32) : l'utilisateur touche
  3 repères (4 si le poste est inconnu, D-31) ; le plan fixe et en hauteur est
  recommandé ;
- avec une caméra à la main, on pose des repères à plusieurs instants (E-050).

══ CE QUE C10 A LIVRÉ (à réutiliser, pas à réécrire) ══
Le studio d'analyse local se lance avec :
  python -m eav.studio VIDEO [--venue-map carte.json] [--format 8x8] [--out dossier]

Ses fichiers :
- worker/src/eav/studio/analysis.py : équipes par couleur du torse, sans la
  tête ; statistiques branchées sur events.py et geometry.py ; studio.json.
  Chaque chiffre porte sa confiance et sa source, avec la mention
  « indicatif » ou « non mesurable » quand il le faut.
- worker/src/eav/studio/server.py : serveur lié à 127.0.0.1, lecture vidéo
  par morceaux (Range), API /api/setup, /api/frame.jpg, /api/preview,
  /api/config, /api/status et /api/teams.
- worker/src/eav/studio/__main__.py : aperçu, puis configuration guidée, puis
  run_detect (avec les repères et la carte), puis build_studio, et enfin
  player.html et rapport.html.
- worker/src/eav/studio/static/ :
  - setup.html (configuration guidée) ;
  - player.html (vidéo avec surimpressions, statistiques en direct, vue 2D,
    frise, correction des équipes) ;
  - rapport.html (imprimable en PDF) ;
  - studio-common.js et studio.css.

Les tests sont dans worker/tests/test_studio*.py (dont un test de bout en bout
avec un faux détecteur) et dans tests/studio-common.spec.ts.

Ce qui n'a JAMAIS été prouvé : le studio sur une vraie vidéo, avec la vraie
détection sur la carte graphique.

══ OBJECTIF C11 ══
A. Faire du studio une APPLICATION qui se lance d'un double-clic sur le PC
   (décision D-34).
B. La PROUVER sur de vraies vidéos, toi-même (D-20 : c'est le constructeur qui
   exécute les tests, pas Miad).

══ J1 — APPLICATION « SUNU MATCH Studio » (D-34) ══
Choix imposés, sans nouvelle dépendance :
- Fenêtre : Microsoft Edge en mode application
  (`msedge --app=http://127.0.0.1:PORT/ --new-window`), présent sur tout
  Windows 10/11. Repli : Chrome `--app`, sinon le navigateur par défaut.
  Pas d'Electron, pas de PyInstaller, pas de pywebview.
- Lancement sans console, par `worker\.venv\Scripts\pythonw.exe -m eav.studio.app`.
- scripts/installer-studio.ps1 crée deux raccourcis, sur le Bureau et dans le
  menu Démarrer :
  - nom « SUNU MATCH Studio » ;
  - icône .ico versionnée dans worker/src/eav/studio/static/ (logo simple,
    carré vert, initiales SM) ;
  - commande : pythonw … -m eav.studio.app.
  Le script est idempotent (on peut le relancer) et ne demande pas les droits
  administrateur.
- Le dossier des analyses est %USERPROFILE%\Documents\SUNU MATCH Studio\ :
  - analyses\<nom-video>_<AAAAMMJJ-HHMM>\ : sortie actuelle du studio, plus
    une copie de configuration.json ;
  - complexes\*.json : cartes du complexe réutilisables (ADR-006). Au premier
    lancement, importe data\venues\*.json s'ils existent.
  - studio.log : journal de l'application, en rotation, 5 Mo au plus.
- Écran d'ACCUEIL (nouvelle page, JavaScript sans dépendance, même style que
  studio.css) :
  - bouton « Nouvelle analyse » : le serveur ouvre la boîte de dialogue
    Windows pour choisir la vidéo (tkinter.filedialog, dans un fil dédié ;
    jamais un champ <input type=file>, qui ne donne pas le chemin) ;
  - choix d'une carte de complexe enregistrée ou « nouveau complexe »,
    puis format du match ;
  - puis le parcours existant : setup.html, analyse, lecteur ;
  - « Mes analyses » : liste avec date, durée, qualité (pastille
    fiable/indicatif) et boutons Lecteur, Rapport, Ouvrir le dossier,
    Supprimer. Pour supprimer : confirmation, puis le dossier part dans la
    corbeille. JAMAIS d'effacement définitif.
- PROGRESSION RÉELLE pendant l'analyse :
  - étapes « aperçu », « détection », « statistiques » ;
  - pourcentage et temps restant estimé ;
  - ajoute à run_detect un paramètre facultatif on_progress(fraction, message),
    None par défaut, sans changer son comportement ; un test le prouve ;
  - bouton « Annuler » : arrêt propre et dossier marqué « interrompu ».
- Une seule instance :
  - un 2ᵉ double-clic rouvre la fenêtre sur l'instance déjà lancée (fichier de
    verrou avec le port, dans le dossier des analyses) ;
  - l'application s'arrête seule quand aucune page n'a donné signe de vie
    depuis 60 s (battement envoyé toutes les 10 s) ET qu'aucune analyse ne
    tourne.
- Toute erreur s'affiche dans la fenêtre, en français, avec la fin du journal.
  Jamais d'écran blanc.
- La commande `python -m eav.studio VIDEO …` doit continuer de marcher, et ses
  tests aussi.

Tests J1 :
- pytest : bibliothèque des analyses (liste, suppression vers la corbeille
  simulée), verrou d'instance unique, arrêt sur absence de battement,
  on_progress, choix du navigateur (Edge, Chrome, défaut ; simulés).
- vitest : logique de l'écran d'accueil (tri, pastille de qualité).
- CI verte (ruff, pytest « not gpu », eslint, typecheck, vitest).

══ J2 — ESSAIS RÉELS, PAR TOI (D-20), SUR LA CARTE GRAPHIQUE ══
1. Lance scripts/installer-studio.ps1, puis l'application par son raccourci.
   Fais une capture de l'accueil.
2. SN Boys :
   - vidéo data\out\snboys\proxy.mp4 ; carte data\venues\snboys.json
     (terrain loué = quart sud-est, poste connu) ; format 8x8 ;
   - profil « à la main » ;
   - pose toi-même les repères, en regardant les images, à au moins 4
     instants répartis sur la vidéo (3 repères chacun, jamais alignés) ;
   - valide chaque instant avec « Vérifier les lignes » : écart inférieur à
     15 px, et lignes blanches sur les lignes peintes ;
   - lance l'analyse. Mesure : durée, part calibrée, médiane des pistes,
     équipes, nombre de passes, tirs et buts, avec leur confiance.
3. Vidéo tactique (plan fixe, large, en hauteur) : MIAD la télécharge
   lui-même pour des tests locaux. Demande-lui son chemin.
   Ne la télécharge JAMAIS toi-même.
   Même essai, en profil « plan fixe », avec une seule série de repères.
4. Pour chaque vidéo :
   - ouvre le lecteur et le rapport ;
   - lis la vidéo 30 s : les cadres suivent-ils ? les couleurs d'équipe
     sont-elles justes ? le point de la vue 2D est-il au bon endroit ?
   - corrige 2 pistes d'équipe et vérifie le recalcul ;
   - imprime le rapport en PDF.
   Les captures vont dans docs/relais/captures/c11/ (PNG de moins de 300 Ko,
   AUCUN visage lisible : floute ou recadre). Les vidéos, le PDF et data/
   restent hors de Git.
5. Chaque défaut constaté va dans un écart E-051 et suivants (ECARTS.md, même
   format). Corrige ce qui est dans le périmètre du studio. Le reste est
   seulement consigné.

══ INTERDITS (absolus) ══
- Rien n'est envoyé sur la plateforme ni sur Internet. Le serveur n'écoute
  que sur 127.0.0.1.
- Aucune vidéo, aucun fichier de data/, aucun journal complet dans Git.
- Pas de reconnaissance faciale. L'identité ne dure que le temps d'un match.
- Nouvelles dépendances : licences MIT, Apache ou BSD seulement, et aucune
  dans ce cycle sans accord de Claude.
  Jamais Ultralytics/YOLO (AGPL). Jamais rfdetr[plus].
- Aucune migration. Ne touche à aucune migration verrouillée.
- Jamais `netlify deploy --prod`. Ni Supabase ni Netlify ne sont touchés dans
  ce cycle.
- Ne fusionne AUCUNE PR : c'est le geste de Miad. Pousse sur c10-studio
  seulement ; la PR #8 (brouillon) se met à jour toute seule.
- Secrets : ne lis pas .env à voix haute, ne colle aucune clé dans une
  conversation ou dans un fichier versionné.
  N'utilise jamais le compte Google de Miad. Ne tape jamais de mot de passe
  ni de code 2FA.
- Ne télécharge aucune vidéo YouTube ni aucune diffusion protégée.
- Ne contourne pas un refus d'outil ou de sécurité : arrête-toi et signale-le.
- Prix, s'il en apparaît : toujours HT.

══ POINTS D'ARRÊT (tu t'arrêtes, tu écris pourquoi, tu demandes à Miad) ══
- Un test vert est devenu rouge et tu ne sais pas pourquoi.
- Une décision de DECISIONS.md ou une règle d'AGENTS.md te semble fausse :
  dis-le AVANT de coder.
- La tâche dépasse 10 fichiers par jalon : propose un découpage.
- Il faut une dépense, une nouvelle dépendance ou une donnée personnelle.

══ FIN DE CYCLE ══
- PASSATION.md réécrit :
  - état prouvé ;
  - commande de lancement ;
  - « Détenteur : rendu à Claude ».
- Une ligne C11 dans JOURNAL.md.
- `node scripts/relais-check.mjs --full` exécuté, et sa sortie recopiée.
- CI verte sur le dernier commit poussé.
- Rapport à Claude au format MODELE-RAPPORT.md. Les chiffres sont RECOPIÉS
  depuis les fichiers et les sorties de commande, jamais de mémoire.
  « Déclaré, non vérifié » pour tout ce que tu n'as pas prouvé.
- « À TESTER PAR MIAD » : 2 actions au plus, par exemple :
  1. double-clic sur « SUNU MATCH Studio », puis ouvrir l'analyse SN Boys ;
  2. regarder le lecteur 1 minute et dire si les cadres et les couleurs sont
     justes.
```
