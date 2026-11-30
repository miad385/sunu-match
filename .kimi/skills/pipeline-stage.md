# Compétence : écrire une étape de worker

Gabarit obligatoire pour tout module de worker/src/eav/ :
- signature `def run(job: dict) -> dict`
- entrée : chemins de fichiers, jamais des données en mémoire venant du chat
- sortie : artefact écrit sur disque/objet + dict {artifacts, metrics, cost, confidence}
- `confidence` calculée et documentée (comment, sur quelle base)
- mesure du temps et des secondes GPU, écrites dans jobs
- échec non bloquant : on persiste ce qui a été produit, on journalise, on continue
- un test pytest sur tests/fixtures/clip30s.mp4
- aucune dépendance AGPL
