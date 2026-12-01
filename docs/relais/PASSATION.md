# PASSATION — le bâton du relais

> **Une IA qui reprend le projet lit d'abord `RELAIS.md`, puis ce fichier.**
> Il est réécrit à la fin de chaque cycle par le constructeur, dans le dernier
> commit du cycle : « relais: passation cycle Cn ».

## Détenteur
| Cycle | Détenteur | Statut | Depuis |
|-------|-----------|--------|--------|
| **C3** | **GPT (Codex)** | **EN COURS — reprise v2 après la décision D-01** (`docs/relais/PROMPT-SUIVANT.md`) | 01/12/2026 |

## État PROUVÉ (vérifié par Claude sur GitHub le 01/12 à 00 h 30)
| Élément | État |
|---------|------|
| `main` | `bfe36f0` — sprint 1b fusionné (PR #1) |
| `sprint-2-roles` | `df45aef` + commits de Claude `25fa6b8` (contrôle C3) et « prompt C3 v2 » (point de départ de la reprise) |
| Phases du sprint 2 | A, B (`d396bdd`) puis C, D, E (`05d4376` à `9e9b40d`) : sur GitHub ✓ |
| Relais | fusionné dans `sprint-2-roles` (`f68a97c`) ✓ ; ordre de lecture ajouté dans `AGENTS.md` ✓ |
| Migrations | 0001 à 0015 présentes dans l’historique distant et verrouillées (verrou `26a3377`). |
| Tests | 57 RLS et 39 worker ; plancher verrouillé à 94 fonctions de test ✓ ; tests RLS sérialisés (`vitest.config.ts`) ✓ |

## Vérifications du constructeur, reprise C3 v2

- D-01 : branche distante `sprint-1b-exec` supprimée, absence confirmée par `git ls-remote`.
- Les rôles du compte Google de Miad ont été vérifiés en lecture seule après l’amorçage (script `f74823a`). Les trois comptes de démonstration sont distincts et sans `super_admin`.
- La connexion par SMS est reportée selon D-02 (`f5b47d1`).
- Ingestion SN Boys relancée sans HLS. Mesures et contrôle complet en cours.

## DÉCLARÉ, NON VÉRIFIÉ par Claude
- 5 × 57/57 tests RLS verts et 39/39 tests worker sans test ignoré (preuve du constructeur, non rejouée : pas d'accès à la base).

## Décisions acquises
Voir `docs/relais/DECISIONS.md`, D-01 à D-09. **Ne pas les rediscuter.**

## Prochaine action
Exécuter `docs/relais/PROMPT-SUIVANT.md` (cycle C3, reprise et clôture, puis migration hors OneDrive).

## Action de Miad
D-07 **FAIT** le 01/12 à 01 h 07 : client OAuth créé, Google activé dans Supabase,
première connexion réussie sur la préview. Le constructeur enchaîne avec
`bootstrap-admin` (étape 1-bis du prompt C3 v2). Plus rien n'attend Miad avant
le rapport du constructeur, puis le bloc « À TESTER PAR MIAD ».
