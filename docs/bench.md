# Journal des mesures (protocole Partie 7)

Une ligne par itération. **Une seule modification à la fois.**

| Date | Modification | Buts (rappel) | Tirs | Possession (écart) | Dossards | Coût/match HT | Verdict |
|------|--------------|---------------|------|--------------------|----------|---------------|---------|
|      | référence v0 |               |      |                    |          |               |         |

## SN Boys — ingestion locale du 01/12/2026

Source vidéo de 556,01 s (9 min 16 s), 2 332 × 1 080 à 59,819 i/s.
Terrain **105 × 68 m estimé** (D-09). Exécution sur CPU sans HLS, sans coût
facturé. Durée totale observée : 6 min 09 s.

| Étape | Durée | Résultat |
|-------|------:|----------|
| Concaténation et métadonnées | 1,09 s | Segment unique, repris comme master |
| Proxy d’analyse | 125,30 s | Proxy généré à 25 i/s |
| HLS | — | Désactivé pour cette mesure |
| Vignettes | 3,66 s | 8 vignettes |
| Énergie audio | 2,98 s | 554 fenêtres d’une seconde et 6 pics |
| Stabilité de la caméra | 235,03 s | `shake_index` de 1,000 (0 = fixe, 1 = très agitée selon l’heuristique) |

Pics d’ambiance dans l’ordre (mm:ss) : **01:58, 02:46, 03:00, 07:04, 07:20, 09:12**.
Miad vérifiera à l’image lesquels coïncident avec un but.

### Mesure C4 sur la même source

L’ingestion sans HLS a de nouveau réussi (2 min 12 s, CPU local). Le nouvel
indice est calculé sur deux images consécutives à chacun des 60 instants
échantillonnés, après compensation du déplacement global.

| Cycle | Indice d’agitation | Durée de l’étape |
|-------|------------------:|-----------------:|
| C4 | 0,269 | 9,77 s |

Les six pics sonores restent identiques. L’indice C3 ci-dessus reste une
mesure historique obtenue avec l’ancienne méthode.

## C5 — ingestion bout en bout de trois segments synthétiques

Essai du 01/12/2026 sur le PC local avec une source de 130,06 s en
320 × 180 à 15 i/s. Ingestion sur CPU, sans HLS.

| Mesure | Résultat |
|--------|----------|
| Calcul de l’ingestion locale | 8,78 s |
| Calcul par minute de vidéo | 4,05 s/min |
| Durée du job avec stockage et requêtes | 35,844 s |
| Taille de l’aperçu MP4 | 13 472 433 octets |
| Pics sonores | 00:18, 01:08, 01:58 |
| Vérification Supabase | Job `done`, enregistrement `ready`. Lecture partielle HTTP 206 pour le joueur aligné, signature refusée au tiers. |

Le job déclare un coût de 0 et 0 s GPU. Cette mesure concerne une vidéo
courte de synthèse. Chiffrer C6 exigera un échantillon représentatif et une
mesure distincte du calcul GPU et des transferts.
