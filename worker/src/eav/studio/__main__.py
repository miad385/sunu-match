"""Studio d'analyse local de SUNU MATCH (C10, D-33).

Usage (PowerShell, dans C:\\dev\\sunu-match) :

    .\\worker\\.venv\\Scripts\\python.exe -m eav.studio "C:\\chemin\\video.mp4"
        [--venue-map data\\venues\\snboys.json] [--format 8x8] [--out dossier]

1. prépare un aperçu (proxy) si nécessaire ;
2. ouvre la configuration guidée dans le navigateur (D-32) : poste,
   repères touchés sur l'image (à un ou plusieurs instants), terrain loué ;
3. lance la détection et le recalage sur la carte graphique locale ;
4. produit le lecteur (player.html) et le rapport (rapport.html), puis les
   ouvre. Rien n'est envoyé : tout reste dans le dossier de sortie (D-11).
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import traceback
import webbrowser
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .server import STATIC, StudioState, serve


def _write_outputs(out_dir: Path, data: dict[str, Any]) -> None:
    """studio.json, plus studio-data.js : les pages fonctionnent aussi en
    ouvrant directement le fichier (sans serveur)."""
    text = json.dumps(data, ensure_ascii=False)
    (out_dir / "studio.json").write_text(text, encoding="utf-8")
    (out_dir / "studio-data.js").write_text(f"window.STUDIO = {text};\n", encoding="utf-8")
    for page in ("player.html", "rapport.html", "studio.css", "studio-common.js"):
        shutil.copyfile(STATIC / page, out_dir / page)


def _prepare_proxy(video: Path, out_dir: Path,
                   progress: Callable[[float, str], None] | None = None) -> tuple[Path, list[float]]:
    """Aperçu H.264 720p et pics sonores, par l'ingestion existante (sans HLS)."""
    from ..config import PitchProfile
    from ..pipeline import run_ingest

    proxy = out_dir / "ingest" / "proxy.mp4"
    peaks_file = out_dir / "ingest" / "highlights_candidates.json"
    if not proxy.is_file():
        print("Préparation de l'aperçu (quelques minutes pour une longue vidéo)…", flush=True)
        result = run_ingest([video], out_dir / "ingest", PitchProfile(), with_hls=False, on_progress=progress)
        if not proxy.is_file():
            error = next((stage.error for stage in result.stages if not stage.ok), None)
            raise RuntimeError(f"Impossible de préparer la vidéo. {error or ''}".strip())
    peaks: list[float] = []
    if peaks_file.is_file():
        raw = json.loads(peaks_file.read_text(encoding="utf-8"))
        peaks = [float(c["t_s"]) for c in raw.get("candidates", [])]
    return proxy, peaks


