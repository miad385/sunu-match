"""Entrée RunPod Serverless et transfert des artefacts R2 privés."""
from __future__ import annotations

import gzip
import os
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
from urllib.parse import parse_qs, urlsplit

import httpx
from engine import analyze

ARTIFACTS = ("summary.json", "tracks.parquet", "detections.parquet", "predictions.json", "web-results.zip",
             "panorama.mp4")
CHECKPOINT = "checkpoint.json.gz"   # point de reprise des matchs longs (hors ARTIFACTS : jamais exigé)
CHECKPOINT_FILE = "detect_checkpoint.json"


def _fetch_checkpoint(client: httpx.Client, url: str, output: Path) -> bool:
    """Récupère le point de reprise d'une tâche précédente ; absent = départ de zéro."""
    response = client.get(url)
    if response.status_code == 404:
        return False
    response.raise_for_status()
    output.mkdir(parents=True, exist_ok=True)
    (output / CHECKPOINT_FILE).write_bytes(gzip.decompress(response.content))
    return True


def _push_checkpoint(client: httpx.Client, url: str, path: Path) -> None:
    """Envoie le point de reprise compressé sur R2 (même clé à chaque fois)."""
    body = gzip.compress(path.read_bytes(), compresslevel=5)
    client.put(url, content=body, headers={"Content-Length": str(len(body))}).raise_for_status()


def _download(client: httpx.Client, url: str, target: Path, limit: int) -> int:
    """Télécharge une source vidéo par blocs ; refuse au-delà de la limite."""
    received = 0
    with client.stream("GET", url) as response, target.open("wb") as stream:
        response.raise_for_status()
        for block in response.iter_bytes(1024 * 1024):
            received += len(block)
            if received > limit:
                raise OverflowError("Source trop grande pour cette tentative")
            stream.write(block)
    return received


def _stitch(source_a: Path, source_b: Path, root: Path, options: dict) -> tuple[Path, dict]:
    """Mode 2 téléphones : synchro audio, calibration puis panoramique (vidéo caméra fixe)."""
    from eav import stitch

    infos = [stitch.probe(source_a), stitch.probe(source_b)]
    work_h = int(min(1080, max(360, min(i["height"] or 720 for i in infos))))
    rig = stitch.calibrate(source_a, source_b, work_h=work_h, samples=int(options.get("stitch_samples", 6)))
    panorama = root / "panorama.mp4"
    pano = stitch.render_panorama(source_a, source_b, rig, panorama, fps=float(options.get("stitch_fps", 25)),
                                  max_width=int(options.get("stitch_max_width", 3840)))
    report = {
        "mode": "two_phones",
        "panorama": pano,
        "sync": {"offset_s": round(rig.offset_s, 3), "confidence": round(rig.sync_confidence, 2), "source": "auto"},
        "rig": {"order": rig.order, "inliers": rig.inliers, "confidence": round(rig.confidence, 2)},
    }
    return panorama, report


def signed_r2_url(value: str) -> str:
    """Limite les écritures sortantes au seul endpoint S3 R2 configuré."""
    url = urlsplit(value)
    expected = os.environ["SUNU_R2_HOST"]
    if (url.scheme != "https" or url.netloc != expected or url.fragment
            or not expected.endswith(".r2.cloudflarestorage.com")
            or "X-Amz-Signature" not in parse_qs(url.query)):
        raise ValueError("URL R2 invalide")
    return value


def allowed_source_url(value: str) -> str:
    """Autorise soit une URL signée R2 privée, soit un aperçu signé Supabase Storage."""
    url = urlsplit(value)
    if url.scheme != "https" or url.fragment:
        raise ValueError("URL source invalide")
    expected_r2 = os.getenv("SUNU_R2_HOST", "")
    if (expected_r2 and url.netloc == expected_r2
            and expected_r2.endswith(".r2.cloudflarestorage.com")
            and "X-Amz-Signature" in parse_qs(url.query)):
        return value
    expected_supa = os.getenv("SUNU_SUPABASE_HOST", "")
    host_ok = (url.netloc == expected_supa) if expected_supa else url.netloc.endswith(".supabase.co")
    if (host_ok and url.path.startswith("/storage/v1/object/sign/")
            and "token" in parse_qs(url.query)):
        return value
    raise ValueError("URL source non autorisée")


