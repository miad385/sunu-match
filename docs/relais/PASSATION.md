# PASSATION — le bâton du relais

> **Une IA qui reprend le projet lit d'abord `RELAIS.md`, puis ce fichier.**
> Il est réécrit à la fin de chaque cycle par le constructeur, dans le dernier
> commit du cycle : « relais: passation cycle Cn ».

## Détenteur
| Cycle | Détenteur | Statut | Depuis |
|-------|-----------|--------|--------|
| **C3** | **GPT (Codex)** | **EN COURS — clôture demandée par Miad** (`docs/relais/PROMPT-SUIVANT.md`) | 01/12/2026 |

## État PROUVÉ (vérifié par Claude sur GitHub le 01/12 à 00 h)
| Élément | État |
|---------|------|
| `main` | `bfe36f0` — sprint 1b fusionné (PR #1) |
| `sprint-2-roles` | `d396bdd` — phases A et B du sprint 2 |
| `relais/protocole` | protocole de relais, basé sur `d396bdd` — **à fusionner dans `sprint-2-roles`** |
| Migrations | 0001 à 0014 présentes et **verrouillées** (`docs/relais/migrations.lock.json`). 0001-0006 n'ont jamais été modifiées depuis leur application ✓ |
| Tests | 57 tests RLS (33 + 24) et 39 tests worker présents. Plancher verrouillé : 94 fonctions de test |
| Autocontrôle | `node scripts/relais-check.mjs` opérationnel ; ses contrôles 🔴 ont été prouvés par sabotage volontaire |

## DÉCLARÉ, NON VÉRIFIÉ
- Migrations 0001-0014 appliquées sur le projet Supabase « sunu-match » : Claude n'a pas accès à l'organisation « miad bis ».
- Résultats verts des 57 tests RLS : instabilité observée une fois, voir E-002.
- Phases C, D, E faites en local, **non poussées** (E-001).
- Ingestion de la vidéo SN Boys en cours ou terminée en local.

## Prochaine action
Exécuter `docs/relais/PROMPT-SUIVANT.md` (cycle C3, clôture).
Point de départ : le dernier commit de `origin/relais/protocole`, à fusionner
dans `sprint-2-roles` après sauvegarde du travail local (étapes 0 et 1 du prompt).

## En attente de Miad
E-006 client OAuth Google et première connexion · fournisseur SMS (point d'arrêt) ·
SSO Netlify (point d'arrêt) · E-003 sortir le dépôt de OneDrive · E-007 vidéo
d'origine · E-008 passage en Pro au moment des vrais uploads.
