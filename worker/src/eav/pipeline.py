"""Orchestration du pipeline.

Contrat unique : run(job) -> dict. Une étape qui échoue est journalisée et
n'interrompt pas les suivantes quand elles peuvent encore produire quelque
chose. On livre ce qu'on a, avec une confiance honnête.
"""
from __future__ import annotations

import json
import tempfile
import traceback
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from .config import SETTINGS, PitchProfile
from .ingest import audio_energy, concat_segments, estimate_shake, make_hls, make_proxy, make_thumbs, probe
from .jobs import CostMeter


@dataclass
class StageResult:
    name: str
    ok: bool
    seconds: float = 0.0
    confidence: float | None = None
    artifacts: dict[str, str] = field(default_factory=dict)
    metrics: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


@dataclass
class PipelineResult:
    status: str
    stages: list[StageResult] = field(default_factory=list)
    confidence: float = 0.0
    cost_cents: float = 0.0
    gpu_seconds: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "confidence": round(self.confidence, 2),
            "cost_cents": round(self.cost_cents, 4),
            "gpu_seconds": round(self.gpu_seconds, 2),
            "stages": [asdict(s) for s in self.stages],
        }


def _stage(result: PipelineResult, name: str, fn):
    """Exécute une étape en isolant son échec."""
    meter = CostMeter()
    try:
        out = fn()
        sr = StageResult(name=name, ok=True, seconds=round(meter.seconds, 2))
        if isinstance(out, StageResult):
            sr = out
            sr.seconds = round(meter.seconds, 2)
        result.stages.append(sr)
        return sr
    except Exception as exc:  # noqa: BLE001 — l'échec d'une étape ne tue pas le match
        result.stages.append(
            StageResult(name=name, ok=False, seconds=round(meter.seconds, 2),
                        error=f"{type(exc).__name__}: {exc}", metrics={"trace": traceback.format_exc()[-1200:]})
        )
        return None


def run_ingest(
    inputs: list[str | Path],
    out_dir: str | Path,
    pitch: PitchProfile,
    with_hls: bool = True,
    on_progress: Callable[[float, str], None] | None = None,
) -> PipelineResult:
    """Étapes 1 et 2 sans GPU : recollage, proxy, HLS, vignettes, audio, stabilité.

    Utilisable immédiatement sur une vidéo réelle, sans modèle ni carte
    graphique. C'est ce qui permet de valider la chaîne avant d'investir
    dans l'inférence.
    """
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    result = PipelineResult(status="running")
    state: dict[str, Any] = {}

    def _concat() -> StageResult:
        master = concat_segments([Path(p) for p in inputs], out_dir / "master.mp4")
        info = probe(master)
        state["master"] = master
        state["info"] = info
        return StageResult(
            name="ingest.concat", ok=True,
            artifacts={"master": str(master)},
            metrics={
                "duration_s": round(info.duration_s, 2),
                "resolution": f"{info.width}x{info.height}",
                "fps": info.fps,
                "portrait": info.is_portrait,
                "segments": len(inputs),
            },
        )

    def _proxy() -> StageResult:
        def encoding_progress(fraction: float) -> None:
            if on_progress is not None:
                on_progress((1 + fraction) / len(stages), f"Création de l’aperçu · {round(fraction * 100)} % encodé")

        proxy = make_proxy(state["master"], out_dir / "proxy.mp4",
                           height=SETTINGS.proxy_height, fps=25, duration_s=state["info"].duration_s,
                           on_progress=encoding_progress if on_progress else None)
        state["proxy"] = proxy
        return StageResult(name="ingest.proxy", ok=True, artifacts={"proxy": str(proxy)})

    def _hls() -> StageResult:
        master_pl = make_hls(state["master"], out_dir / "hls")
        return StageResult(name="ingest.hls", ok=True, artifacts={"hls": str(master_pl)})

    def _thumbs() -> StageResult:
        thumbs = make_thumbs(state["master"], out_dir / "thumbs", count=8)
        return StageResult(name="ingest.thumbs", ok=True,
                           artifacts={"thumbs_dir": str(out_dir / "thumbs")},
                           metrics={"count": len(thumbs)})

    def _audio() -> StageResult:
        energy = audio_energy(state["master"], window_s=1.0)
        state["audio_peaks"] = energy.peaks_s
        return StageResult(
            name="ingest.audio", ok=True,
            confidence=0.6 if energy.peaks_s else 0.3,
            metrics={"peaks_s": energy.peaks_s, "samples": int(energy.rms.size)},
        )

    def _shake() -> StageResult:
        shake = estimate_shake(state["master"])
        state["shake"] = shake
        # Une caméra très agitée plafonne la confiance de tout ce qui suit.
        return StageResult(name="ingest.shake", ok=True,
                           confidence=round(max(0.3, 1.0 - shake), 2),
                           metrics={"shake_index": round(shake, 3)})

    stages = [("concat", _concat, "Lecture de la vidéo"), ("proxy", _proxy, "Création de l’aperçu")]
    if with_hls:
        stages.append(("hls", _hls, "Préparation du flux vidéo"))
    stages.extend([("thumbs", _thumbs, "Création des vignettes"),
                   ("audio", _audio, "Lecture de la piste sonore"),
                   ("shake", _shake, "Mesure de la stabilité")])
    for index, (name, action, message) in enumerate(stages):
        if on_progress is not None:
            on_progress(index / len(stages), message)
        _stage(result, f"ingest.{name}", action)
        if index == 0 and "master" not in state:
            result.status = "failed"
            return result

    confidences = [s.confidence for s in result.stages if s.confidence is not None]
    result.confidence = float(sum(confidences) / len(confidences)) if confidences else 0.0
    result.status = "done" if any(s.ok for s in result.stages) else "failed"

    # Candidats de temps forts utilisables tout de suite, sans aucune inférence.
    peaks = state.get("audio_peaks", [])
    (out_dir / "highlights_candidates.json").write_text(
        json.dumps(
            {
                "source": "energie_audio",
                "pitch": {"length_m": pitch.length_m, "width_m": pitch.width_m, "marking": pitch.marking},
                "shake_index": state.get("shake"),
                "candidates": [
                    {"t_s": round(p, 1), "window": [max(0, round(p - 8, 1)), round(p + 12, 1)],
                     "confidence": 0.35, "note": "pic d'ambiance sonore"}
                    for p in peaks
                ],
            },
            ensure_ascii=False, indent=2,
        ),
        encoding="utf-8",
    )
    return result


def run(job: dict[str, Any]) -> dict[str, Any]:
    """Point d'entrée unique du worker, appelé par Modal ou par la CLI."""
    job_type = job.get("type", "ingest")
    pitch = PitchProfile(**job.get("pitch", {})) if isinstance(job.get("pitch"), dict) else PitchProfile()
    inputs = job.get("inputs") or []
    out_dir = job.get("out_dir") or tempfile.mkdtemp(prefix="eav-")

    if job_type == "ingest":
        return run_ingest(inputs, out_dir, pitch).to_dict()

    # Les étapes d'inférence arrivent au sprint suivant : on refuse proprement
    # plutôt que de prétendre les exécuter.
    return {
        "status": "failed",
        "error": f"étape « {job_type} » pas encore implémentée dans cette version du worker",
        "stages": [],
        "confidence": 0.0,
    }