def handler(job: dict) -> dict:
    """Télécharge une vidéo, analyse et téléverse uniquement les sorties prévues."""
    payload = job["input"]
    if payload.get("version") != 1:
        return {"error": "Version du contrat inconnue"}
    try:
        source_url = allowed_source_url(payload["source_url"])
        source_url_b = allowed_source_url(payload["source_url_b"]) if payload.get("source_url_b") else None
        urls = {name: signed_r2_url(url) for name, url in payload["put_urls"].items()
                if name in ARTIFACTS or name == CHECKPOINT}
        checkpoint_get = signed_r2_url(payload["checkpoint_url"]) if payload.get("checkpoint_url") else None
        options = payload.get("options", {})
        benchmark = options.get("annotated_frames") or options.get("precision") == "fp32"
        if benchmark and os.getenv("SUNU_BENCHMARK") != "1":
            return {"error": "Benchmark désactivé sur cet endpoint"}
        required = set(ARTIFACTS[:3])
        if options.get("annotated_frames"):
            required.add("predictions.json")
        if options.get("web_results"):
            required.add("web-results.zip")
        if source_url_b:
            required.add("panorama.mp4")
        if not required.issubset(urls):
            return {"error": "URLs de sortie manquantes"}
        with TemporaryDirectory(prefix="sunu-") as directory, httpx.Client(
            timeout=httpx.Timeout(90, connect=15), follow_redirects=False, trust_env=False
        ) as client:
            root = Path(directory)
            source = root / "source"
            start = monotonic()
            output = root / "output"
            resumed = False
            if checkpoint_get and options.get("resume"):
                try:
                    resumed = _fetch_checkpoint(client, checkpoint_get, output)
                except (httpx.HTTPError, OSError, ValueError, EOFError):
                    pass
            if options.get("resume_required") and not resumed:
                return {"error": "Le point de reprise est indisponible ou illisible. Aucun nouveau calcul lancé."}
            limit = int(os.getenv("SUNU_MAX_SOURCE_BYTES", str(18 * 1024**3)))
            try:
                received = _download(client, source_url, source, limit)
                if source_url_b:
                    received += _download(client, source_url_b, root / "source_b", limit)
            except OverflowError as error:
                return {"error": str(error)}
            downloaded = monotonic()
            stitch_report = None
            if source_url_b:
                try:
                    source, stitch_report = _stitch(source, root / "source_b", root, options)
                except ValueError as error:
                    # Messages rédigés pour l'utilisateur, sans URL ni secret.
                    return {"error": f"Assemblage 2 téléphones : {error}"}
                options = {**options, "camera": "fixed"}
            # Budget de détection : au-delà, pause propre et reprise par une nouvelle tâche,
            # plutôt qu'un arrêt brutal par RunPod qui perd tout (#634, 09/12/2026).
            budget = float(options.get("time_budget_s") or 0)
            deadline = start + budget if budget > 0 else None
            push = None
            if CHECKPOINT in urls:
                def push(path: Path) -> None:
                    _push_checkpoint(client, urls[CHECKPOINT], path)
            from eav.detect_worker import CheckpointUnavailable, DetectionPaused

            try:
                result = analyze(source, output, options, deadline=deadline, on_checkpoint=push)
            except CheckpointUnavailable as error:
                return {"error": str(error)}
            except DetectionPaused as pause:
                if push is None:
                    return {"error": "Budget de temps atteint sans point de reprise"}
                push(pause.checkpoint)
                return {"partial": True, "resumed": resumed,
                        "progress": {"last_frame": pause.last_index, "total_frames": pause.total_frames,
                                     "ratio": round(pause.last_index / max(1, pause.total_frames), 4)},
                        "transfer": {"source_bytes": received, "download_s": downloaded - start,
                                     "analysis_s": monotonic() - downloaded}}
            if stitch_report:
                import json

                summary_path = output / "summary.json"
                data = json.loads(summary_path.read_text(encoding="utf-8"))
                data["stitch"] = stitch_report
                summary_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                shutil.move(str(source), output / "panorama.mp4")  # sans copie en mémoire
                result = {**result, "stitch": stitch_report}
            analyzed = monotonic()
            uploaded = []
            for name in ARTIFACTS:
                if name not in required:
                    continue
                with (output / name).open("rb") as stream:
                    response = client.put(urls[name], content=iter(lambda: stream.read(1024 * 1024), b""),
                                          headers={"Content-Length": str((output / name).stat().st_size)})
                    response.raise_for_status()
                uploaded.append(name)
            return {"artifacts": uploaded, "summary": result, "resumed": resumed, "transfer": {
                "source_bytes": received, "download_s": downloaded - start,
                "upload_s": monotonic() - analyzed,
            }}
    except (httpx.HTTPError, OSError, RuntimeError, ValueError, KeyError, TypeError) as error:
        # Les erreurs HTTP peuvent contenir une URL porteuse de droits.
        return {"error": type(error).__name__}


if __name__ == "__main__":
    import runpod

    runpod.serverless.start({"handler": handler})
