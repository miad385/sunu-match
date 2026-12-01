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

## C6 — détection joueurs et ballon sur GPU local (SN Boys, 01/12/2026)

Même source que ci-dessus (proxy 1 554 × 720 à 25 i/s, 556,01 s), analysée
sur la carte NVIDIA locale (RTX 4070 Laptop, torch 2.11.0+cu128) avec
RF-DETR Base (poids COCO, Apache 2.0), pas d'échantillonnage de 10 i/s
(stride 2 → 6 950 images analysées). Aucune donnée n'a quitté le PC (D-11).

| Mesure | Résultat |
|--------|----------|
| Images analysées | 6 950 (sur 13 900) |
| Vitesse d'inférence | 11,7 images/s |
| Calcul GPU | 596,14 s, soit **64,3 s GPU par minute de vidéo** |
| VRAM maximale (torch, processus) | 204,6 Mo |
| Joueurs détectés par image | médiane **16** (p10 : 9,4 · p90 : 19) |
| Ballon visible | **48,2 %** des images (3 352 / 6 950) |
| Confiance moyenne | 0,678 |
| Pistes | 6 087 (durée médiane : 4 images) |

Deux enseignements honnêtes :

1. **Le mapping des classes compte.** Une première exécution avec la
   convention contiguë 0–79 (YOLO) n'a vu aucun joueur : l'API rfdetr
   renvoie les identifiants COCO bruts (1 = personne, 37 = ballon).
   Corrigé et verrouillé par un test.
2. **Les pistes se fragmentent** (6 087 pistes, 4 images de durée médiane) :
   le suivi simple par association perd les joueurs aux chevauchements.
   Suffisant pour compter et situer, pas encore pour suivre un individu :
   c'est l'objet de C7. La confiance 0,678 (< 0,7) s'affichera donc en
   « indicatif » sur la fiche — c'est le comportement voulu.

### Projection de coût sur Modal L4 (pour un match de 90 min)

Tarif relevé par Claude le 01/12 : 0,000222 $ HT/s (≈ 0,80 $ HT/h).

| Hypothèse de vitesse L4 | Calcul GPU pour 90 min | Coût HT |
|-------------------------|-----------------------:|--------:|
| Identique à la RTX 4070 Laptop | 90 × 64,3 = 5 787 s | **1,28 $ HT** |
| Deux fois plus rapide | 2 894 s | 0,64 $ HT |
| Deux fois plus lente | 11 574 s | 2,57 $ HT |

**Fourchette retenue : 0,64 à 2,57 $ HT par match de 90 min**, hors
transferts et ingestion (l'ingestion CPU de 9 min 16 s a pris ~2 min en
local). La L4 de Modal est généralement plus rapide qu'une carte portable,
mais l'inférence y est faite image par image comme ici : la fourchette
reste volontairement large avant une mesure réelle sur L4.

Extrait de contrôle annoté : `data/out/snboys/detect/controle.mp4`
(30 s, local uniquement, jamais dans Git ni en ligne).
