# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> Écrit par Claude. Il fonctionne avec n'importe quel constructeur qui a accès au
> dossier du projet. Il remplace le précédent à chaque cycle.

```
RELAIS SUNU MATCH — CYCLE C3 (REPRISE ET CLÔTURE) — constructeur : Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude, architecte-contrôleur, a contrôlé ton arrêt au
point E-005 et tranché les décisions en attente, par délégation de Miad.
Tu reprends C3 exactement là où il s'est arrêté.

══ ÉTAPE 0 — DÉMARRAGE STANDARD (RELAIS.md §5) ══
1. git fetch origin. Le dernier commit de origin/sprint-2-roles doit être le
   commit de Claude : « relais: prompt C3 v2 — connexion Google faite, bootstrap admin ».
   Si ce n'est pas le cas : ARRÊTE-TOI.
2. git status doit être propre. Sinon, applique RELAIS.md §5.2 (sauvegarder,
   ne rien supprimer).
3. git pull --ff-only. Lis docs/relais/PASSATION.md, DECISIONS.md et ECARTS.md.
4. Les décisions D-01 à D-09 sont ACQUISES : applique-les, ne les rediscute pas.

══ ÉTAPE 1 — FINIR LES ÉCARTS DE C3 ══
a) E-005 / D-01 : git push origin --delete sprint-1b-exec.
   Claude a vérifié la preuve : arbre 2a1931d identique à main.
b) E-013 : git rm --cached tsconfig.tsbuildinfo, ajoute *.tsbuildinfo à
   .gitignore, commit chore(git).
c) E-015 : supabase migration list.
   - Si 0015 figure dans l'historique distant : rien à faire.
   - Si elle n'y figure pas, alors que la fonction est bien en base :
     supabase migration repair --status applied 0015. Cette commande enregistre
     la migration sans la réexécuter. Ne relance PAS db push sur 0015.
   - Ensuite : node scripts/relais-check.mjs --update-lock (M4 verrouille 0015).
   Mets la sortie de migration list dans le rapport.
d) E-014 : relance l'ingestion SN Boys SANS HLS. Elle s'était arrêtée pendant
   le HLS (source à 60 i/s, 22 Mbit/s) :
     python -m eav.cli ingest -i data/raw/snboys-match.mp4 -o data/out/snboys --pitch 105x68 --no-hls
   D-09 : dimensions estimées.
   Consigne dans docs/bench.md :
   - durée, résolution, images par seconde, durée de chaque étape ;
   - indice de stabilité ;
   - horodatages des pics sonores en mm:ss.
   Si l'ingestion dépasse 25 minutes, laisse-la tourner, note « en cours » et
   poursuis.
   AUCUN fichier de data/ dans Git.

══ ÉTAPE 1-bis — COMPTE SUPER ADMIN (E-006, E-016, E-017) ══
Miad s'est connecté par Google sur la préview le 01/12 à 01 h 07 : son compte
existe. Avant d'exécuter le script, corrige deux défauts relevés par Claude.
a) E-016 — fin de ligne Windows. scripts/bootstrap-admin.ts, seed.ts et
   purge-seed.ts découpent .env avec split('\n'). Si .env est en CRLF, chaque
   valeur garde un « \r » final : l'URL devient invalide et l'e-mail ne
   correspond plus (« Compte introuvable »). Remplace par split(/\r?\n/) dans
   les 3 fichiers. Commit : fix(scripts): lecture .env compatible CRLF.
b) E-017 — succès affiché sans être vérifié. Dans bootstrap-admin.ts, les
   upsert de platform_roles, org_members (et toute autre écriture) ignorent
   { error } puis affichent « ✓ » quand même. Pour chaque écriture : si error,
   alors throw. Aucun ✓ sans écriture réussie. Même commit ou commit séparé.
c) Dans .env (jamais dans Git), renseigne :
     SUPER_ADMIN_EMAIL=momojuve@gmail.com
     SUPER_ADMIN_NAME=Mohamed Ibn Abdallah Diouf
     SUPER_ADMIN_PHONE=+221779865067
   SUPABASE_SERVICE_ROLE_KEY doit déjà y être. Ne l'affiche jamais, ne la
   colle dans aucun rapport ni aucune conversation.
d) node scripts/bootstrap-admin.ts
   (Node < 22.6 : npx tsx scripts/bootstrap-admin.ts). Le script est idempotent.
   - « Compte introuvable » malgré E-016 corrigé : ARRÊTE-TOI et signale-le.
     Ne crée PAS le compte toi-même.
e) PREUVE PAR LA BASE, pas par la sortie du script. En lecture seule, liste
   tous les rôles du compte (platform_roles, org_members, rôles de compétition,
   d'équipe et de match) avec le nom de l'entité. Mets le résultat de la
   requête dans le rapport, section 4. Attendu au minimum : super_admin ;
   owner SN Boys ; owner du club de test ; organisateur Coupe SN Boys 2026 ;
   manager et capitaine d'une équipe ; joueur ; camera_operator et scorer.
   Écart avec l'attendu → ne corrige pas les données à la main, décris-le.
f) Les 3 comptes de démonstration @seed.sunu-match.test : vérifie qu'ils sont
   bien distincts du compte de Miad et qu'aucun n'a super_admin.

══ ÉTAPE 2 — AUTOCONTRÔLE, PASSATION, PR ══
1. node scripts/relais-check.mjs --full. Corrige tout 🔴. Seule ligne 🟠
   acceptée : G4 (OneDrive), traitée à l'étape 3.
2. Mets à jour les fichiers du relais :
   - PASSATION.md : état prouvé, nouveau SHA ;
   - JOURNAL.md : ajoute la ligne « C3 (clôture) » ;
   - ECARTS.md : E-005, E-006, E-013, E-014, E-015, E-016, E-017 passent en
     RÉSOLU, avec preuve.
3. Dernier commit du cycle : « relais: passation cycle C3 », puis push.
   Relance relais-check : D1 doit être 🟢.
4. Ouvre la PR sprint-2-roles → main, ou mets-la à jour. Dans sa description :
   ce qu'apporte le sprint 2, les décisions D-01 à D-09, les écarts encore ouverts.
   NE LA FUSIONNE PAS.

══ ÉTAPE 3 — SORTIE DE ONEDRIVE (D-04, D-05) ══
À faire seulement après le push de l'étape 2. Cette étape ne crée aucun commit.
1. Cible : C:\dev\sunu-match. Si ce dossier existe déjà : ARRÊTE-TOI.
2. git clone https://github.com/miad385/sunu-match C:\dev\sunu-match
   puis git checkout sprint-2-roles.
3. COPIE (pas de déplacement) .env et le dossier data\ vers le nouveau dossier.
   Calcule le SHA-256 de data\raw\snboys-match.mp4 à la source et dans la copie :
   les deux doivent être identiques.
4. Dans C:\dev\sunu-match :
   - npm ci ;
   - environnement Python du worker : pip install -e ".[dev]" ;
   - node scripts/relais-check.mjs --full : G4 ne doit plus apparaître, tout vert.
5. NE SUPPRIME RIEN dans l'ancien dossier OneDrive : ni le dépôt, ni la vidéo
   d'origine. Mets dans le rapport les deux chemins et les deux empreintes.
6. Dis à Miad que les prochains cycles s'ouvriront dans C:\dev\sunu-match.

══ POINTS D'ARRÊT ══
Mise en production · toute dépense · SSO Netlify · suppression de données réelles
· conflit de fusion · SHA de départ inattendu · même erreur 3 fois.

══ RAPPORT ══
Format docs/relais/MODELE-RAPPORT.md, avec les 10 sections. La section 4
contient la sortie COMPLÈTE de relais-check --full, exécuté DANS C:\dev\sunu-match,
et le résultat de la requête des rôles (étape 1-bis e).
Termine le rapport par un bloc « À TESTER PAR MIAD » : 5 actions au plus,
chacune avec l'URL exacte de la préview et le résultat attendu (bandeau admin,
Espaces avec SN Boys et la Coupe, invitation d'un joueur, création d'un match).
```
