# PASSATION — le bâton du relais

> **Une IA qui reprend le projet lit d'abord `RELAIS.md`, puis ce fichier.**
> Il est réécrit à la fin de chaque cycle par le constructeur, dans le dernier
> commit du cycle : « relais: passation cycle Cn ».

## Détenteur
| Cycle | Détenteur | Statut | Depuis |
|-------|-----------|--------|--------|
| **C3** | **Claude (contrôle)** | **CLÔTURÉ par GPT (Codex)**. Relecture de la PR avant toute fusion | 01/12/2026 |

## État PROUVÉ
| Élément | État |
|---------|------|
| `main` | `bfe36f0` — sprint 1b fusionné (PR #1) |
| `sprint-2-roles` | Reprise à `06053c4`. Dernier commit de correction `04eab12`. Le commit « relais: passation cycle C3 » porte la clôture et les mesures |
| Phases du sprint 2 | A, B (`d396bdd`) puis C, D, E (`05d4376` à `9e9b40d`) : sur GitHub ✓ |
| Relais | fusionné dans `sprint-2-roles` (`f68a97c`) ✓ ; ordre de lecture ajouté dans `AGENTS.md` ✓ |
| Migrations | 0001 à 0015 présentes dans l’historique distant et verrouillées (verrou `26a3377`). |
| Tests | `relais-check --full` à `1457dbe` : lint et build verts, 57 RLS et 39 worker, 0 ignoré, seul G4 pour OneDrive |

## Vérifications du constructeur, reprise C3 v2

- D-01 : branche distante `sprint-1b-exec` supprimée, absence confirmée par `git ls-remote`.
- Les rôles du compte Google de Miad ont été vérifiés en lecture seule après l’amorçage (script `f74823a`). Les trois comptes de démonstration sont distincts et sans `super_admin`.
- La connexion par SMS est reportée selon D-02 (`f5b47d1`).
- Ingestion SN Boys terminée sans HLS. Les cinq étapes, l’indice de stabilité et les six pics sont consignés dans `docs/bench.md`.

## DÉCLARÉ, NON VÉRIFIÉ
- La confirmation de Miad couvre sa première connexion Google. Le parcours complet de prévisualisation reste à tester, y compris la réception du lien magique.
- Les six pics sonores restent à comparer aux buts par Miad.

## Décisions acquises
Voir `docs/relais/DECISIONS.md`, D-01 à D-09. **Ne pas les rediscuter.**

## Prochaine action
Claude contrôle la PR `sprint-2-roles → main` et le rapport C3. D-04 et D-05
prévoient la copie locale vérifiée vers `C:\dev\sunu-match` après le push de
cette passation. Les résultats de cette étape figurent dans le rapport C3.

## Action de Miad
Première connexion Google effectuée (D-07). Vérifier le bandeau admin, les
espaces SN Boys, une invitation de joueur et la création d’un match privé sur
la prévisualisation. Valider à l’image les pics listés dans `docs/bench.md`.
