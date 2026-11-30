<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 7 — PROTOCOLE DE VALIDATION SUR TES VIDÉOS RÉELLES

Tu as annoncé une vidéo amateur de match sur Google Drive : **c'est l'actif le plus important du projet après le code.** Voici comment l'exploiter correctement.

## 7.1 Préparation du jeu de test

```bash
mkdir -p data/raw data/truth data/clips
rclone copy gdrive:eAfricaVision/datasets/match01.mp4 data/raw/ --progress
ffprobe -v quiet -print_format json -show_format -show_streams data/raw/match01.mp4 > data/raw/match01.json
# extrait de 3 minutes contenant au moins 1 but, pour les itérations rapides
ffmpeg -i data/raw/match01.mp4 -ss 00:12:00 -t 00:03:00 -c copy data/clips/m01_extrait.mp4
```

**Travaille toujours sur l'extrait de 3 minutes pendant le développement**, et sur le match complet seulement aux jalons. Un cycle d'itération de 20 secondes au lieu de 15 minutes, c'est 10 fois plus de progrès par journée — et 10 fois moins de GPU brûlé.

## 7.2 Vérité terrain (à faire à la main, une fois, 90 minutes de ton temps)

`data/truth/match01.csv` :
```csv
t_mmss,type,side,shirt,note
12:34,goal,A,9,frappe du pied droit à l'entrée de la surface
13:02,kickoff,,,reprise
15:48,shot,B,7,tir cadré
...
```
Annote au minimum : tous les buts, tous les tirs, les corners, les touches, et **5 minutes de possession seconde par seconde** (c'est suffisant pour calibrer la mesure de possession). Ajoute la liste `dossard → nom` des 22 joueurs.

Cette heure et demie de travail manuel est ce qui transforme « je crois que ça marche » en « je mesure que ça marche à 83 % ». C'est non négociable.

## 7.3 Mesures cibles de la V1

| Mesure | Comment | Cible V1 🟡 | Cible V2 |
|--------|---------|-------------|----------|
| Détection des buts (rappel) | `truth.py` | ≥ 80 % | ≥ 95 % |
| Faux buts (précision) | `truth.py` | ≥ 85 % | ≥ 95 % |
| Détection des tirs | `truth.py` | ≥ 60 % | ≥ 85 % |
| Possession (écart absolu) | sur les 5 min annotées | ≤ 8 points | ≤ 4 points |
| Lecture des dossards (pistes lisibles) | manuel sur 50 crops | ≥ 70 % | ≥ 90 % |
| Affectation d'équipe | manuel sur 50 pistes | ≥ 90 % | ≥ 97 % |
| Stabilité d'identité | nb de changements d'ID par joueur par mi-temps | ≤ 6 | ≤ 2 |
| Distance parcourue | comparaison avec une montre GPS portée par 1 joueur | ±10 % | ±5 % |
| Coût réel par match | `jobs.cost_cents` | ≤ 0,35 $ HT | ≤ 0,20 $ HT |
| Délai de restitution | upload terminé → page prête | ≤ 45 min | ≤ 20 min |

**La mesure « montre GPS »** est la plus parlante commercialement : demande à un joueur de porter une montre connectée pendant un match, puis compare. Si tu es à ±10 % de la montre, tu as un argument de vente que personne ne peut contester.

## 7.4 Boucle d'amélioration

```
mesurer (truth.py) → identifier LE poste le plus faible → une seule modification →
remesurer sur l'extrait → si mieux, valider sur le match complet → consigner dans docs/bench.md
```
Jamais deux modifications à la fois : tu ne saurais pas laquelle a produit le gain. Consigne chaque itération avec sa date, sa modification et son résultat. Au bout de 20 itérations, ce fichier `docs/bench.md` est la preuve technique que tu montreras à un investisseur ou à un partenaire fédéral.

## 7.5 Constituer ton actif de données (le vrai fossé défensif)

À partir du 10ᵉ match analysé, mets en place, **avec consentement explicite** 🔴 :
- conservation des frames échantillonnées + annotations corrigées par les utilisateurs (chaque correction de dossard est une donnée d'entraînement gratuite) ;
- un jeu de données « foot de quartier africain » : terrains poussiéreux ou sableux, maillots dépareillés, lumière dure de midi, vidéo tremblante, spectateurs sur la touche. **Aucun modèle public n'est entraîné sur ça.** C'est précisément là que Veo et Pixellot n'iront pas, et c'est ta barrière à l'entrée.
- à 50 matchs annotés, un affinage (*fine-tuning*) de RF-DETR sur ce jeu de données donnera un bond de précision que les modèles génériques ne peuvent pas suivre.

---
