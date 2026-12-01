# PASSATION — le bâton du relais

> **Une IA qui reprend le projet lit d'abord `RELAIS.md`, puis ce fichier.**
> Il est réécrit à la fin de chaque cycle par le constructeur, dans le dernier
> commit du cycle : « relais: passation cycle Cn ».

## Détenteur
| Cycle | Détenteur | Statut | Depuis |
|-------|-----------|--------|--------|
| **C6** | **Kimi** | **EN COURS** — détection joueurs/ballon sur GPU local (D-17, D-18), E-031, E-032. Branche `c6-detection` depuis `main @ b056c94` | 01/12/2026, 11 h 50 |

## Plan C6 (reprise par Kimi)

1. GPU : `nvidia-smi` ; groupe `infer` (rfdetr figé, torch CUDA selon le pilote) ;
   preuve `torch.cuda.is_available()` ; test de licence (jamais rfdetr_plus/ultralytics).
   Pas de GPU CUDA = arrêt.
2. Migration 0017 (seule autorisée) : filtre de types dans `claim_next_job`,
   `expire_stale_jobs`, `retry_analysis`, `renew_job_lease` (bail 180 s, renouvelé
   60 s). Tests RLS d'abord, puis `db push`, puis `--update-lock` (M1 = 17).
3. Job `detect` : enfilement après ingest ; `work --provider local-gpu` ; RF-DETR
   (Base par défaut) à 10 i/s sur le proxy 720p ; `track.py` ; Parquet dans
   `datasets`, `summary.json` dans `proxies` ; échec propre > 50 Mo ; tests sans
   GPU (détecteur simulé) + marqueur `gpu` désélectionné en CI.
4. Fiche honnête (E-032) : « Score non mesuré », confiance calculée, tuiles
   Joueurs/Ballon depuis summary.json (gris < 0,7), bouton « Relancer l'analyse ».
   Tests vitest avec et sans source.
5. Mesure locale SN Boys (D-11, rien ne sort du PC) : `eav.cli detect`,
   bench.md (i/s, s GPU/min, VRAM, joueurs/image, ballon visible), extrait
   annoté 30 s local, projection Modal L4 en $ HT.
6. Autocontrôle --full vert, CI verte, LANCER-LE-WORKER (2 workers), passation,
   PR non fusionnée, préview `--alias c6-<sha>` (jamais --prod).

## Plan C5

1. Reproduire le doublon, puis préparer la migration 0016 et relier l’enfilement à l’envoi complet.
2. Ajouter le worker local et tester le succès, la limite de taille et le segment manquant.
3. Afficher l’aperçu privé et les pics selon les droits du match. Arrêter le sondage aux états terminaux.
4. Vérifier les accès et le trajet entier avec des données synthétiques. Mesurer le temps de calcul sur CPU.
5. Lancer l’autocontrôle, pousser la passation, ouvrir la PR et vérifier la prévisualisation.

## Tests de Miad sur la préview C4 (01/12, 07 h 30)
- Webcam de 2 min 30 relue en 3 segments ✓ ; import d'une vidéo lu ✓ ; « Vidéo reçue » après actualisation ✓.
- **Non testé à la main** : le refus d'un fichier de plus de 50 Mo (couvert par `tests/upload-limit.spec.ts`).

## État prouvé de C5

- Branche `c5-ingestion` depuis `main @ 26f9f96`. La passation est au dernier commit.
- `0016_local_ingestion.sql` est appliquée et verrouillée. Les quinze migrations précédentes sont intactes.
- Deux demandes concurrentes créaient deux jobs auparavant. Après la migration, une seule est acceptée.
- Trois segments synthétiques sont envoyés via TUS hors mode admin. Le worker local conclut `done` et `ready`. Le joueur aligné lit l’aperçu et les pics. Le tiers est refusé. Mesures dans `docs/bench.md`.
- La sonde des segments s’arrête après l’envoi. La sonde d’analyse s’arrête à `ready` ou `failed`.
- Lancement Windows dans [LANCER-LE-WORKER.md](../worker/LANCER-LE-WORKER.md). Les liens de la PR et de la prévisualisation sont dans le rapport C5.

## Plan C4

