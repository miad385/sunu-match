# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> **ÉTAT AU 01/12, 16 h 35 : AUCUN CYCLE À LANCER.** C6 est clôturé par Kimi et
> validé par Claude. On attend les tests de Miad sur la préview C6 et son
> jugement sur `controle.mp4`. Claude écrira ensuite le prompt C7. Un
> constructeur qui lit ce fichier dans cet état **ne fait rien** et le dit.
>
> Le prompt C6, exécuté, est conservé ci-dessous pour mémoire.

```
RELAIS SUNU MATCH — CYCLE C6 « DÉTECTION SUR LE GPU LOCAL » — constructeur : Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, écrit les prompts et
contrôle sur GitHub. Miad décide et teste.

══ OÙ EN EST LE PROJET ══
SUNU MATCH : PWA de captation et d'analyse de matchs de foot amateur.
Stack : React, Supabase, worker Python, Netlify.
Dossier : C:\dev\sunu-match (jamais OneDrive).
Fait et fusionné dans main :
- rôles et connexion Google (C2-C3) ;
- espaces, captation en segments de 60 s, relecture brute (C4) ;
- C5 : mise en file automatique, puis le worker LOCAL fait l'ingestion.
  Il produit l'aperçu MP4, les pics sonores et l'indice de stabilité, que
  l'équipe du match peut lire. CI verte, 45 tests worker, 0 ignoré.
Lancer le worker : docs/worker/LANCER-LE-WORKER.md.

══ OBJECTIF DE C6 ══
Détecter et suivre les joueurs et le ballon sur l'aperçu, avec la carte
NVIDIA du PC de Miad (D-17 : AUCUNE dépense). Mesurer la vitesse réelle, qui
servira à chiffrer Modal plus tard.
Corriger deux défauts au passage :
- E-031 : un job interrompu n'est jamais repris ;
- E-032 : la fiche affiche « 100 % » sans aucune analyse.
PAS encore de statistiques avancées (passes, possession, vue 2D) : c'est C7.

══ ÉTAPE 0 — DÉMARRAGE STANDARD (RELAIS.md §5) ══
1. git fetch origin. Dernier commit de origin/main attendu :
   « relais: prompt C6 », écrit par Claude. Sinon : ARRÊTE-TOI.
2. git checkout main, git pull --ff-only, puis git checkout -b c6-detection.
3. Lis PASSATION.md, DECISIONS.md (D-01 à D-19, acquises) et ECARTS.md
   (ouverts : E-004, E-027, E-028, E-031, E-032).
4. Plan court (20 lignes au plus) dans « relais: reprise du cycle C6 »,
   puis exécution sans attendre.

══ ÉTAPE 1 — LE GPU ══
1. nvidia-smi : modèle de carte, VRAM, version du pilote et de CUDA. Mets-les
   dans le rapport.
2. Groupe optionnel « infer » de worker/pyproject.toml :
   - rfdetr, en version figée ;
   - torch et torchvision CUDA, installés dans worker\.venv depuis l'index
     officiel de PyTorch qui correspond à la version CUDA du pilote.
   Vérifie torch.cuda.is_available() == True et le nom du GPU vu par torch.
   La CI n'installe PAS « infer » : elle reste légère.
3. LICENCES (D-18), point d'arrêt si violé :
   - autorisés : RFDETRNano, Small, Medium, Large ou Base ;
   - JAMAIS rfdetr[plus], rfdetr_plus, XL, 2XL, Atto, Femto ou Pico (PML 1.0) ;
   - JAMAIS ultralytics.
   Ajoute un test qui échoue si « rfdetr_plus » ou « ultralytics » apparaît
   dans worker/ (code ou dépendances).
4. Si aucun GPU CUDA n'est utilisable : ARRÊTE-TOI et rapporte la sortie de
   nvidia-smi. Pas de repli silencieux sur le CPU.

══ ÉTAPE 2 — MIGRATION 0017 (la seule autorisée) ══
a) claim_next_job prend un filtre de types : p_types job_type_t[], null =
   comportement actuel. Le provider 'local' reste limité à l'ingestion,
   exactement comme dans 0016. Le provider 'local-gpu' ne prend que 'detect'.
b) E-031, deux nouvelles fonctions :
   - expire_stale_jobs(), en service_role seulement : un job « running » dont
     le bail est expiré passe en failed (« Analyse interrompue : le worker
     s'est arrêté »), et l'enregistrement aussi. Le worker l'appelle à chaque
     tour de boucle.
   - retry_analysis(p_recording_id) : réservée à can_write_match ;
     l'enregistrement doit être en failed. Elle repasse le statut à
     « uploaded » et remet un job ingest en file. L'index de 0016 empêche
     toujours les doublons.
   - renew_job_lease(p_job_id), en service_role seulement. Les workers locaux
     prennent un bail court (180 s) et le renouvellent toutes les 60 s
     pendant le calcul. Un PC éteint est donc détecté en 3 min, pas en 30.
c) Écris d'abord les tests contre la vraie base, avec des comptes synthétiques
   préfixés :
   - un bail expiré passe bien en failed ;
   - retry_analysis est accordée à un responsable et refusée à un joueur ;
   - le worker local-gpu ne prend jamais un job ingest.
d) supabase db push, puis relais-check --update-lock (M1 = 17), puis la
   sortie de « supabase migration list » dans le rapport.

══ ÉTAPE 3 — JOB « detect » ══
1. À la fin d'un ingest réussi, le worker local met en file un job « detect »
   pour le même enregistrement (service_role).
2. Nouvelle commande : python -m eav.cli work --provider local-gpu
   [--once] [--poll-seconds 10].
   - Télécharge proxy.mp4 (720p, 25 i/s), puis détecte à un pas réglable
     (10 i/s par défaut) avec detect.py, en adaptant RFDETRBase si un autre
     modèle autorisé est meilleur. Classes COCO : personne et ballon de sport.
     Utilise sliding_windows pour le ballon SI la mesure le justifie, et dis-le.
   - Suivi : track.py (track_detections, reject_offpitch_tracks).
   - Parquet : detections.parquet et tracks.parquet dans le bucket privé
     « datasets », sous <match_id>/<recording_id>/. Une ligne par fichier
     dans tracking_artifacts. JAMAIS de trajectoires dans Postgres.
   - summary.json dans « proxies », sous le même préfixe, lisible par
     l'équipe. Il contient :
     - joueurs détectés par image (médiane, p10, p90) ;
     - part du temps où le ballon est visible ;
     - nombre de pistes ;
     - confiance moyenne ;
     - modèle et licence ;
     - durée GPU, et VRAM maximale.
   - Les fichiers de plus de 50 Mo échouent proprement (E-028, comme C5).
3. Tests pytest SANS GPU, avec un détecteur simulé : enchaînement du job,
   écriture des Parquet, summary.json, erreur propre. Le vrai modèle n'est
   testé que localement, avec un marqueur « gpu » qui ne tourne pas en CI.
   Ce marqueur ne compte PAS comme ignoré : configure pytest pour le
   désélectionner en CI (-m "not gpu").

══ ÉTAPE 4 — FICHE DU MATCH HONNÊTE (E-032) ══
- Sans événement de but issu d'une détection, ni score manuel ou validé :
  « Score non mesuré — saisis-le » à la place de « score détecté
  automatiquement ».
- Buts : confiance calculée à partir des sources (manuel ou validé = 1 ;
  auto = sa confiance) ; sans aucune source → « non mesurable ».
  Plus jamais de confidence={1} en dur.
- Quand summary.json existe : 2 tuiles « Joueurs détectés » et « Ballon
  visible », avec leur confiance, au format StatValue (gris « indicatif »
  sous 0,7).
- Statut « failed » : bouton « Relancer l'analyse » pour les responsables
  (retry_analysis).
- Tests vitest de l'affichage, avec et sans source.

══ ÉTAPE 5 — MESURE SUR SN BOYS, EN LOCAL UNIQUEMENT (D-11) ══
1. Nouvelle commande locale, sans aucun envoi :
     python -m eav.cli detect -i data\out\snboys\proxy.mp4 -o data\out\snboys\detect
2. Dans docs/bench.md :
   - images par seconde ;
   - secondes GPU par minute de vidéo ;
   - VRAM maximale ;
   - joueurs détectés par image (médiane) ;
   - part du temps où le ballon est visible.
3. Produis LOCALEMENT un extrait annoté de 30 s
   (data\out\snboys\detect\controle.mp4 : boîtes et numéros de piste), pour
   que Miad juge la qualité à l'œil. JAMAIS dans Git, ni sur la plateforme.
4. Projection, dans bench.md, du coût d'un match de 90 min sur Modal L4
   (0,000222 $ HT par seconde, soit environ 0,80 $ HT de l'heure, tarif
   relevé par Claude le 01/12). Donne une fourchette : la vitesse de la carte
   de Miad ≠ celle d'un L4. En $ HT, jamais TTC.

══ ÉTAPE 6 — AUTOCONTRÔLE, PASSATION, PR, PRÉVIEW ══
1. node scripts/relais-check.mjs --full : tout doit être vert, 0 ignoré.
2. La CI GitHub doit être VERTE sur le SHA final. Copie la ligne pytest de la
   CI dans le rapport.
3. PASSATION, JOURNAL (« C6 ») et ECARTS : E-031 et E-032 RÉSOLUS, avec leurs
   preuves.
4. Mets à jour LANCER-LE-WORKER.md : les DEUX workers (ingest et local-gpu)
   dans deux fenêtres PowerShell, et comment les arrêter.
5. Dernier commit : « relais: passation cycle C6 », puis push. Ouvre la PR
   c6-detection → main, SANS la fusionner.
6. Préview : netlify deploy --alias c6-<sha court>, JAMAIS --prod. État
   « ready » dans le rapport.

══ POINTS D'ARRÊT ══
Mise en production · toute dépense ou création de compte · migration autre
que 0017 · modification d'une migration verrouillée · modèle sous licence PML
ou AGPL · pas de GPU CUDA · suppression de données réelles · SSO Netlify ·
conflit de fusion · SHA de départ inattendu · même erreur 3 fois.

══ ÉCONOMIE DE CRÉDITS ══
Ne lis ni les vidéos, ni les Parquet, ni les journaux complets : passe par des
scripts, grep et tail. Pas de refonte hors périmètre. Plus de 10 fichiers
touchés : découpe en commits lisibles.

══ RAPPORT (pour Claude, via Miad) ══
Format docs/relais/MODELE-RAPPORT.md, avec ses 10 sections. La section 4
contient la sortie COMPLÈTE de relais-check --full, nvidia-smi, la sortie de
torch.cuda et les mesures SN Boys.
Termine par « À TESTER PAR MIAD », 5 actions au plus, avec l'URL de la
préview C6. Au minimum :
1. regarder data\out\snboys\detect\controle.mp4 : les joueurs et le ballon
   sont-ils bien encadrés ?
2. lancer les deux workers, filmer 2 min à la webcam ; l'aperçu apparaît,
   puis les tuiles « Joueurs détectés » et « Ballon visible » ;
3. couper un worker en plein travail, puis attendre 3 min : la fiche affiche
   l'échec, et « Relancer l'analyse » fonctionne ;
4. un match sans analyse affiche « Score non mesuré ».
```
