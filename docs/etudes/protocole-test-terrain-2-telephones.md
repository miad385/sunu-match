# Protocole de test terrain — mode 2 téléphones (lot 7D)

But : valider en conditions réelles le placement calculé, l'assistant de cadrage, le signal de synchro, la détection de mouvement et la qualité de l'analyse. Trois sessions, une par type de terrain.

## Terrains et réglages

| Session | Terrain | Hauteur | Recul (calculé par /materiel) | Objectif |
|---|---|---|---|---|
| A | 5 contre 5 / futsal | 2,6 m | ≈ 3,5 m | 0,5× 4K 30 i/s |
| B | 7 ou 8 contre 8 | 2,6 m puis 4 m | ≈ 4,5 à 5 m | 0,5× 4K 30 i/s |
| C | 11 contre 11 amateur | 4 m puis 6 m (si mât disponible) | ≈ 7 m | 0,5× 4K 30 i/s |

Mesurer le terrain réel (longueur, largeur) au décamètre et saisir « Mon terrain » dans le calculateur : le terrain n'est jamais standard.

## Déroulé (chaque session)

1. Installer le mât à la ligne médiane, au recul indiqué. Noter la hauteur réelle de l'objectif.
2. Sur chaque téléphone : écran Filmer > Filmer en direct > Moitié gauche / Moitié droite > « Préparer le cadrage » > « Activer le niveau à bulle ». Chronométrer le temps de cadrage (cible : moins de 3 minutes pour les deux).
3. Démarrer les deux enregistrements, puis « Signal de synchro » sur un téléphone.
4. À la mi-temps : déplacer volontairement un téléphone (pivot d'environ 2°) pendant 10 secondes, puis le remettre (test du recalage).
5. Fin : envoyer, lancer l'analyse.

## Mesures à relever

| Mesure | Source | Seuil d'acceptation |
|---|---|---|
| Écart de synchro | `rapport.sync.offset_s` vs claquement filmé | ≤ 1 image (33 ms) |
| Confiance de synchro | `rapport.sync.confidence` | ≥ 0,9 avec bips |
| Déplacement détecté | `panorama.motion[].events` | « moved » dans les 2 s, « settled » au retour |
| Couture | relecture du panoramique | aucun dédoublement de joueur hors foule dense |
| Précision 2D | 10 points connus (coins, points de penalty) | ≤ précision annoncée par le calculateur × 1,5 |
| Ballon détecté au fond | stats de détection | ≥ 60 % des images où il est visible |
| Batterie / chauffe | relevé à la fin | ≥ 20 % restants, pas d'arrêt thermique |

## Règles

- Vidéos de personnes réelles : jamais dans Git (règle S2). Stockage privé R2, consentement des équipes.
- Mineurs : uniquement avec l'accord écrit des responsables, matchs en visibilité privée.
- Résultats consignés dans `docs/07-tests.md` avec la date, le terrain et les téléphones utilisés.
