# PASSATION — le bâton du relais

> **Une IA qui reprend le projet lit d'abord `RELAIS.md`, puis ce fichier.**
> Il est réécrit à la fin de chaque cycle par le constructeur, dans le dernier
> commit du cycle : « relais: passation cycle Cn ».

## Détenteur
| Cycle | Détenteur | Statut | Depuis |
|-------|-----------|--------|--------|
| **C4** | **Kimi ou GPT** | **À DÉMARRER.** C3 v2 contrôlé et validé par Claude (01/12, 01 h 50). Exécuter `docs/relais/PROMPT-SUIVANT.md` | 01/12/2026, 01 h 50 |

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
Voir `docs/relais/DECISIONS.md`, D-01 à D-12. **Ne pas les rediscuter.**

## Retours des tests de Miad (01/12, 01 h 45)
- Connexion Google, bandeau admin, invitation et création de match : fonctionnent.
- **Espaces** affiche des rôles et des équipes qui ne sont pas les siens → E-019.
- **Captation à la webcam** : la caméra et le chrono marchent, mais la vidéo n'est jamais relue sur la fiche → E-021 (pas de lecteur sans analyse), E-020 (segments trop lourds pour l'offre Free).

## Prochaine action
Cycle C4 « Filmer, envoyer, revoir » : `docs/relais/PROMPT-SUIVANT.md`.
Dossier de travail : `C:\dev\sunu-match`. La PR #2 reste ouverte, sans fusion (D-12).
