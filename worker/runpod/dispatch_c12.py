"""Orchestre les tâches RunPod autorisées dans la file Supabase de Netlify."""
from __future__ import annotations

import argparse
import os
import re
import tempfile
import time
from pathlib import Path
from zipfile import BadZipFile, ZipFile

import httpx
from botocore.exceptions import BotoCoreError, ClientError
from dispatch import payload_for, run_remote, storage

from eav.config import SETTINGS
from eav.jobs import JobClient, LeaseRenewer
from eav.local_worker import IngestStorage
from eav.web_results import MAX_WEB_BYTES, publish


def _venue_map_from_pitch_profile(profile: dict | None) -> dict | None:
    """Construit une carte métrique standard depuis pitch_profiles lorsqu'aucun complexe n'est rattaché."""
    if not isinstance(profile, dict):
        return None
    length_m = float(profile.get("length_m") or 0)
    width_m = float(profile.get("width_m") or 0)
    if length_m <= 0 or width_m <= 0:
        return None
    marking = str(profile.get("marking") or "full")
    template = "half_pitch" if marking == "half" else "none" if marking == "none" else "full_11"
    return {
        "length_m": length_m,
        "width_m": width_m,
        "marking_template": template,
        "custom_lines": [],
        "pitch_polygon_m": [[0.0, 0.0], [width_m, 0.0], [width_m, length_m], [0.0, length_m]],
        "pitch_lines": [],
    }


def _venue_map_options(jobs, match: dict) -> dict | None:
    """Reconstruit la carte JSON du complexe (C9) ou se replie sur pitch_profiles."""
    pitch_id = match.get("venue_pitch_id")
    if pitch_id:
        pitches = jobs.select("venue_pitches", {"id": str(pitch_id)}, "field_id,polygon_m,custom_lines")
        if pitches:
            pr = pitches[0]
            fields = jobs.select("venue_fields", {"id": pr["field_id"]}, "length_m,width_m,marking_template,custom_lines")
            if fields:
                fr = fields[0]
                raw = {
                    "length_m": fr["length_m"],
                    "width_m": fr["width_m"],
                    "marking_template": fr.get("marking_template") or "full_11",
                    "custom_lines": fr.get("custom_lines") or [],
                    "pitch_polygon_m": pr.get("polygon_m") or [],
                    "pitch_lines": pr.get("custom_lines") or [],
                }
                spot_id = match.get("camera_spot_id")
                if spot_id:
                    spots = jobs.select("venue_camera_spots", {"id": str(spot_id)}, "x_m,y_m,height_m")
                    if spots:
                        raw["spot"] = {
                            "x_m": spots[0]["x_m"],
                            "y_m": spots[0]["y_m"],
                            "height_m": spots[0].get("height_m") or 1.6,
                        }
                return raw
    return _venue_map_from_pitch_profile(match.get("pitch_profiles"))


def analysis_options(jobs, match_id, recording_id, profile):
    """Construit la configuration à partir des repères, cartes et dimensions saisis."""
    matches = jobs.select(
        "matches",
        {"id": match_id},
        "format,venue_pitch_id,camera_spot_id,pitch_profiles(length_m,width_m,marking)",
    )
    match = matches[0] if matches else {}
    corners = jobs.select("pitch_calibrations", {"recording_id": recording_id},
                          "strategy,polygon,reference_ms")
    calibration = corners[0] if corners else {}
    rec_cal = jobs.select("recording_calibrations", {"recording_id": recording_id},
                          "landmarks,reference_ms")
    landmarks = rec_cal[0].get("landmarks") if rec_cal else None
    reference_ms = (rec_cal[0].get("reference_ms") if rec_cal else None) or calibration.get("reference_ms") or 0
    venue_map = _venue_map_options(jobs, match)
    fixed = profile == "fixed_wide"
    polygon = calibration.get("polygon") if calibration.get("strategy") == "polygon" else None
    opts = {"precision": "fp16", "sample_fps": 5, "web_results": True,
            "camera": "fixed" if fixed else "moving", "polygon": polygon,
            "roi": True, "tiles": True, "tiles_require_roi": fixed and bool(polygon),
            "tile_every": 3, "batch_size": 4,
            "reference_ms": reference_ms,
            "pitch": match.get("pitch_profiles") or {}, "match_format": match.get("format")}
    if venue_map:
        opts["venue_map"] = venue_map
    if landmarks:
        opts["landmarks"] = landmarks
    return opts


