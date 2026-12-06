"""Exécute la file d'ingestion privée sur le poste local."""

from __future__ import annotations

import logging
import os
import re
import tempfile
import time
from dataclasses import replace
from pathlib import Path
from typing import Literal, Self
from urllib.parse import quote, urlsplit
from uuid import UUID

import httpx

from .config import SETTINGS, PitchProfile, Settings
from .jobs import Job, JobClient, LeaseRenewer
from .pipeline import PipelineResult, run_ingest

LOGGER = logging.getLogger(__name__)
MAX_FILE_BYTES = 50_000_000
R2_MAX_FILE_BYTES = 5_000_000_000
SEGMENT_NAME = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*")


def _r2_active() -> bool:
    """Indique si Cloudflare R2 est configuré (lève le plafond Supabase 50 Mo)."""
    return bool(
        (os.getenv("SUNU_R2_ACCOUNT_ID") or os.getenv("CF_ACCOUNT_ID") or os.getenv("SUNU_R2_HOST"))
        and (os.getenv("SUNU_R2_ACCESS_KEY_ID") or os.getenv("CF_R2_ACCESS_KEY_ID"))
        and (os.getenv("SUNU_R2_SECRET_ACCESS_KEY") or os.getenv("CF_R2_SECRET_ACCESS_KEY"))
    )
WorkStatus = Literal["idle", "done", "failed"]


class IngestionError(RuntimeError):
    """Motif sans secret que l'utilisateur peut lire."""


def load_work_settings() -> Settings:
    """Lit les paramètres Supabase du shell ou du .env à la racine."""
    env_path = next((path for path in (Path(".env"), Path("../.env")) if path.is_file()), None)
    values: dict[str, str] = {}
    if env_path:
        for line in env_path.read_text(encoding="utf-8-sig").splitlines():
            key, separator, value = line.partition("=")
            if separator and key.strip() in {"SUPABASE_URL", "VITE_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"}:
                values[key.strip()] = value.strip().strip("\"'")
    url = (os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL")
           or values.get("SUPABASE_URL") or values.get("VITE_SUPABASE_URL") or "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or values.get("SUPABASE_SERVICE_ROLE_KEY")
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username
            or parsed.path or parsed.query or parsed.fragment or not key):
        raise IngestionError("Renseigne l’URL HTTPS Supabase et la clé de service dans le fichier .env local.")
    return replace(SETTINGS, supabase_url=url, supabase_service_key=key)


class IngestStorage:
    """Transfère des objets privés sans conserver d'URL dans les journaux."""

    def __init__(self, settings: Settings) -> None:
        self.http = httpx.Client(
            base_url=f"{settings.supabase_url}/storage/v1",
            headers={
                "apikey": settings.supabase_service_key,
                "authorization": f"Bearer {settings.supabase_service_key}",
            },
            timeout=60,
        )

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.http.close()

    def download_segment(self, name: str, destination: Path) -> None:
        """Télécharge un segment vers un fichier temporaire sur disque."""
        with self.http.stream("GET", f"/object/authenticated/segments/{quote(name)}") as response:
            if response.status_code in (400, 404):
                raise FileNotFoundError
            response.raise_for_status()
            with destination.open("wb") as file:
                for chunk in response.iter_bytes():
                    file.write(chunk)

    def download_object(self, bucket: str, name: str, destination: Path) -> None:
        """Télécharge un objet d'un bucket privé (ex. le proxy d'analyse)."""
        with self.http.stream("GET", f"/object/authenticated/{bucket}/{quote(name)}") as response:
            if response.status_code in (400, 404):
                raise FileNotFoundError
            response.raise_for_status()
            with destination.open("wb") as file:
                for chunk in response.iter_bytes():
                    file.write(chunk)

    def upload_object(self, bucket: str, source: Path, name: str, content_type: str) -> None:
        """Dépose un objet dans un bucket privé (proxies, datasets…)."""
        with source.open("rb") as content:
            response = self.http.post(
                f"/object/{bucket}/{quote(name)}",
                headers={
                    "Content-Type": content_type,
                    "Content-Length": str(source.stat().st_size),
                    "x-upsert": "true",
                    "Cache-Control": "max-age=3600",
                },
                content=content,
            )
        response.raise_for_status()

    def upload_proxy_asset(self, source: Path, name: str, content_type: str) -> None:
        """Dépose un résultat C5 dans le bucket privé des aperçus."""
        with source.open("rb") as content:
            response = self.http.post(
                f"/object/proxies/{quote(name)}",
                headers={
                    "Content-Type": content_type,
                    "Content-Length": str(source.stat().st_size),
                    "x-upsert": "true",
                    "Cache-Control": "max-age=3600",
                },
                content=content,
            )
        response.raise_for_status()


