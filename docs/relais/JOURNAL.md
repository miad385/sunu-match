# JOURNAL DES CYCLES

> Une entrée par cycle, **en ajout seul** : on n'efface ni ne réécrit une entrée
> passée. Le constructeur ajoute sa ligne en fin de cycle ; Claude complète la
> colonne « Contrôle ».

| Cycle | Date | Constructeur | Périmètre | Résultat (SHA poussé) | Contrôle de Claude |
|-------|------|--------------|-----------|-----------------------|--------------------|
| C0 | 30/11 · 18 h-20 h | Claude | Socle : migrations 0001-0005 (validées par le parseur PostgreSQL), PWA de captation, worker (ingestion, géométrie, événements, montage), dossier de reprise | `main` : `bdebe3f` → `9807f7e` | — |
| C1 | 30/11 · 21 h-22 h 30 | Kimi | Sprint 1b : base appliquée, 33 tests RLS contre la vraie base, seed + purge, préview Netlify, CI réparée, `netlify.toml` corrigé (erreur du kit de C0) | PR #1 → `main` `bfe36f0` (squash) | Cohérent. Deux réglages manuels annoncés sont impossibles en offre Free (5 Go par fichier, protection des mots de passe compromis) |
| C2 | 30/11 · 22 h 30-23 h | Kimi | Sprint 2, phase A : matrice des rôles (validée par Miad avec 7 corrections A-G de Claude) ; phase B : migrations 0007-0014, 24 tests RLS de rôles | `sprint-2-roles` : `94e7311`, `d396bdd` | Vérifié le 01/12 : 0001-0006 intactes ✓ ; 57 tests présents ✓ ; 0011 → E-004 ; instabilité des tests → E-002 |
| C3 | 30/11 · 23 h → en cours | Kimi | Sprint 2, phases C-D-E-F : connexion multi-méthodes, compte admin, interface des rôles, invitations, SN Boys | **Rien de poussé** (E-001) | Ingestion SN Boys lancée : 9 min 16 s, 2332 × 1080 à 60 i/s, 22 Mbit/s |
| R1 | 01/12 · 00 h | Claude | Mise en place du protocole de relais : `RELAIS.md`, `docs/relais/*`, `scripts/relais-check.mjs` (contrôles prouvés par sabotage volontaire) | branche `relais/protocole`, basée sur `d396bdd` | — |
| C3 (suite) | 01/12 · 00 h-00 h 19 | GPT (Codex) | Clôture de C3 : sauvegarde des phases C à E (17 fichiers), fusion du relais, sérialisation des tests RLS, ffmpeg sous Windows. **Arrêt volontaire au point E-005** | `sprint-2-roles` `df45aef` | Contrôle du 01/12, 00 h 30 : SHA ✓, commits ✓, fichiers ✓, `vitest.config` ✓, arbres du squash ✓. L'arrêt à E-005 était correct : la commande imposée ne pouvait pas prouver un squash. Relevés : E-013, E-014, E-015, et l'erreur de Claude E-011 |
| R2 | 01/12 · 00 h 30 | Claude | Contrôle C3, décisions D-01 à D-09 par délégation de Miad, registre `DECISIONS.md`, prompt de reprise de C3 | commit « relais: contrôle C3 + prompt de reprise C3 » | — |
| R3 | 01/12 · 01 h 10 | Claude | Miad a fait le paramétrage OAuth et s'est connecté par Google (E-006, volet Miad). Relecture de `bootstrap-admin.ts` : E-016, E-017. Prompt C3 v2 : ajout de l'étape 1-bis (bootstrap admin, preuve par la base) ; correctif d’affichage de G1 dans `relais-check.mjs` (1er caractère des noms de fichiers tronqué) | commit « relais: prompt C3 v2 — connexion Google faite, bootstrap admin » | — |
| C3 (clôture) | 01/12 | GPT (Codex) | D-01 exécutée, cache TypeScript ignoré, 0015 vérifiée et verrouillée, ingestion SN Boys mesurée, amorçage et neuf affectations de rôle vérifiés en base, connexion SMS reportée (D-02) | `sprint-2-roles` de `06053c4` au commit « relais: passation cycle C3 » qui porte cette ligne | À contrôler dans la PR |
