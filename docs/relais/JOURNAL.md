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
