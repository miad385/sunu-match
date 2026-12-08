"""C12 (D-38) : résultats d'analyse publiés pour la fiche du match en ligne."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from unittest.mock import Mock

import numpy as np
import pytest

from eav import web_results
from eav.detect_worker import landmarks_to_frames, work_once_gpu
from eav.jobs import Job, JobClient
from eav.local_worker import IngestStorage
from eav.simulated_detector import SimulatedDetector


def _studio(n: int, boxes_per_frame: int = 3) -> dict:
    """Sortie de build_studio minimale : n images à 10 i/s."""
    timeline = [{
        "f": i, "t_ms": i * 100, "calibrated": True,
        "boxes": [[k, 10.4 + k, 20.6, 40.2 + k, 90.9, "A" if k % 2 else "B"]
                  for k in range(boxes_per_frame)],
        "ball": [60.2, 60.7, 70.1, 70.4], "ball_m": [12.345, 6.78],
        "xy": {str(k): [1.234 * k, 2.345] for k in range(boxes_per_frame)},
        "carrier": 1,
    } for i in range(n)]
    return {
        "meta": {"length_m": 52.75, "width_m": 33.75, "width": 1280, "height": 720},
        "quality": {"indicative": True, "notes": ["test"], "calibrated_rate": 0.5},
        "teams": {"1": {"team": "A", "confidence": 0.8, "source": "auto"}},
        "team_stats": {"A": {"passes": 3}, "B": {"passes": 1}},
        "players": [{"track_id": 1, "heatmap": [[0.0] * 16] * 10}],
        "events": [{"t_ms": 1000, "type": "pass", "side": "A", "confidence": 0.6}],
        "possession": [], "template_local": [],
        "timeline": timeline,
    }


def test_frise_en_tranches_de_60_s_a_5_hz() -> None:
    files = web_results.web_payloads(_studio(2000))  # 200 s à 10 i/s
    assert sorted(files) == ["meta.json", "timeline-000.json", "timeline-001.json",
                             "timeline-002.json", "timeline-003.json"]
    meta = json.loads(files["meta.json"])
    assert meta["schema"] == 1 and "timeline" in meta and meta["timeline"]["hz"] == 5.0
    assert meta["timeline"]["files"][0] == "timeline-000.json"
    assert "frames" not in meta and meta["team_stats"]["A"]["passes"] == 3
    first = json.loads(files["timeline-000.json"])
    assert len(first["frames"]) == 300  # 60 s × 5 Hz
    row = first["frames"][1]
    assert row["t"] == 200 and row["b"][0] == [0, 10, 21, 40, 91, "B"]
    assert row["om"] == [12.3, 6.8] and row["p"]["1"] == [1.2, 2.3] and row["k"] == 1
    assert all(len(b) <= web_results.MAX_WEB_BYTES for b in files.values())


def test_frise_trop_lourde_est_allegee() -> None:
    files = web_results.web_payloads(_studio(600, boxes_per_frame=60))
    meta = json.loads(files["meta.json"])
    assert meta["timeline"]["hz"] < 5.0
    assert any("allégée" in n for n in meta["quality"]["notes"])
    assert all(len(b) <= web_results.MAX_WEB_BYTES for b in files.values())


def test_publication_meta_en_dernier() -> None:
    seen: list[str] = []
    web_results.publish(lambda path, key, ctype: seen.append(key), "m/r",
                        web_results.web_payloads(_studio(50)))
    assert seen[-1] == "m/r/analyse/meta.json"
    assert seen[0] == "m/r/analyse/timeline-000.json"


def test_cache_aller_retour(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EAV_CACHE_DIR", str(tmp_path))
    assert web_results.load_cache("rec") is None
    web_results.save_cache("rec", {"fps": 25.0, "arr": np.arange(3)})
    data = web_results.load_cache("rec")
    assert data is not None and data["fps"] == 25.0 and list(data["arr"]) == [0, 1, 2]
    (tmp_path / "rec" / "analyse.pkl").write_bytes(b"illisible")
    assert web_results.load_cache("rec") is None


def test_reperes_horodates_vers_images() -> None:
    out = landmarks_to_frames([{"image": [1, 2], "ground": [3, 4], "t_ms": 2000},
                               {"image": [1, 2], "ground": [3, 4]},
                               {"image": [1, 2], "ground": [3, 4], "frame": 7}],
                              fps=25.0, reference_ms=400)
    assert [lm["frame"] for lm in out] == [50, 10, 7]


def test_detecteur_simule() -> None:
    frames = [np.zeros((90, 160, 3), dtype=np.uint8)] * 2
    dets = SimulatedDetector().infer_batch(frames, [0, 1])
    assert sum(d.cls == "player" for d in dets) == 20
    assert sum(d.cls == "ball" for d in dets) == 2


@pytest.fixture
def video(tmp_path: Path) -> Path:
    out = tmp_path / "source.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi",
                    "-i", "color=c=green:size=320x180:rate=25", "-t", "4",
                    "-c:v", "libx264", str(out)], check=True, timeout=30)
    return out


def _mocks(video: Path, job_type: str, uploads: dict[str, bytes],
           overrides: list[dict] | None = None) -> tuple[Mock, Mock, Job]:
    job = Job(id=7, match_id="m1", recording_id="r1", type=job_type, attempts=1, payload={})
    jobs, storage = Mock(spec=JobClient), Mock(spec=IngestStorage)
    jobs.claim.return_value = job

    def _select(table: str, _match: dict, _fields: str, order: str | None = None) -> list:
        if table == "recordings":
            return [{"id": "r1", "proxy_uri": "proxies/m1/r1/proxy.mp4", "status": "ready"}]
        if table == "analysis_team_overrides":
            return overrides or []
        return []

    def _download(bucket: str, name: str, destination: Path) -> None:
        if name.endswith("proxy.mp4"):
            destination.write_bytes(video.read_bytes())
            return
        raise FileNotFoundError

    def _upload(bucket: str, source: Path, name: str, ctype: str) -> None:
        uploads[f"{bucket}/{name}"] = source.read_bytes()

    jobs.select.side_effect = _select
    storage.download_object.side_effect = _download
    storage.upload_object.side_effect = _upload
    return jobs, storage, job


def test_detect_publie_les_resultats_web_et_le_cache(video: Path, tmp_path: Path,
                                                      monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EAV_CACHE_DIR", str(tmp_path / "cache"))
    uploads: dict[str, bytes] = {}
    jobs, storage, _ = _mocks(video, "detect", uploads)
    assert work_once_gpu(jobs, storage, detector=SimulatedDetector()) == "done"
    names = [k for k in uploads if "/analyse/" in k]
    assert names[-1] == "proxies/m1/r1/analyse/meta.json"
    meta = json.loads(uploads["proxies/m1/r1/analyse/meta.json"])
    assert meta["schema"] == 1 and meta["timeline"]["files"]
    assert "quality" in meta and "team_stats" in meta
    assert (tmp_path / "cache" / "r1" / "analyse.pkl").is_file()
    jobs.complete.assert_called_once()


def test_job_stats_recalcule_avec_les_corrections(video: Path, tmp_path: Path,
                                                   monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EAV_CACHE_DIR", str(tmp_path / "cache"))
    first: dict[str, bytes] = {}
    jobs, storage, _ = _mocks(video, "detect", first)
    assert work_once_gpu(jobs, storage, detector=SimulatedDetector()) == "done"
    track = next(iter(json.loads(first["proxies/m1/r1/analyse/meta.json"])["teams"]))

    again: dict[str, bytes] = {}
    jobs, storage, _ = _mocks(video, "stats", again,
                              overrides=[{"track_id": int(track), "team": "autres"}])
    assert work_once_gpu(jobs, storage) == "done"
    meta = json.loads(again["proxies/m1/r1/analyse/meta.json"])
    assert meta["teams"][track] == {"team": "autres", "role": "referee", "confidence": 1.0, "source": "validated"}
    jobs.complete.assert_called_once()


def test_job_stats_sans_cache_relance_la_detection(video: Path, tmp_path: Path,
                                                    monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EAV_CACHE_DIR", str(tmp_path / "vide"))
    jobs, storage, _ = _mocks(video, "stats", {})
    assert work_once_gpu(jobs, storage) == "done"
    jobs.insert.assert_called_once_with(
        "jobs", [{"match_id": "m1", "recording_id": "r1", "type": "detect", "max_attempts": 1}])
