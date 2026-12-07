"""Entrée RunPod Serverless et transfert des artefacts R2 privés."""
from __future__ import annotations

import os
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
from urllib.parse import parse_qs, urlsplit

import httpx
from engine import analyze

ARTIFACTS = ("summary.json", "tracks.parquet", "detections.parquet", "predictions.json", "web-results.zip")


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
        urls = {name: signed_r2_url(url) for name, url in payload["put_urls"].items() if name in ARTIFACTS}
        options = payload.get("options", {})
        benchmark = options.get("annotated_frames") or options.get("precision") == "fp32"
        if benchmark and os.getenv("SUNU_BENCHMARK") != "1":
            return {"error": "Benchmark désactivé sur cet endpoint"}
        required = set(ARTIFACTS[:3])
        if options.get("annotated_frames"):
            required.add("predictions.json")
        if options.get("web_results"):
            required.add("web-results.zip")
        if not required.issubset(urls):
            return {"error": "URLs de sortie manquantes"}
        with TemporaryDirectory(prefix="sunu-") as directory, httpx.Client(
            timeout=httpx.Timeout(90, connect=15), follow_redirects=False, trust_env=False
        ) as client:
            root = Path(directory)
            source = root / "source"
            start = monotonic()
            limit = int(os.getenv("SUNU_MAX_SOURCE_BYTES", str(18 * 1024**3)))
            with client.stream("GET", source_url) as response, source.open("wb") as stream:
                response.raise_for_status()
                received = 0
                for block in response.iter_bytes(1024 * 1024):
                    received += len(block)
                    if received > limit:
                        return {"error": "Source trop grande pour cette tentative"}
                    stream.write(block)
            downloaded = monotonic()
            output = root / "output"
            result = analyze(source, output, options)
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
            return {"artifacts": uploaded, "summary": result, "transfer": {
                "source_bytes": received, "download_s": downloaded - start,
                "upload_s": monotonic() - analyzed,
            }}
    except (httpx.HTTPError, OSError, RuntimeError, ValueError, KeyError, TypeError) as error:
        # Les erreurs HTTP peuvent contenir une URL porteuse de droits.
        return {"error": type(error).__name__}


if __name__ == "__main__":
    import runpod

    runpod.serverless.start({"handler": handler})
