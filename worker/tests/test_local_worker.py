from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from unittest.mock import Mock, call
from uuid import uuid4

import pytest

from eav import local_worker
from eav.jobs import Job, JobClient
from eav.local_worker import IngestStorage, work_once


@pytest.fixture
def video(tmp_path: Path) -> Path:
    output = tmp_path / "synthetique.mp4"
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=25",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=16000",
        "-t", "2", "-c:v", "libx264", "-c:a", "aac", str(output),
    ], check=True, timeout=20)
    return output


@pytest.fixture
def mocks(video: Path) -> tuple[Mock, Mock, Job]:
    match, recording = str(uuid4()), str(uuid4())
    job = Job(42, "ingest", match, recording, {}, 1)
    jobs, storage = Mock(spec=JobClient), Mock(spec=IngestStorage)
    jobs.claim.return_value = job
    rows = {
        "recordings": [{"id": recording}],
        "matches": [{"pitch_profiles": None}],
        "recording_segments": [{
            "idx": 0, "uploaded": True, "uri": f"segments/{match}/{recording}/0000.mp4",
        }],
        "jobs": [],  # aucune détection déjà en file (C6)
    }
    jobs.select.side_effect = lambda table, *_args, **_kwargs: rows[table]
    storage.download_segment.side_effect = lambda _name, destination: shutil.copyfile(video, destination)
    return jobs, storage, job


def test_ingestion_locale_termine_le_job_et_depose_les_resultats(mocks) -> None:
    jobs, storage, job = mocks
    assert work_once(jobs, storage) == "done"
    # E-031 : bail court renouvelé pendant le calcul (et non bail d'une heure).
    jobs.claim.assert_called_once_with(provider="local", lease_seconds=local_worker.INGEST_LEASE_SECONDS)
    assert local_worker.INGEST_LEASE_SECONDS <= 300
    prefix = f"{job.match_id}/{job.recording_id}"
    uploads = {args[1]: args[2] for args, _ in storage.upload_proxy_asset.call_args_list}
    assert uploads[f"{prefix}/proxy.mp4"] == "video/mp4"
    assert uploads[f"{prefix}/highlights_candidates.json"] == "application/json"
    assert sum(name.startswith(f"{prefix}/thumbs/") and mime == "image/jpeg"
               for name, mime in uploads.items()) == 8
    assert all(".m3u8" not in name for name in uploads)
    scope = {"id": job.recording_id, "match_id": job.match_id}
    assert jobs.update.call_args_list[0] == call("recordings", scope, {"status": "ingesting"})
    assert jobs.update.call_args_list[-1] == call("recordings", scope, {
        "proxy_uri": f"proxies/{prefix}/proxy.mp4", "status": "ready", "duration_ms": 2000,
    })
    jobs.complete.assert_called_once_with(job.id, cost_cents=0, gpu_seconds=0)
    jobs.fail.assert_not_called()
    # C6 : l'ingestion réussie met en file le job de détection pour le worker GPU.
    detect_rows = [c for c in jobs.insert.call_args_list if c.args[0] == "jobs"]
    assert len(detect_rows) == 1
    assert detect_rows[0].args[1][0]["type"] == "detect"
    assert detect_rows[0].args[1][0]["recording_id"] == job.recording_id


def test_proxy_trop_lourd_est_refuse_avant_tout_depot(mocks, monkeypatch) -> None:
    jobs, storage, job = mocks
    monkeypatch.setattr(local_worker, "MAX_FILE_BYTES", 1024)
    assert work_once(jobs, storage) == "failed"
    storage.upload_proxy_asset.assert_not_called()
    jobs.complete.assert_not_called()
    assert jobs.fail.call_args.args[0] == job.id
    assert "50 Mo par fichier" in jobs.fail.call_args.args[1]
    assert jobs.update.call_args.args[2] == {"status": "failed"}


def test_segment_introuvable_laisse_les_entrees_intactes(mocks) -> None:
    jobs, storage, job = mocks
    storage.download_segment.side_effect = FileNotFoundError
    assert work_once(jobs, storage) == "failed"
    storage.upload_proxy_asset.assert_not_called()
    jobs.complete.assert_not_called()
    jobs.fail.assert_called_once_with(
        job.id, "Segment 1 introuvable dans le stockage.", cost_cents=0, gpu_seconds=0,
    )
    assert jobs.update.call_args.args[2] == {"status": "failed"}


def test_bail_renouvele_pendant_le_calcul(mocks, monkeypatch) -> None:
    """E-031 : le bail d'ingestion est renouvelé pendant le calcul, sinon un
    PC éteint en pleine ingestion resterait invisible pendant une heure."""
    jobs, storage, job = mocks
    monkeypatch.setattr(local_worker, "INGEST_RENEW_EVERY_SECONDS", 0.1)
    assert work_once(jobs, storage) == "done"
    jobs.renew_lease.assert_called()
    for c in jobs.renew_lease.call_args_list:
        assert c.args == (job.id, local_worker.INGEST_LEASE_SECONDS)