def _pitch(jobs: JobClient, match_id: str) -> PitchProfile:
    matches = jobs.select(
        "matches", {"id": match_id}, "pitch_profiles(length_m,width_m,marking,surface,is_estimated)"
    )
    profile = matches[0].get("pitch_profiles") if matches else None
    if not profile:
        return PitchProfile(is_estimated=True)
    return PitchProfile(**profile)


def _download_segments(
    jobs: JobClient, storage: IngestStorage, match_id: str, recording_id: str, directory: Path
) -> list[Path]:
    segments = jobs.select(
        "recording_segments", {"recording_id": recording_id}, "idx,uploaded,uri", order="idx.asc"
    )
    if not segments:
        raise IngestionError("Aucun segment vidéo reçu.")
    prefix = f"segments/{match_id}/{recording_id}/"
    inputs: list[Path] = []
    for index, segment in enumerate(segments):
        uri = segment.get("uri") or ""
        filename = uri.removeprefix(prefix)
        if (segment.get("idx") != index or not segment.get("uploaded") or not uri.startswith(prefix)
                or not SEGMENT_NAME.fullmatch(filename)):
            raise IngestionError(f"Segment {index + 1} manquant ou incomplet.")
        destination = directory / f"{index:06d}{Path(filename).suffix}"
        try:
            storage.download_segment(uri.removeprefix("segments/"), destination)
        except FileNotFoundError:
            raise IngestionError(f"Segment {index + 1} introuvable dans le stockage.") from None
        if destination.stat().st_size == 0:
            raise IngestionError(f"Segment {index + 1} vide.")
        inputs.append(destination)
    return inputs


def _upload_results(storage: IngestStorage, result: PipelineResult, directory: Path, prefix: str) -> int:
    proxy = directory / "proxy.mp4"
    if not proxy.is_file() or not proxy.stat().st_size:
        raise IngestionError("Le worker n’a pas pu produire un aperçu vidéo.")
    limit = R2_MAX_FILE_BYTES if _r2_active() else MAX_FILE_BYTES
    if proxy.stat().st_size > limit:
        size = proxy.stat().st_size / 1_000_000
        if _r2_active():
            raise IngestionError(f"Aperçu de {size:.2f} Mo : la limite R2 est de 5 Go par fichier.")
        raise IngestionError(f"Aperçu de {size:.2f} Mo : l’offre actuelle accepte 50 Mo par fichier.")
    if result.status != "done" or any(not stage.ok for stage in result.stages):
        raise IngestionError("L’ingestion de la vidéo a échoué. Les segments restent disponibles.")
    metadata = directory / "highlights_candidates.json"
    thumbs = sorted((directory / "thumbs").glob("*.jpg"))
    duration = next((stage.metrics["duration_s"] for stage in result.stages
                     if stage.name == "ingest.concat"), 0)
    if not metadata.is_file() or not thumbs or not duration:
        raise IngestionError("Les résultats d’ingestion sont incomplets.")
    for thumb in thumbs:
        storage.upload_proxy_asset(thumb, f"{prefix}/thumbs/{thumb.name}", "image/jpeg")
    storage.upload_proxy_asset(metadata, f"{prefix}/{metadata.name}", "application/json")
    storage.upload_proxy_asset(proxy, f"{prefix}/{proxy.name}", "video/mp4")
    return round(float(duration) * 1000)


# E-031 : bail court renouvelé pendant le calcul — un PC éteint en pleine
# ingestion est détecté en quelques minutes (et non au bout d'une heure),
# ce qui permet à l'utilisateur de relancer sans attendre.
INGEST_LEASE_SECONDS = 300
INGEST_RENEW_EVERY_SECONDS = 60.0


