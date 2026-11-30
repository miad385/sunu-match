# Worker d'analyse SUNU MATCH

Pipeline vidéo : ingestion, géométrie, détection, suivi, événements, statistiques.

## Essai immédiat, sans GPU ni modèle

L'ingestion complète tourne sur un simple processeur. Utile pour valider la
chaîne sur une vraie vidéo de match avant d'investir dans l'inférence.

```bash
pip install -e ".[dev]"
python -m eav.cli ingest -i /chemin/match.mp4 -o ./sortie --pitch 105x68
```

Produit dans `./sortie` :

| Fichier | Contenu |
|---------|---------|
| `master.mp4` | les segments recollés |
| `proxy.mp4` | 720p à 25 i/s — c'est sur lui que tourne l'analyse |
| `hls/master.m3u8` | lecture adaptative 480p + 720p |
| `thumbs/` | 8 vignettes réparties (servent aussi à la calibration manuelle) |
| `highlights_candidates.json` | **temps forts repérés par l'ambiance sonore** |

Le dernier fichier est le plus intéressant : un but, c'est d'abord un pic sonore.
Cette détection ne coûte rien et fonctionne même sur une vidéo tremblante ou en
contre-jour, là où la vision échoue.

Sur plusieurs segments issus de la capture mobile :
```bash
python -m eav.cli ingest -i seg_0000.mp4 -i seg_0001.mp4 -i seg_0002.mp4 -o ./sortie
```

Terrain non standard :
```bash
python -m eav.cli ingest -i petit_camp.mp4 -o ./sortie --pitch 40x20:small
```

## Tests

```bash
PYTHONPATH=src:. pytest -q
```

Les tests de géométrie et d'événements n'ont besoin d'aucun modèle : ils
vérifient la justesse mathématique (reprojection sous 50 cm, rejet des
téléportations, triple confirmation des buts) sur des scénarios fabriqués.

## Déploiement GPU

```bash
modal secret create sunu-match-env SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... CF_R2_...
modal deploy modal_app.py
```

## Licences — à ne jamais oublier

Le détecteur de production est **RF-DETR (Apache 2.0)**. Ultralytics / YOLO est
en **AGPL-3.0** : l'utiliser dans ce service imposerait de publier tout le code
source, ou d'acheter une licence entreprise. Il n'entre pas dans `pyproject.toml`.
