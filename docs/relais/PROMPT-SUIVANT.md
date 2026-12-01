# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> Écrit par Claude. Il fonctionne avec n'importe quel constructeur qui a accès au
> dossier du projet. Il remplace le précédent à chaque cycle.

```
RELAIS SUNU MATCH — CYCLE C3 (clôture) — constructeur : Kimi ou GPT

Tu es le CONSTRUCTEUR du projet SUNU MATCH. Claude est l'architecte-contrôleur :
il vérifiera sur GitHub tout ce que tu annonces. Ce cycle clôt le sprint 2 et
installe le protocole de relais, qui permet à Kimi, GPT et Claude de se passer
le travail sans rien perdre.

Point de départ attendu :
- GitHub : sprint-2-roles @ d396bdd, et une branche relais/protocole à fusionner.
- Local : très probablement des modifications NON POUSSÉES des phases C, D et E
  (connexion multi-méthodes, interface des rôles, invitations, bootstrap-admin,
  ADR-005, mesures SN Boys).

══ ÉTAPE 0 — SAUVEGARDER AVANT TOUT, NE RIEN PERDRE ══
1. Dans le dossier du projet : git status, git log --oneline -5, git stash list.
2. Une ingestion de la vidéo SN Boys tournait peut-être en tâche de fond.
   Regarde si data/out/snboys/ contient proxy.mp4 et highlights_candidates.json.
   Si oui, ne relance rien.
3. Modifications non commitées sur sprint-2-roles : lance npm run lint et
   npm run build.
   - Si le build passe : commit en commits conventionnels séparés par sujet
     (feat(auth), feat(ui), docs(adr)…).
   - S'il échoue : commit quand même, en
     « wip(relais): sauvegarde du travail non commité », et ouvre un écart 🟠.
   Interdits : git stash drop, git checkout --, git reset --hard, toute suppression.
4. git push origin sprint-2-roles. Note le SHA.

══ ÉTAPE 1 — INSTALLER LE RELAIS ══
1. git fetch origin, puis git merge --no-ff origin/relais/protocole.
   La branche n'ajoute que des fichiers nouveaux. En cas de conflit : ARRÊTE-TOI.
2. Lis RELAIS.md en entier, puis docs/relais/PASSATION.md et docs/relais/ECARTS.md.
3. Dans AGENTS.md, section Documentation, ajoute en première ligne :
   « RELAIS.md puis docs/relais/PASSATION.md — à lire en premier par toute IA. »
4. Inscris-toi détenteur du cycle C3 dans PASSATION.md.
5. Lance node scripts/relais-check.mjs et garde sa sortie pour le rapport.

══ ÉTAPE 2 — CORRIGER LES ÉCARTS DE TON PÉRIMÈTRE ══
- E-001 : résolu par l'étape 0. Prouve-le : SHA poussé, liste des fichiers.
- E-002, tests RLS instables : ajoute un vitest.config.ts qui exécute les
  fichiers de tests/ en série (fileParallelism: false). Préfixe les
  identifiants créés par chaque fichier de test pour qu'aucun fichier ne touche
  aux données d'un autre. Critère : 5 exécutions consécutives de npm test,
  toutes vertes, aucun test ignoré. Donne les 5 résultats.
- E-010, tests ignorés : sous Windows, ffmpeg n'était pas dans le PATH et
  15 tests du worker étaient ignorés en silence. Rends ffmpeg accessible au
  worker, documente l'installation sous Windows dans worker/README.md, et
  obtiens 39 tests worker passés, 0 ignoré.
- E-005 : vérifie avec git branch -r --merged origin/main que sprint-1b-exec
  est bien fusionnée. Si oui, supprime la branche distante. Sinon, arrête-toi.
- Ne touche pas aux écarts « ATTENTE MIAD ».

══ ÉTAPE 3 — SN BOYS (seulement si l'ingestion est terminée) ══
Consigne dans docs/bench.md :
- durée, résolution, images par seconde ;
- durée de chaque étape et indice de stabilité ;
- horodatages des pics sonores, au format mm:ss.
Miad vérifiera à l'œil s'ils tombent sur les vrais buts.
AUCUN fichier de data/ ne doit être commité : ce sont des personnes réelles.

══ ÉTAPE 4 — AUTOCONTRÔLE, VERROU, PASSATION ══
1. node scripts/relais-check.mjs --full. Corrige tout 🔴 avant d'aller plus loin.
2. Nouvelles migrations : uniquement une fois appliquées en base, lance
   node scripts/relais-check.mjs --update-lock. Ne modifie jamais une migration
   verrouillée.
3. Mets à jour les fichiers du relais :
   - PASSATION.md : état prouvé, SHA, ce qui reste, en attente de Miad ;
   - JOURNAL.md : ajoute ta ligne C3 ;
   - ECARTS.md : statut de chaque écart, avec preuve.
4. Dernier commit du cycle : « relais: passation cycle C3 », puis push.
5. Relance node scripts/relais-check.mjs : le contrôle D1 doit être 🟢.
6. Ouvre la PR sprint-2-roles → main, ou mets-la à jour. Ne la fusionne PAS :
   Claude la contrôle d'abord.

══ POINTS D'ARRÊT ══
Arrête-toi et attends Miad avant : mise en production, SSO Netlify, toute
dépense, choix du fournisseur SMS, suppression de données réelles.
Arrête-toi aussi sur tout conflit de fusion à l'étape 1 et sur tout SHA de
départ inattendu.
Si la même erreur revient 3 fois, arrête-toi et explique-la au lieu de boucler.

══ RAPPORT ══
Rends ton rapport au format de docs/relais/MODELE-RAPPORT.md. Les 10 sections
sont obligatoires, y compris la section 6 (déclaré mais non vérifié), et la
section 4 contient la sortie COMPLÈTE de relais-check --full.
```