def work_once(jobs: JobClient, storage: IngestStorage) -> WorkStatus:
    """Réserve, traite puis clôture au plus un travail d'ingestion."""
    job = jobs.claim(provider="local", lease_seconds=INGEST_LEASE_SECONDS)
    if job is None:
        return "idle"
    with LeaseRenewer(jobs, job.id, INGEST_LEASE_SECONDS, INGEST_RENEW_EVERY_SECONDS):
        return _process_claimed(jobs, storage, job)


def _process_claimed(jobs: JobClient, storage: IngestStorage, job: Job) -> WorkStatus:
    """Traite un travail d'ingestion déjà réservé, sous renouvellement de bail."""
    recording_filter = None
    try:
        if job.type != "ingest" or not job.match_id or not job.recording_id:
            raise IngestionError("Job d’ingestion incomplet.")
        match_id = str(UUID(job.match_id))
        recording_id = str(UUID(job.recording_id))
        scope = {"id": recording_id, "match_id": match_id}
        if not jobs.select("recordings", scope, "id"):
            raise IngestionError("Cet enregistrement n’appartient pas au match.")
        recording_filter = scope
        jobs.update("recordings", scope, {"status": "ingesting"})
        prefix = f"{match_id}/{recording_id}"
        pitch = _pitch(jobs, match_id)
        with tempfile.TemporaryDirectory(prefix="sunu-ingest-") as temporary:
            directory = Path(temporary)
            inputs = _download_segments(jobs, storage, match_id, recording_id, directory)
            output = directory / "out"
            start = time.monotonic()
            result = run_ingest(inputs, output, pitch, with_hls=False)
            compute_seconds = round(time.monotonic() - start, 2)
            duration_ms = _upload_results(storage, result, output, prefix)
        jobs.update("jobs", {"id": job.id}, {"payload": {**job.payload, "compute_seconds": compute_seconds}})
        jobs.update("recordings", scope, {
            "proxy_uri": f"proxies/{prefix}/proxy.mp4", "status": "ready", "duration_ms": duration_ms,
        })
        # C6 : l'ingestion réussie met en file la détection, traitée par le
        # worker local-gpu. Pas de doublon : on vérifie qu'aucune détection
        # n'est déjà en file ou en cours pour cet enregistrement.
        pending = jobs.select("jobs", {"recording_id": recording_id, "type": "detect"}, "id,status")
        if not any(j.get("status") in ("queued", "running") for j in pending):
            jobs.insert("jobs", [{
                "match_id": match_id, "recording_id": recording_id,
                "type": "detect", "max_attempts": 1,
            }])
        jobs.complete(job.id, cost_cents=0, gpu_seconds=0)
        LOGGER.info("Job %s · ingestion terminée en %.0f s", job.id, compute_seconds)
        return "done"
    except (Exception, KeyboardInterrupt) as exc:
        if isinstance(exc, IngestionError):
            message = str(exc)
        elif isinstance(exc, KeyboardInterrupt):
            message = "Ingestion interrompue sur le poste local."
        else:
            message = "Le worker n’a pas pu terminer l’ingestion. Les segments restent disponibles."
        if recording_filter:
            try:
                jobs.update("recordings", recording_filter, {"status": "failed"})
            except (httpx.HTTPError, ValueError):
                LOGGER.error("Impossible de marquer l’enregistrement du job %s en échec.", job.id)
        try:
            jobs.fail(job.id, message, cost_cents=0, gpu_seconds=0)
        except (httpx.HTTPError, ValueError):
            LOGGER.error("Impossible de clôturer le job %s.", job.id)
        LOGGER.warning("Job %s : %s", job.id, message)
        if isinstance(exc, KeyboardInterrupt):
            raise
        return "failed"


def run_worker(*, once: bool, poll_seconds: float) -> int:
    """Lance le worker sans dépendre d'un service de calcul distant."""
    settings = load_work_settings()
    jobs = JobClient(settings)
    try:
        with IngestStorage(settings) as storage:
            while True:
                try:
                    # E-031 : fait échouer les jobs dont le worker est mort.
                    jobs.expire_stale()
                    status = work_once(jobs, storage)
                except (httpx.HTTPError, ValueError, TypeError, KeyError):
                    LOGGER.error("Impossible d’interroger la file Supabase.")
                    if once:
                        return 1
                    status = "idle"
                if once:
                    return int(status == "failed")
                if status == "idle":
                    time.sleep(poll_seconds)
    finally:
        jobs.close()