def run_analysis(state: StudioState, peaks: list[float], *, step_fps: float = 10.0,
                 detector: Any = None,
                 progress: Callable[[float, str], None] | None = None) -> None:
    """Analyse le match configuré et installe le recalcul des équipes."""
    proxy, out_dir = state.proxy, state.out_dir
    config = state.config or {}
    from ..calibration import VenueMap
    from ..detect_worker import run_detect
    from .analysis import build_studio

    venue_map = (VenueMap.from_json(config["venue"])
                 if config.get("venue") and config.get("calibration_mode") != "indicative" else None)
    landmarks = config.get("landmarks") or None
    match_format = config.get("format") or state.info.get("format")
    state.message = "Détection des joueurs et recalage (carte graphique)…"
    result = run_detect(proxy, out_dir / "detect", step_fps=step_fps,
                        venue_map=venue_map, landmarks=landmarks,
                        declared_profile=config.get("capture_profile"),
                        match_format=match_format, detector=detector,
                        on_progress=progress)
    summary = getattr(result, "summary", None) or {}
    sampled_fps = summary.get("sample_fps", step_fps)

    overrides_file = out_dir / "equipes.json"

    def rebuild(overrides: dict[int, str] | None = None) -> None:
        if overrides is not None:
            saved = json.loads(overrides_file.read_text(encoding="utf-8")) \
                if overrides_file.is_file() else {}
            saved.update({str(k): v for k, v in overrides.items()})
            overrides_file.write_text(json.dumps(saved, indent=2), encoding="utf-8")
        saved = json.loads(overrides_file.read_text(encoding="utf-8")) \
            if overrides_file.is_file() else {}
        state.message = "Calcul des statistiques…"
        data = build_studio(
            result, proxy=proxy, venue_map=venue_map, fps=float(state.info["fps"] or 25.0),
            step_fps=sampled_fps, width=int(state.info["width"]), height=int(state.info["height"]),
            team_overrides={int(k): v for k, v in saved.items()},
            audio_peaks_s=peaks,
        )
        data["meta"]["video"] = "ingest/proxy.mp4"
        data["meta"]["video_name"] = state.info["video_name"]
        data["meta"]["duration_ms"] = state.info["duration_ms"]
        data["meta"]["format"] = match_format
        data["meta"]["capture_profile"] = summary.get("capture_profile", config.get("capture_profile"))
        data["meta"]["requested_step_fps"] = step_fps
        _write_outputs(out_dir, data)

    if progress is not None:
        progress(0.0, "Calcul des statistiques")
    rebuild()
    if progress is not None:
        progress(1.0, "Calcul des statistiques")
    state.on_teams = rebuild
    state.phase, state.message = "ready", "Analyse terminée"



def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="eav.studio", description=__doc__.split("\n")[0])
    parser.add_argument("video", help="chemin de la vidéo du match, sur ce PC")
    parser.add_argument("--venue-map", default=None, help="carte du complexe (.json)")
    parser.add_argument("--format", default=None, help='format du match, ex. "8x8"')
    parser.add_argument("--out", default=None, help="dossier de sortie (défaut : à côté de la vidéo)")
    parser.add_argument("--step-fps", type=float, default=10.0, help="images analysées par seconde")
    parser.add_argument("--port", type=int, default=0, help="port local (défaut : libre)")
    parser.add_argument("--no-browser", action="store_true", help="ne pas ouvrir le navigateur")
    args = parser.parse_args(argv)

    video = Path(args.video).expanduser()
    if not video.is_file():
        parser.error(f"vidéo introuvable : {video}")
    out_dir = Path(args.out) if args.out else video.with_name(video.stem + "_sunu")
    out_dir.mkdir(parents=True, exist_ok=True)

    from ..ingest import probe

    proxy, peaks = _prepare_proxy(video, out_dir)
    info = probe(proxy)
    venue = None
    if args.venue_map:
        venue = json.loads(Path(args.venue_map).read_text(encoding="utf-8-sig"))
    state = StudioState(out_dir, proxy, {
        "width": int(info.width), "height": int(info.height),
        "fps": float(info.fps or 25.0), "duration_ms": int(info.duration_s * 1000),
        "format": args.format, "video_name": video.name,
    }, venue)

    httpd = serve(state, args.port)
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"Studio ouvert : {url}  (Ctrl+C pour quitter)", flush=True)
    if not args.no_browser:
        webbrowser.open(url)

    try:
        while not state.config_ready.wait(1):  # attente interruptible par Ctrl+C
            if state.stop.is_set():
                return 0
        run_analysis(state, peaks, step_fps=args.step_fps)
        print(f"Lecteur : {url}player.html   Rapport : {url}rapport.html", flush=True)
        print(f"Fichiers : {out_dir}", flush=True)
        while not state.stop.wait(1):
            pass
        return 0
    except KeyboardInterrupt:
        print("Studio fermé.")
        return 0
    except Exception as exc:  # noqa: BLE001 — l'erreur est montrée, jamais avalée
        state.phase, state.message = "error", f"Erreur : {exc}"
        traceback.print_exc()
        print("Le studio reste ouvert pour afficher l'erreur. Ctrl+C pour quitter.")
        try:
            while not state.stop.wait(1):
                pass
        except KeyboardInterrupt:
            pass
        return 1
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    sys.exit(main())
