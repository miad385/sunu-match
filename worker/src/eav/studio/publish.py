"""Rattachement privé d'une analyse Studio locale à un match en ligne (admin uniquement).

Usage (PowerShell, depuis la racine) :
    python -m eav.studio.publish <dossier_analyse> --match-id <UUID> --recording-id <UUID> [--skip-proxy] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any
from uuid import UUID

from .. import web_results
from ..jobs import JobClient
from ..local_worker import MAX_FILE_BYTES, IngestStorage, load_work_settings


def publish_studio_analysis(
    analysis_dir: Path,
    match_id: str,
    recording_id: str,
    *,
    jobs: JobClient | None = None,
    storage: IngestStorage | None = None,
    skip_proxy: bool = False,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Publie meta.json + timeline-*.json (et l'aperçu <= 50 Mo si demandé) vers le stockage privé."""
    UUID(match_id)
    UUID(recording_id)
    studio_file = analysis_dir / "studio.json"
    if not studio_file.is_file():
        raise FileNotFoundError(f"studio.json introuvable dans {analysis_dir}")
    data = json.loads(studio_file.read_text(encoding="utf-8"))
    files = web_results.web_payloads(data)
    prefix = f"{match_id}/{recording_id}"
    proxy = analysis_dir / "ingest" / "proxy.mp4"
    proxy_bytes = proxy.stat().st_size if proxy.is_file() else 0
    upload_proxy = not skip_proxy and proxy.is_file()
    if upload_proxy and proxy_bytes > MAX_FILE_BYTES:
        raise ValueError(
            f"Aperçu trop volumineux ({proxy_bytes} octets > {MAX_FILE_BYTES}) pour Supabase Alpha : "
            "utilise --skip-proxy ou raccorde R2 avant envoi."
        )
    if dry_run:
        return {
            "dry_run": True,
            "prefix": prefix,
            "files": sorted(files),
            "total_json_bytes": sum(len(b) for b in files.values()),
            "proxy_bytes": proxy_bytes if upload_proxy else 0,
        }
    assert jobs is not None and storage is not None
    rows = jobs.select("recordings", {"id": recording_id}, "id,match_id")
    if not rows or str(rows[0].get("match_id")) != match_id:
        raise ValueError("Enregistrement introuvable pour ce match.")
    uploaded = web_results.publish(
        lambda path, key, ctype: storage.upload_object("proxies", path, key, ctype),
        prefix, files,
    )
    if upload_proxy:
        proxy_key = f"{prefix}/proxy.mp4"
        storage.upload_object("proxies", proxy, proxy_key, "video/mp4")
        jobs.update("recordings", {"id": recording_id}, {
            "proxy_uri": f"proxies/{proxy_key}", "status": "ready",
        })
        uploaded.append(proxy_key)
    return {"dry_run": False, "prefix": prefix, "uploaded": uploaded}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="eav.studio.publish", description=__doc__.split("\n")[0])
    parser.add_argument("analysis_dir", help="dossier de l'analyse Studio contenant studio.json")
    parser.add_argument("--match-id", required=True, help="UUID du match en ligne")
    parser.add_argument("--recording-id", required=True, help="UUID de l'enregistrement cible")
    parser.add_argument("--skip-proxy", action="store_true", help="ne publie que meta.json et timeline-*.json")
    parser.add_argument("--dry-run", action="store_true", help="vérifie et résume sans rien envoyer")
    args = parser.parse_args(argv)

    analysis_dir = Path(args.analysis_dir).expanduser()
    if args.dry_run:
        summary = publish_studio_analysis(
            analysis_dir, args.match_id, args.recording_id,
            skip_proxy=args.skip_proxy, dry_run=True,
        )
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    settings = load_work_settings()
    jobs = JobClient(settings)
    try:
        with IngestStorage(settings) as storage:
            summary = publish_studio_analysis(
                analysis_dir, args.match_id, args.recording_id,
                jobs=jobs, storage=storage, skip_proxy=args.skip_proxy, dry_run=False,
            )
    finally:
        jobs.close()
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
