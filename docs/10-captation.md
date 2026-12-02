# 09 — Les façons de filmer (profils de captation)

SUNU MATCH n'exige aucun matériel ni cadrage particulier : on ne refuse
jamais une vidéo (principe n° 1). En revanche, **la façon de filmer décide
de la règle « qui fait partie du match »** — et c'est une donnée d'entrée,
jamais une constante (principe n° 2).

Ce document décrit les 5 profils reconnus, comment l'application choisit,
et ce que chacun y gagne. C'est la base de la future page d'aide
« Bien filmer son match ».

## Les 5 profils

| Profil | Réponse à « Comment as-tu filmé ? » | Ce que le moteur en déduit |
|--------|--------------------------------------|-----------------------------|
| **A · Plan fixe large** (`fixed_wide`) | « Trépied ou plan large » | La caméra ne bouge pas : le contour tracé une fois reste valable sur toute la vidéo, sans recalage. C'est le cas le plus fiable. |
| **B · À la main, avec lignes** (`handheld`) | « À la main, je suis le jeu » | La caméra bouge : on trace la **ligne du fond**, raccrochée à la ligne blanche à chaque image quand elle est visible. Les spectateurs au-delà ne comptent pas. |
| **C · À la main, sans lignes** (`handheld`, sans raccrochage) | idem, terrain non tracé | La ligne est propagée par le mouvement seul, sans raccrochage : la confiance est **plafonnée à 0,6** et les images de contrôle sont indispensables. |
| **D · Enceinte fermée** (`closed`) | « Terrain fermé (city, futsal) » | Personne ne se tient hors du jeu à l'image : **aucune délimitation n'est demandée**. Toute personne visible compte. |
| **E · Plusieurs caméras / montage** (`multi_cam`) | « Plusieurs caméras ou montage » | Les coupures de plan sont détectées ; chaque plan a sa propre ligne de fond. Un plan sans ligne tracée n'est pas filtré (dégradation gracieuse). |

## Comment l'application choisit

1. **La question, jamais bloquante.** Dès qu'une vidéo existe (captation ou
   import), l'application demande « Comment as-tu filmé ? » — un geste,
   facultatif. L'envoi et l'analyse démarrent sans réponse.
2. **La mesure, toujours.** Pendant l'analyse, le moteur mesure quatre
   indices bon marché : mouvement de caméra entre images, présence de
   longues lignes blanches, coupures de plan (rupture d'histogramme) et
   part du sol. Il en déduit un profil **proposé** :
   - coupures nettes → plusieurs caméras / montage ;
   - caméra quasi fixe (< 0,5 % de la largeur d'image en médiane) → plan fixe ;
   - caméra en mouvement avec lignes → à la main, avec raccrochage ;
   - caméra en mouvement sans lignes → à la main, sans raccrochage.
3. **La réponse fait foi, sauf contradiction nette.** « Terrain fermé » est
   une propriété du lieu, non mesurable à l'image : elle est toujours prise.
   En revanche, déclarer « plan fixe » alors que la caméra bouge nettement
   (ou l'inverse) est contredit par la mesure — et la contradiction est
   écrite dans le résumé (`profile_overridden`, avec sa raison).
4. **La proposition s'affiche sur la fiche du match.** Tant qu'aucune
   délimitation n'existe, le bandeau « Nous proposons : … » permet de
   l'utiliser d'un geste ou de choisir soi-même. Pour « rien à délimiter »,
   un seul geste suffit (proposition du moteur acceptée, `proposed_by: auto`).
5. **Le contrôle visuel, toujours.** Trois images de contrôle (début,
   milieu, fin) montrent qui le moteur a retenu. « C'est bon » les masque ;
   « Corriger la délimitation » rouvre le tracé et relance la détection.

## Ce que l'on gagne à filmer en plan fixe

Le plan fixe large (téléphone posé en hauteur, au milieu de la touche) est
le meilleur compromis pour un club amateur :

- **zéro dérive** : le contour vaut pour tout le match, aucune image
  « non fiable » ;
- **statistiques plus propres** : les spectateurs et le terrain voisin sont
  exclus sans risque de couper un joueur du match ;
- **ballon mieux suivi** : la caméra ne bougeant pas, la trajectoire du
  ballon est jugée dans un repère stable.

Filmer à la main reste accepté — la ligne du fond raccrochée à la ligne
blanche fait le travail — mais chaque panoramique large coûte un peu de
fiabilité. Enceinte fermée : inutile de rien tracer, dites-le simplement.
