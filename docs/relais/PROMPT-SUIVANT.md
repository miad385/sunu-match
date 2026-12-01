# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> **ÉTAT AU 01/12, 22 h 50 : AUCUN CYCLE À LANCER.** C7 est clôturé par Kimi et
> validé par Claude. On attend le jugement de Miad (vidéo de contrôle C7,
> délimitation au doigt sur son téléphone). Claude écrira ensuite le prompt C8.
> Un constructeur qui lit ce fichier dans cet état **ne fait rien** et le dit.
>
> Le prompt C7, exécuté, est conservé ci-dessous pour mémoire.

```
RELAIS SUNU MATCH — CYCLE C7 « TERRAIN ET SUIVI » — constructeur : Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, écrit les prompts et
contrôle sur GitHub. Miad décide, et juge à l'œil. NOUVEAU (D-20) : c'est TOI
qui exécutes les tests de bout en bout ; Miad ne garde que le jugement visuel.

══ OÙ EN EST LE PROJET ══
SUNU MATCH : PWA de captation et d'analyse de matchs de foot amateur.
Stack : React, Supabase, worker Python, Netlify.
Dossier : C:\dev\sunu-match (jamais OneDrive).
Fusionné dans main :
- C2-C5 : rôles, Google, espaces, captation et ingestion automatique ;
- C6 : détection RF-DETR sur le GPU local (RTX 4070 Laptop), job « detect »,
  bail renouvelé, relance, fiche honnête.
Deux workers : docs/worker/LANCER-LE-WORKER.md.

Verdict de Miad sur C6 : la détection suit bien les joueurs et le ballon.
MAIS elle compte aussi les joueurs d'un 2ᵉ match en arrière-plan et la
personne qui filme (E-038).
Défauts à corriger :
- les pistes sont trop fragmentées (E-035 : durée médiane de 4 images) ;
- un detect interrompu cache l'aperçu (E-034) ;
- la console d'ingestion est noyée de messages FFmpeg (E-037).

══ OBJECTIF DE C7 ══
1. Ne compter QUE les acteurs du match (D-21).
2. Suivre chaque joueur dans la durée.
3. Corriger E-034 et E-037.
Les équipes, l'identité et les maillots dépareillés, c'est C8 (D-22) : n'y
touche pas.

══ ÉTAPE 0 — DÉMARRAGE STANDARD ══
1. git fetch origin. Le commit « relais: prompt C7 » doit être DANS
   origin/main : git merge-base --is-ancestor <son sha> origin/main.
   Cela suppose que Miad a fusionné la PR #4. Sinon : ARRÊTE-TOI et
   dis-lui de fusionner la PR #4.
2. git checkout main, git pull --ff-only, puis git checkout -b c7-terrain-suivi.
3. Lis PASSATION.md, DECISIONS.md (D-01 à D-22, acquises) et ECARTS.md
   (ouverts : E-004, E-027, E-028, E-034, E-035, E-036, E-037, E-038).
4. Plan court (20 lignes au plus) dans « relais: reprise du cycle C7 »,
   puis exécution sans attendre.

══ ÉTAPE 1 — MIGRATION 0018 (la seule autorisée) ══
a) E-034 :
   - expire_stale_jobs ne passe l'enregistrement en failed QUE pour un job
     « ingest ». Pour « detect », seul le job échoue.
   - retry_analysis relance le TYPE qui a échoué. Un detect en échec n'est
     relancé qu'en detect, si proxy_uri existe.
b) Délimitation du terrain (D-21) : table pitch_calibrations, avec :
   - recording_id (unique) ;
   - polygon jsonb : au moins 4 points, en coordonnées normalisées de 0 à 1 ;
   - reference_ms (instant de l'image de référence) ;
   - created_by, created_at.
   RLS : lecture via can_read_match ; écriture via can_write_match.
c) Écris d'abord les tests contre la vraie base, avec des comptes synthétiques
   préfixés :
   - un detect expiré laisse l'enregistrement « ready » ;
   - un joueur ne peut pas écrire de calibration, un responsable le peut ;
   - un polygone de moins de 4 points est refusé.
d) supabase db push, puis relais-check --update-lock (M1 = 18), puis la
   sortie de « supabase migration list » dans le rapport.

══ ÉTAPE 2 — DÉLIMITER LE TERRAIN (interface) ══
Fiche du match, pour les responsables (can_write_match), quand l'aperçu
existe : bouton « Délimiter le terrain ».
- Il affiche une vignette existante, ou l'image de l'aperçu à reference_ms.
- On touche les coins de l'aire de jeu visible (4 points ou plus) : ce
  contour peut ne couvrir qu'une partie du terrain.
- Boutons « Annuler le dernier point », « Valider » et « Effacer ».
- Utilisable au doigt sur mobile.
- L'enregistrement remet un job detect en file : retry_analysis ou une
  fonction dédiée de 0018.
Sans délimitation, la fiche affiche « Terrain non délimité : des personnes
hors du match peuvent être comptées », avec le bouton.
Tests vitest du composant : ajout et retrait de points, validation à 4 points
minimum.

══ ÉTAPE 3 — WORKER : TERRAIN + SUIVI ══
a) Compensation du mouvement de caméra : à chaque image analysée, estime une
   transformation affine partielle (cv2.estimateAffinePartial2D) entre images
   consécutives, sur des points du décor. Fais suivre le polygone depuis
   reference_ms, en avant comme en arrière. Si la transformation échoue, garde
   la dernière valide et baisse la confiance.
b) Filtre : une détection « personne » ne compte que si le milieu du bas de sa
   boîte (les pieds) est dans le polygone. Le ballon est gardé avec une marge
   de 5 % autour du polygone.
c) Suivi : supervision.ByteTrack (licence MIT, déjà dans le groupe infer ;
   vérifie la licence du paquet installé et cite-la). Il remplace
   l'association naïve de track.py, appliqué APRÈS le filtre du terrain.
   Garde track.py pour les tests sans GPU, ou adapte-le : AUCUN test retiré.
d) summary.json reçoit en plus :
   - pitch_calibrated (booléen) ;
   - persons_excluded_offpitch (part exclue) ;
   - track_median_frames, track_p90_frames ;
   - tracks_ge_25_frames (nombre).
   La confiance est plafonnée à 0,5 sans délimitation.
e) E-037 :
   - FFmpeg en -hide_banner -loglevel error, partout dans le worker ;
   - une ligne lisible par étape : « Job 181 · ingestion terminée en 12 s ».
f) Tests pytest sans GPU :
   - point dans le polygone et pieds de la boîte ;
   - polygone qui suit une translation simulée ;
   - échec d'estimation géré ;
   - ByteTrack sur des détections simulées : une personne qui traverse
     donne UNE piste.

══ ÉTAPE 4 — MESURE SN BOYS, EN LOCAL (D-11) ══
1. Extrais UNE image de référence de data\out\snboys\proxy.mp4 (une image
   fixe a le droit d'être regardée). Choisis-y le contour de l'aire de jeu du
   match principal, en EXCLUANT le terrain du fond.
2. Relance : python -m eav.cli detect -i data\out\snboys\proxy.mp4
   -o data\out\snboys\detect-c7 --pitch-polygon "<points>" --reference-ms <ms>
   Rien n'est envoyé sur la plateforme.
3. Dans docs/bench.md, un tableau AVANT (C6) / APRÈS (C7) :
   - joueurs par image (médiane) ;
   - part exclue hors terrain ;
   - pistes : nombre, durée médiane, p90, nombre de pistes de 25 images ou
     plus ;
   - ballon visible ;
   - images par seconde.
   Cible : durée médiane ≥ 25 images. Si elle n'est pas atteinte, dis-le et
   explique pourquoi. Ne maquille pas.
4. controle-c7.mp4 (30 s, local) : le polygone suivi est dessiné, les
   personnes exclues sont en gris, les pistes gardent leur numéro.

══ ÉTAPE 5 — TES PROPRES TESTS DE BOUT EN BOUT (D-20) ══
Sur la préview C7, workers lancés sur ce PC, comptes synthétiques préfixés
UNIQUEMENT (jamais le compte Google de Miad ; tu ne saisis ni mot de passe ni
code) :
1. Import d'une vidéo synthétique, ou d'une courte vidéo de test SANS
   personnes réelles identifiables : aperçu, puis tuiles.
2. Délimitation du terrain, puis le detect est relancé et la tuile change.
3. Coupure du worker GPU en plein detect, attente de 3 min : l'aperçu reste
   visible et « Relancer l'analyse » relance la détection seule (E-034).
4. Coupure du worker d'ingestion : échec affiché, puis relance OK.
5. Match sans analyse : « Score non mesuré ».
Une capture d'écran par test, dans docs/relais/captures/c7/ (PNG de moins de
300 Ko, aucune vidéo, aucune personne réelle), et un tableau OK/KO dans le
rapport.

══ ÉTAPE 6 — AUTOCONTRÔLE, PASSATION, PR, PRÉVIEW ══
1. relais-check --full : tout doit être vert, 0 ignoré. La CI GitHub doit être
   VERTE sur le SHA final : copie la ligne pytest.
2. PASSATION, JOURNAL (« C7 ») et ECARTS : E-034, E-035 (si la cible est
   atteinte), E-037 et E-038 RÉSOLUS, avec leurs preuves.
3. LANCER-LE-WORKER.md à jour.
4. Dernier commit : « relais: passation cycle C7 », puis push. PR
   c7-terrain-suivi → main, NON fusionnée.
5. netlify deploy --alias c7-<sha court>, JAMAIS --prod.

══ POINTS D'ARRÊT ══
Mise en production · toute dépense ou création de compte · migration autre
que 0018 · modification d'une migration verrouillée · licence autre que
MIT/Apache/BSD pour un nouveau paquet · PML ou AGPL · reconnaissance faciale ·
vidéo SN Boys envoyée sur la plateforme · compte de Miad utilisé dans les tests ·
suppression de données réelles · SSO Netlify · conflit · SHA de départ
inattendu · même erreur 3 fois.

══ ÉCONOMIE DE CRÉDITS ══
Ne lis ni les vidéos, ni les Parquet, ni les journaux complets : passe par des
scripts, grep et tail. Une seule image extraite pour le polygone. Plus de
10 fichiers touchés : découpe en commits.

══ RAPPORT (pour Claude, via Miad) ══
Format docs/relais/MODELE-RAPPORT.md, avec ses 10 sections. La section 4
contient :
- la sortie COMPLÈTE de relais-check --full ;
- la ligne pytest de la CI ;
- le tableau AVANT/APRÈS ;
- le tableau de tes 5 tests.
« À TESTER PAR MIAD » se réduit au jugement à l'œil, 2 actions au plus :
1. regarder controle-c7.mp4 : le 2ᵉ match et la personne qui filme sont-ils
   bien grisés ? les numéros restent-ils stables sur un même joueur ?
2. délimiter lui-même le terrain d'un de ses matchs sur la préview, au doigt
   sur son téléphone : est-ce simple ?
```
