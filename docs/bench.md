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

## C7 — Délimitation du terrain + ByteTrack (01/12, RTX 4070 Laptop)

Même vidéo SN Boys, même machine, même stride. Polygone de délimitation à
7 points tracé sur l'image de référence (t = 25 s) excluant le second
terrain voisin ; suivi ByteTrack (`trackers` 2.7.1, Apache 2.0) à la place
de l'association gloutonne.

| Métrique | AVANT (C6) | APRÈS (C7) |
|----------|-----------:|-----------:|
| Joueurs par image, médiane | 16 | **10** (p10 : 3 · p90 : 17) |
| Personnes exclues hors terrain | — | 41,3 % |
| Images sans filtre (polygone douteux) | — | 1 449 (20,9 %) |
| Pistes | 6 087 | **3 670** |
| Durée médiane d'une piste | 4 images | **6 images** |
| Durée p90 | 46 images | 33 images |
| Pistes ≥ 25 images | 1 086 | 565 |
| Ballon visible | 48,2 % | 32,3 % |
| Confiance moyenne | 0,678 | 0,687 |
| Calcul GPU | 596,14 s | 661,19 s |
| Vitesse | 11,7 images/s | ~10,5 images/s |

### Lecture honnête

1. **Le filtre fait ce qu'on lui demande.** −40 % de personnes retenues :
   les joueurs du second terrain et une partie des spectateurs sortent des
   statistiques. Vérifié à l'œil sur `controle-c7.mp4` : près de
   l'image de référence le polygone colle au bord du terrain ; sur les
   grands panoramiques il dérive encore et coupe parfois des joueurs.
   D'où le garde-fou : les images où le recalage est douteux (20,9 %)
   sont marquées `unreliable` et le filtre n'y est **pas** appliqué
   (dégradation gracieuse : on préfère garder une statistique indicative
   qu'en fabriquer une fausse).
2. **ByteTrack améliore la stabilité** (médiane 4 → 6 images, −40 % de
   pistes parasites), mesuré aussi sur cas synthétiques : une traversée =
   une piste ; une occultation ≤ 4 images est rattrapée. Au-delà, nouvelle
   piste : pas de ré-identification, c'est l'objet de C8.
3. **Cible E-035 non atteinte** : la durée médiane visée était ≥ 25
   images, nous mesurons 6. La médiane reste tirée vers le bas par les
   entrées/sorties de cadre nombreuses (match filmé au téléphone, cadrage
   serré mouvant) et par les pistes courtes de détections isolées. La
   métrique « pistes ≥ 25 images » recule en valeur absolue parce que le
   filtre supprime des images aux pistes (fragmentation acceptée contre
   exclusions fausses). Le suivi longue distance demandera la
   ré-identification d'apparence (C8), pas seulement le mouvement.
4. **Le ballon recule** (48 → 32 %) : les images où le polygone est
   douteux excluent moins, mais le filtre écarte aussi les détections de
   ballon projetées hors limites quand le recalage est approximatif.
   À surveiller en C8.
5. **Ce qui a failli passer inaperçu** : une première exécution avec
   composition d'homographies en chaîne excluait **96,2 %** des personnes
   (dérive cumulative). Diagnostiqué à l'œil sur la vidéo de contrôle,
   corrigé par ré-ancrage ORB direct sur l'image de référence toutes les
   10 images échantillonnées + garde-fou. Leçon : une métrique globale ne
   suffit pas, la vidéo de contrôle annotée est indispensable.

Extrait de contrôle annoté : `data/out/snboys/detect-c7/controle-c7.mp4`
(30 s, local uniquement, jamais dans Git ni en ligne).