def publish_results(s3, media, prefix, attempt, directory):
    """Publie le format C12 privé après contrôle des noms et de la taille des fichiers."""
    bucket = os.environ["SUNU_R2_OUTPUT_BUCKET"]
    for name in ("tracks.parquet", "detections.parquet", "summary.json", "web-results.zip"):
        if s3.head_object(Bucket=bucket, Key=attempt + name)["ContentLength"] <= 0:
            raise ValueError("Artefact R2 vide")
    for name in ("summary.json", "web-results.zip"):
        s3.download_file(bucket, attempt + name, str(directory / name))
    with ZipFile(directory / "web-results.zip") as archive:
        entries = archive.infolist()
        names = {item.filename for item in entries}
        if ("meta.json" not in names or len(names) != len(entries) or len(names) > 301
                or any(item.file_size > MAX_WEB_BYTES or
                       not re.fullmatch(r"meta\.json|timeline-[0-9]{3}\.json", item.filename) for item in entries)):
            raise ValueError("Index des résultats C12 invalide")
        files = {name: archive.read(name) for name in names}
    media.upload_object("proxies", directory / "summary.json", prefix + "/summary.json", "application/json")
    publish(lambda path, key, kind: media.upload_object("proxies", path, key, kind), prefix, files)


def process_recording(jobs, s3, media, job):
    """Soumet une tentative au plus et reprend l’identifiant distant après une coupure."""
    match_id, recording_id = job.match_id, job.recording_id
    prefix = f"{match_id}/{recording_id}"
    attempt = f"netlify/jobs/{job.id}/{job.attempts}/"
    request = jobs.select("runpod_dispatch", {"job_id": job.id}, "recording_id,remote_id")[0]
    if request["recording_id"] != recording_id:
        raise ValueError("Enregistrement de la demande différent")
    with tempfile.TemporaryDirectory(prefix="sunu-runpod-") as temporary:
        directory = Path(temporary)
        remote_id = request["remote_id"]
        payload = None
        if remote_id is None:
            rec = jobs.select("recordings", {"id": recording_id, "match_id": match_id},
                              "status,proxy_uri,raw_uri,capture_profile")[0]
            raw_uri = rec.get("raw_uri") or ""
            if raw_uri.startswith("r2://"):
                source = raw_uri[5:]
            else:
                if rec["status"] != "ready" or rec["proxy_uri"] != f"proxies/{prefix}/proxy.mp4":
                    raise ValueError("Aperçu privé indisponible")
                proxy = directory / "proxy.mp4"
                media.download_object("proxies", prefix + "/proxy.mp4", proxy)
                source = attempt + "proxy.mp4"
                s3.upload_file(str(proxy), os.environ["SUNU_R2_INPUT_BUCKET"], source)
            payload = payload_for(s3, source, attempt,
                                  analysis_options(jobs, match_id, recording_id, rec["capture_profile"]))

        def save_remote(identity):
            jobs.update("runpod_dispatch", {"job_id": job.id}, {"remote_id": identity})

        remote = run_remote(payload, remote_id=remote_id, on_submitted=save_remote)
        if remote["status"] != "COMPLETED" or not isinstance(remote.get("output"), dict) or "error" in remote["output"]:
            raise ValueError("La tentative distante n’a pas produit de résultats")
        publish_results(s3, media, prefix, attempt, directory)
        # Le temps d’exécution API n’est pas une preuve de facturation. Le coût est rapproché
        # séparément à la facture, par identifiant RunPod, avec runpod/benchmark.py.
        jobs.update("jobs", {"id": job.id, "status": "running"}, {
            "gpu_seconds": max(0.0, float(remote.get("executionTime") or 0) / 1000),
        })
        jobs.complete(job.id)


def main():
    """Active le consommateur uniquement avec une autorisation explicite de dépense."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-billed", action="store_true")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if not args.allow_billed or os.getenv("SUNU_RUNPOD_ENABLED") != "1":
        parser.error("Exécution bloquée tant que le budget RunPod n’est pas activé.")
    if not os.environ.get("SUNU_RUNPOD_ENDPOINT") or not os.environ.get("RUNPOD_API_KEY"):
        parser.error("Configure l’endpoint Netlify indépendant et sa clé RunPod.")
    if {os.getenv("SUNU_R2_INPUT_BUCKET"), os.getenv("SUNU_R2_OUTPUT_BUCKET")} != {
        "sunu-match-netlify-input", "sunu-match-netlify-output"
    } or os.environ["SUNU_R2_INPUT_BUCKET"] != "sunu-match-netlify-input":
        parser.error("Les deux buckets privés de SUNU MATCH Netlify sont requis.")
    s3 = storage()
    jobs = JobClient()
    try:
        with IngestStorage(SETTINGS) as media:
            while True:
                jobs.expire_stale()
                job = jobs.claim("runpod", lease_seconds=240, types=["detect"])
                if job:
                    try:
                        with LeaseRenewer(jobs, job.id, 240, 35):
                            process_recording(jobs, s3, media, job)
                    except (ValueError, BadZipFile, httpx.HTTPStatusError) as error:
                        print(f"Job {job.id} à vérifier ({type(error).__name__})", flush=True)
                        jobs.fail(job.id, "Analyse distante indisponible. L’aperçu reste disponible.")
                    except (OSError, BotoCoreError, ClientError, httpx.TransportError, KeyError, IndexError, TypeError) as error:
                        # Le bail expirera. Un travail distant identifié sera repris, jamais resoumis.
                        print(f"Job {job.id} interrompu ({type(error).__name__})", flush=True)
                if args.once:
                    return
                time.sleep(5)
    finally:
        jobs.close()


if __name__ == "__main__":
    main()
