"""Déploiement du worker sur Modal (GPU sans serveur).

Deux fonctions :
 - `analyze` : traite un travail donné, appelée par l'Edge Function de dispatch ;
 - `poll` : boucle de secours qui prend les travaux en file toutes les minutes,
   au cas où un appel direct a été perdu.

Le choix du GPU par défaut est une L4 : c'est le meilleur rapport coût/débit
pour de la détection vidéo (environ 0,80 $ HT l'heure, soit 0,10 à 0,20 $ HT
par match de 90 minutes analysé à 5 images par seconde).
"""
from __future__ import annotations

import os

import modal

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "libgl1", "libglib2.0-0")
    .pip_install_from_pyproject("pyproject.toml", optional_dependencies=["infer"])
    .add_local_python_source("eav")
)

app = modal.App("sunu-match-worker", image=image)

SECRETS = [modal.Secret.from_name("sunu-match-env")]  # SUPABASE_*, CF_R2_*, SSK_*
VOLUME = modal.Volume.from_name("sunu-match-scratch", create_if_missing=True)


@app.function(
    gpu="L4",
    timeout=1800,
    secrets=SECRETS,
    volumes={"/scratch": VOLUME},
    max_containers=3,
)
def analyze(job: dict) -> dict:
    """Traite un travail. Le contrat de sortie est celui de pipeline.run."""
    from eav.pipeline import run

    job.setdefault("out_dir", f"/scratch/{job.get('match_id', 'inconnu')}")
    return run(job)


@app.function(schedule=modal.Period(minutes=1), timeout=900, secrets=SECRETS)
def poll() -> None:
    """Filet de sécurité : reprend les travaux restés en file."""
    from eav.jobs import CostMeter, JobClient

    client = JobClient()
    job = client.claim(provider="modal")
    if job is None:
        return
    meter = CostMeter()
    try:
        result = analyze.remote(
            {"type": job.type, "match_id": job.match_id, "recording_id": job.recording_id, **job.payload}
        )
        if result.get("status") == "done":
            client.complete(job.id, cost_cents=meter.cost_cents, gpu_seconds=meter.seconds)
        else:
            client.fail(job.id, result.get("error", "échec inconnu"),
                        cost_cents=meter.cost_cents, gpu_seconds=meter.seconds)
    except Exception as exc:  # noqa: BLE001
        client.fail(job.id, f"{type(exc).__name__}: {exc}",
                    cost_cents=meter.cost_cents, gpu_seconds=meter.seconds)


@app.local_entrypoint()
def main(video: str = "", pitch: str = "105x68") -> None:
    """Essai depuis ta machine : modal run modal_app.py --video match.mp4"""
    if not video:
        print("usage : modal run modal_app.py --video <fichier> [--pitch 105x68]")
        return
    out = analyze.remote({"type": "ingest", "inputs": [video], "pitch": {}, "match_id": os.path.basename(video)})
    print(out)
