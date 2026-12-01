# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> **ÉTAT AU 01/12, 11 h 30 : AUCUN CYCLE À LANCER.** C5 est clôturé par Kimi et
> validé par Claude. On attend les tests de Miad sur la préview C5, puis le
> prompt C6 de Claude. Un constructeur qui lit ce fichier dans cet état **ne
> fait rien** et le dit.
>
> Le prompt de reprise de C5, exécuté par Kimi, est conservé ci-dessous pour mémoire.

```
RELAIS SUNU MATCH — REPRISE ET CLÔTURE DU CYCLE C5 — constructeur : KIMI

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, écrit les prompts et
contrôle sur GitHub. Miad (Mohamed Ibn Abdallah Diouf) décide et teste. Tu
reprends un cycle que GPT (Codex) a dû arrêter : il a atteint sa limite de
messages. Ce prompt te dit tout ce qu'il faut savoir pour continuer.

══ LE PROJET EN 10 LIGNES ══
SUNU MATCH est une PWA de captation et d'analyse de matchs de foot amateur
(Sénégal). Stack : React + TypeScript + Vite, Supabase (Postgres avec RLS,
Auth, Storage), worker Python 3.12 (FFmpeg, OpenCV), Netlify.
Dépôt : github.com/miad385/sunu-match. Dossier local : C:\dev\sunu-match
(JAMAIS l'ancien dossier OneDrive).
- Cycles C0 à C2 : socle, base, RLS, rôles.
- Cycle C3 : connexion Google et compte super admin de Miad.
- Cycle C4 : espaces filtrés, captation en segments de 60 s, relecture brute.
  Le sprint 2 est fusionné dans main (PR #2).
- Cycle C5, en cours : une vidéo entièrement envoyée est mise en file, puis
  un worker LOCAL (sur ce PC, sans dépense) en fait un aperçu MP4 et les pics
  sonores, que toute l'équipe du match peut lire.
Les règles du relais sont dans RELAIS.md.
- Hiérarchie de la vérité : Git poussé > résultat des commandes > documents >
  affirmations. Non poussé = n'existe pas.
- Un seul constructeur à la fois.

══ CE QUE GPT A FAIT EN C5 (contrôlé par Claude sur GitHub) ══
Branche c5-ingestion, partie de main @ 26f9f96. 6 commits, de a60f6a1 à 9c664dc.
- 0016_local_ingestion.sql, appliquée en base et verrouillée :
  - un seul job « ingest » actif par enregistrement ;
  - enqueue_job vérifie que tous les segments sont envoyés ;
  - claim_next_job('local') ne prend que les ingestions ;
  - le bucket proxies accepte JPEG et JSON.
- Client : mise en file automatique à la fin de l'envoi (src/lib/upload.ts),
  aperçu privé et pics sonores (ProxyMatchVideo.tsx, Match.tsx), correctif de
  création de match privé (NewMatch.tsx, E-029).
- Worker : python -m eav.cli work (worker/src/eav/local_worker.py), avec
  3 tests. Mode d'emploi : docs/worker/LANCER-LE-WORKER.md.
- Bout en bout prouvé sur Supabase : 3 segments synthétiques, job done,
  enregistrement ready, aperçu lisible par le joueur aligné et refusé à un
  tiers. Mesures dans docs/bench.md.
- PR #3 (c5-ingestion → main) ouverte, fusionnable.

══ CE QUI MANQUE — TON TRAVAIL ══
GPT s'est arrêté pendant le contrôle final. Claude a trouvé ceci :
- 🔴 E-030 : la CI GitHub est ROUGE sur 9c664dc, job « worker » :
  « 27 passed, 15 skipped, 3 errors » ; FileNotFoundError: 'ffmpeg'.
  La CI n'installe pas FFmpeg :
  - les 15 tests FFmpeg y sont ignorés depuis le début ;
  - les 3 nouveaux tests du worker local échouent.
- Le contrôle complet final n'a jamais été prouvé.
- La préview C5 n'est pas déployée.
- Le rapport C5 n'a pas été écrit.

══ ÉTAPE 0 — DÉMARRAGE STANDARD ══
1. cd C:\dev\sunu-match ; git fetch origin.
   Le dernier commit de origin/c5-ingestion doit être celui de Claude :
   « relais: contrôle C5 + reprise Kimi ». Sinon : ARRÊTE-TOI.
2. git status : s'il reste des modifications locales de GPT, NE LES SUPPRIME
   PAS. Applique RELAIS.md §5.2 : sauvegarde dans une branche wip/, et
   signale-le. Le fichier .git/c5-smoke.mjs (script d'essai de GPT, hors Git)
   peut rester où il est.
3. git checkout c5-ingestion ; git pull --ff-only.
4. Lis, dans cet ordre : RELAIS.md, docs/relais/PASSATION.md, DECISIONS.md
   (D-01 à D-16, acquises : ne les rediscute pas), ECARTS.md (E-030, E-031).
5. node scripts/relais-check.mjs : il doit être vert, ou seulement orange
   sur G1 si tu as sauvegardé du wip.

══ ÉTAPE 1 — E-030 : CI VERTE, SANS TEST IGNORÉ ══
a) Dans .github/workflows/ci.yml, job « worker », avant pip install, ajoute :
     - run: sudo apt-get update && sudo apt-get install -y ffmpeg
   N'ajoute AUCUN skip, et ne supprime aucun test.
b) Commit « ci(worker): installe FFmpeg, plus aucun test ignoré », puis push.
c) Attends la fin de la CI sur GitHub. Attendu, job worker :
   45 passed, 0 skipped. Copie la ligne de résumé pytest de la CI dans le
   rapport.
   - Si un test échoue en CI alors qu'il passe en local : corrige la cause,
     pas le test.
   - Même échec 3 fois : ARRÊTE-TOI.

══ ÉTAPE 2 — CONTRÔLE COMPLET ══
node scripts/relais-check.mjs --full. Tout doit être vert : M1 = 16
migrations intactes ; X3 et X4 sans test ignoré.

══ ÉTAPE 3 — PRÉVIEW (JAMAIS LA PRODUCTION) ══
npm run build, puis :
  netlify deploy --dir dist --alias c5-<sha court> --message "SUNU MATCH C5 - <sha complet>"
JAMAIS --prod : la mise en production attend le go de Miad (D-14).
Vérifie l'état « ready ». Mets l'URL https://c5-<sha>--sunu-match.netlify.app
dans le rapport.

══ ÉTAPE 4 — PASSATION ══
1. JOURNAL.md : ajoute une ligne « C5 (clôture) » avec Kimi.
2. ECARTS.md :
   - E-030 → RÉSOLU, avec le lien vers l'exécution CI verte ;
   - E-031 reste OUVERT, pour C6 : NE crée PAS de migration.
3. PASSATION.md : détenteur = Claude (contrôle), et SHA final.
4. Dernier commit : « relais: passation cycle C5 (clôture) », puis push.
   Relance relais-check : D1 doit être vert.
5. Mets à jour la description de la PR #3. NE LA FUSIONNE PAS.

══ POINTS D'ARRÊT ══
Mise en production · toute dépense ou création de compte · nouvelle migration
ou modification d'une migration · suppression de données réelles · SSO Netlify
· conflit de fusion · SHA de départ inattendu · même erreur 3 fois.
Ne lance pas le worker sur de vraies vidéos. Pas de vidéo SN Boys sur la
plateforme (D-11).

══ ÉCONOMIE DE CRÉDITS KIMI ══
- Ne lis pas les fichiers vidéo, les journaux complets ni package-lock.json :
  utilise grep et tail.
- Ce cycle est court : aucune refonte, aucun ajout de fonctionnalité.

══ RAPPORT (pour Claude, via Miad) ══
Format docs/relais/MODELE-RAPPORT.md, avec ses 10 sections :
- section 2 : SHA final et lien de la CI verte ;
- section 4 : sortie COMPLÈTE de relais-check --full.
Termine par « À TESTER PAR MIAD », 4 actions au plus, avec l'URL de la
préview C5 :
1. lancer le worker sur son PC (renvoi à docs/worker/LANCER-LE-WORKER.md) ;
2. filmer 2 min à la webcam ; l'aperçu doit apparaître tout seul, avec les
   pics en mm:ss cliquables ;
3. ouvrir le même match avec un compte joueur de démonstration ; l'aperçu
   doit être lisible ;
4. arrêter le worker et filmer : la fiche doit rester sur « en attente
   d'analyse », sans erreur.
```
