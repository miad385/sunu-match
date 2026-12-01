# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> **ÉTAT AU 01/12, 07 h 05 : AUCUN CYCLE À LANCER.** C4 est validé par Claude.
> On attend les tests de Miad sur la préview C4. Claude écrira ensuite le
> prompt C5 (analyse en ligne), qui demandera une décision de dépense à Miad.
> Un constructeur qui lit ce fichier dans cet état **ne fait rien** et le dit.
>
> Le prompt C4, exécuté, est conservé ci-dessous pour mémoire.

```
RELAIS SUNU MATCH — CYCLE C4 « FILMER, ENVOYER, REVOIR » — constructeur : Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude a contrôlé C3 v2 (validé) et intégré les retours
de Miad après ses tests. Objectif de C4 : qu'un utilisateur puisse filmer,
envoyer, puis REVOIR sa vidéo sur la fiche du match, sans aucune dépense, et
que l'écran Espaces ne montre que SES appartenances.
Dossier de travail : C:\dev\sunu-match (plus jamais le dossier OneDrive).

══ ÉTAPE 0 — DÉMARRAGE STANDARD (RELAIS.md §5) ══
1. git fetch origin. Dernier commit de origin/sprint-2-roles attendu :
   « relais: D-13 + reprise C4 », écrit par Claude. Sinon : ARRÊTE-TOI.
2. git pull --ff-only. Ton test local tests/roles.spec.ts (E-019, en échec)
   est un travail en cours : garde-le. Rien d'autre ne doit être modifié.
3. Lis PASSATION.md, DECISIONS.md (D-01 à D-13, acquises) et ECARTS.md
   (E-018 à E-024).
4. Ton plan est déjà poussé (4fe5e53) : reprends directement à l'étape 1b.

══ ÉTAPE 1 — E-019 : ESPACES NE MONTRE QUE MES APPARTENANCES ══
a) Écris d'abord un test unitaire vitest de loadMySpaces() (src/lib/roles.ts),
   avec le client Supabase simulé. Les requêtes renvoient des lignes de Miad ET
   d'autres comptes (coéquipier, membre d'organisation). Attendus :
   - seules les appartenances de l'utilisateur connecté ;
   - aucune équipe en double.
   Le test doit ÉCHOUER sur le code actuel : montre-le dans le rapport.
b) Corrige : .eq('profile_id', <id de session>) sur org_members,
   competition_staff et team_members. Dédoublonne par clé d'espace. Le mode
   admin ne change RIEN à « mes » espaces : il ouvre l'accès, pas l'appartenance.
c) Spaces.tsx, onglet organisation : remplace l'UUID tronqué par le nom
   (profiles_public).
d) Le test passe. Commit : fix(espaces): ne lister que mes appartenances.

══ ÉTAPE 2 — E-020 / D-10 : LA CAPTATION TIENT DANS L'OFFRE FREE ══
a) Segments de 60 s par défaut, réglables par VITE_SEGMENT_SECONDS (à ajouter
   dans .env.example). Garde 4 Mbit/s : 60 s ≈ 30 Mo, sous le plafond de 50 Mo.
b) Import d'un fichier de plus de 50 Mo : message clair AVANT l'envoi (« Fichier
   de X Mo : l'offre actuelle accepte 50 Mo par fichier »). La vidéo reste dans
   la file locale : on ne la perd pas, on ne réessaie pas 10 fois en silence.
c) Un segment en erreur doit s'afficher en erreur dans la file, avec le motif.
d) Test unitaire de la règle de taille. Commit : fix(capture): segments de 60 s
   et limite de taille explicite.

══ ÉTAPE 3 — E-021 : REVOIR SA VIDÉO, ET DIRE LA VÉRITÉ ══
a) Match.tsx : le statut « uploaded » ne promet plus une analyse qui n'existe
   pas. Texte : « Vidéo reçue. L'analyse automatique arrive dans une prochaine
   version ; tu peux déjà revoir ta vidéo ci-dessous. »
b) LECTURE BRUTE, en dégradation gracieuse : si recording.hls_uri est vide et
   que des segments sont envoyés (recording_segments.uploaded = true), lis-les
   dans l'ordre (idx) dans le <video>, avec des URL signées
   (storage createSignedUrl, 1 h), en passant au segment suivant à « ended ».
   Libellé : « Lecture brute — avant analyse ». hls_uri reste prioritaire.
   Les URL signées ne s'écrivent jamais en base ni dans les journaux.
c) Contrôle RLS : règle D-13, SANS migration. Ton arrêt était juste : la
   version précédente de ce prompt décrivait mal la politique (E-023, erreur
   de Claude). La règle en base est la bonne : can_write_match.
   Ajoute des tests contre la vraie base, sur des comptes synthétiques
   préfixés (pas les comptes de Miad), pour l'émission d'URL signée sur
   « segments » :
   - OUI : propriétaire du match ; admin de l'organisation propriétaire ;
     organizer de la compétition du match ;
   - NON : joueur de la composition ; membre simple de l'équipe ; compte
     sans lien.
   Côté interface, un compte refusé voit « La vidéo brute est réservée aux
   responsables du match. Elle sera visible après l'analyse. », pas une
   erreur. Teste-le contre la vraie base, dans tests/rls.spec.ts
   ou dans un nouveau fichier : AJOUTE des tests, n'en retire aucun.
d) Commit : feat(match): lecture brute des segments avant analyse.

══ ÉTAPE 4 — E-022 : INDICE DE STABILITÉ (erreur de Claude, kit C0) ══
worker/src/eav/ingest.py, estimate_shake :
- 60 instants répartis sur la vidéo. À chacun, positionne-toi par
  CAP_PROP_POS_FRAMES et compare DEUX images CONSÉCUTIVES : plus de lecture
  intégrale.
- Retire la translation globale (cv2.phaseCorrelate) : un panoramique régulier
  n'est pas un tremblement. L'indice mesure la variation de cette translation
  d'un instant à l'autre, plus le résidu.
- Tests pytest sur des vidéos synthétiques générées par le test (pas de
  fichier binaire dans Git) :
  - image fixe → < 0,15 ;
  - panoramique lent régulier → < 0,35 ;
  - secousses aléatoires → > 0,6.
- Relance sur SN Boys (data/raw/snboys-match.mp4, --no-hls). Dans
  docs/bench.md, ajoute la nouvelle valeur et la nouvelle durée de l'étape, sans
  effacer l'ancienne ligne.
Commit : fix(worker): indice de stabilité sur images consécutives.

══ ÉTAPE 5 — E-018 : DÉPENDANCES ══
npm audit fix SANS --force. Ensuite, liste chaque alerte restante : paquet,
sévérité, dev ou prod, et correctif disponible ou non. Une montée de version
majeure n'est faite que si lint, build et tests restent verts. Sinon, consigne-la
pour Claude. Commit : chore(deps): correctifs d'audit sans rupture.

══ ÉTAPE 6 — AUTOCONTRÔLE, PASSATION, PR ══
1. node scripts/relais-check.mjs --update-lock pour relever le plancher de
   tests. Il ne doit pas toucher aux empreintes des migrations : aucune
   migration n'est créée ni modifiée en C4. Si une migration te semble
   nécessaire : ARRÊTE-TOI et explique pourquoi.
2. node scripts/relais-check.mjs --full : tout doit être vert.
3. PASSATION.md, JOURNAL.md (ligne « C4 ») et ECARTS.md : E-018 à E-022 passent
   en RÉSOLU, avec leurs preuves.
4. Dernier commit : « relais: passation cycle C4 », puis push. D1 doit être vert.
5. Mets à jour la description de la PR #2 : ajoute C4.
   NE LA FUSIONNE PAS : la fusion met en production, c'est le geste de Miad
   (D-12).
6. Attends la préview Netlify du SHA final. Mets son URL, et l'état « ready »,
   dans le rapport.

══ HORS PÉRIMÈTRE C4 (ne pas commencer) ══
Lancement automatique de l'analyse après envoi, déploiement du worker (Modal),
HLS dans le nuage : c'est le cycle C5, qui impliquera une décision de dépense
de Miad. Ne pas importer la vidéo SN Boys sur la plateforme (D-11).

══ POINTS D'ARRÊT ══
Mise en production (dont fusion de PR) · toute dépense · SSO Netlify ·
suppression de données réelles · migration nécessaire · conflit de fusion ·
SHA de départ inattendu · même erreur 3 fois.

══ RAPPORT ══
Format docs/relais/MODELE-RAPPORT.md, avec les 10 sections. La section 4
contient la sortie COMPLÈTE de relais-check --full, plus la preuve que le test
E-019 échouait avant le correctif. Termine par « À TESTER PAR MIAD » : 5 actions
au plus, chacune avec l'URL de la NOUVELLE préview et le résultat attendu. Au
minimum :
- Espaces en mode normal, puis en mode admin : mêmes espaces, pas de doublon ;
- webcam pendant 2 min 30 → Arrêter → la fiche du match relit les 3 segments ;
- import d'un fichier de plus de 50 Mo → message clair.
```