1. Reproduire le mélange des appartenances dans un test, puis filtrer les espaces et résoudre les noms publics.
2. Segmenter la captation à 60 secondes par défaut et garder les fichiers trop lourds dans la file locale avec un motif.
3. Ajouter la lecture des segments privés, par URL signées, pour **les responsables du match** (D-13 : `can_write_match`), et prouver les droits en base (3 comptes OUI, 3 comptes NON).
4. Mesurer la stabilité sur des paires d’images consécutives et relancer l’ingestion locale SN Boys.
5. Appliquer les correctifs npm compatibles, exécuter les contrôles, pousser la passation et suivre la prévisualisation de la PR #2.

## État PROUVÉ
| Élément | État |
|---------|------|
| `main` | `26f9f96` — sprint 2 fusionné (PR #2, D-15), point de départ C5 |
| `sprint-2-roles` | Reprise C4 à `149c856`. Dernier correctif `84e0a10`. Le commit « relais: passation cycle C4 » relève le plancher des tests et clôture le cycle |
| Phases du sprint 2 | A, B (`d396bdd`) puis C, D, E (`05d4376` à `9e9b40d`) : sur GitHub ✓ |
| Relais | fusionné dans `sprint-2-roles` (`f68a97c`) ✓ ; ordre de lecture ajouté dans `AGENTS.md` ✓ |
| Migrations | 0001 à 0015 présentes dans l’historique distant et verrouillées (verrou `26a3377`). |
| Tests | C4 : lint et build verts, 66 JS dont 63 RLS, 42 worker, aucun ignoré. Plancher statique relevé à 102 |

## Vérifications du constructeur, C4

- Test Espaces rouge avant le correctif, vert après `b8a3da6`. Appartenances filtrées et clés uniques.
- Captation de 60 s par défaut. Fichiers de plus de 50 Mo conservés dans la file locale avec leur motif.
- Lecture brute en complément du HLS. D-13 vérifiée en base sur trois comptes autorisés et trois refusés.
- SN Boys : indice de 0,269 en 9,77 s. Ancienne mesure conservée dans `docs/bench.md`.
- Audit npm et audit production à zéro alerte. Aucune migration C4.

## Vérifications du constructeur, reprise C3 v2

- D-01 : branche distante `sprint-1b-exec` supprimée, absence confirmée par `git ls-remote`.
- Les rôles du compte Google de Miad ont été vérifiés en lecture seule après l’amorçage (script `f74823a`). Les trois comptes de démonstration sont distincts et sans `super_admin`.
- La connexion par SMS est reportée selon D-02 (`f5b47d1`).
- Ingestion SN Boys terminée sans HLS. Les cinq étapes, l’indice de stabilité et les six pics sont consignés dans `docs/bench.md`.

## DÉCLARÉ, NON VÉRIFIÉ
- Le parcours caméra et le clic sur les marqueurs dans la prévisualisation C5 restent à tester par Miad. La preuve C5 est un essai API/TUS synthétique.
- La confirmation de Miad couvre sa première connexion Google. Le parcours complet de prévisualisation reste à tester, y compris la réception du lien magique.
- Les six pics sonores restent à comparer aux buts par Miad.
- Les parcours caméra de 2 min 30 et import trop volumineux restent à exercer depuis la prévisualisation.

## Décisions acquises
Voir `docs/relais/DECISIONS.md`, D-01 à D-19. **Ne pas les rediscuter.**

## Retours des tests de Miad (01/12, 01 h 45)
- Connexion Google, bandeau admin, invitation et création de match : fonctionnent.
- **Espaces** affiche des rôles et des équipes qui ne sont pas les siens → E-019.
- **Captation à la webcam** : la caméra et le chrono marchent, mais la vidéo n'est jamais relue sur la fiche → E-021 (pas de lecteur sans analyse), E-020 (segments trop lourds pour l'offre Free).

## Prochaine action
Claude contrôle la clôture C5 (CI run 46609516504, préview
`https://c5-637bbb4--sunu-match.netlify.app` à l'état ready, derrière le SSO
d'équipe — D-03) puis la PR `c5-ingestion → main` (#3, non fusionnée). Miad
lance le worker (`docs/worker/LANCER-LE-WORKER.md`) et teste la
prévisualisation avec un match fictif. Le plafond Free reste à traiter pour
un vrai match (E-028). D-14 réserve la mise en production à un accord
explicite.
