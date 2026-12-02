"""Interface en ligne de commande du worker.

Exemple, sans GPU ni modèle, sur une vraie vidéo de match :

    python -m eav.cli ingest --input match.mp4 --out ./sortie --pitch 105x68

Produit : master recollé, proxy d'analyse, HLS, vignettes, courbe d'ambiance
sonore et une liste de temps forts candidats dans highlights_candidates.json.
"""
from __future__ import annotations

import argparse
import json
import logging
import math
import sys
from pathlib import Path
from typing import Any

from .config import PitchProfile
from .pipeline import run_ingest


def _json_arg(value: str) -> Any:
    """Valeur JSON d'une option : texte JSON en ligne, OU chemin d'un fichier
    .json existant. Le fichier est lu en « utf-8-sig » : PowerShell 5.1
    (Windows) ajoute un BOM aux fichiers UTF-8, et il supprime les guillemets
    du JSON passé en ligne à un programme natif — d'où le fichier."""
    path = Path(value)
    if path.suffix.lower() == ".json" and path.is_file():
        return json.loads(path.read_text(encoding="utf-8-sig"))
    return json.loads(value)

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="eav", description="Worker d'analyse SUNU MATCH")
    sub = parser.add_subparsers(dest="command", required=True)

    ing = sub.add_parser("ingest", help="recollage, proxy, HLS, vignettes, ambiance sonore")
    ing.add_argument("--input", "-i", action="append", required=True,
                     help="fichier vidéo (répéter l'option pour plusieurs segments)")
    ing.add_argument("--out", "-o", required=True, help="dossier de sortie")
    ing.add_argument("--pitch", default="105x68", help="dimensions du terrain, ex. 105x68 ou 40x20:small")
    ing.add_argument("--no-hls", action="store_true", help="ignorer la génération HLS (plus rapide)")

    work = sub.add_parser("work", help="traite les jobs sur ce poste")
    work.add_argument("--once", action="store_true", help="traite au plus un job")
    work.add_argument("--poll-seconds", type=float, default=10, help="intervalle si la file est vide")
    work.add_argument("--provider", default="local", choices=["local", "local-gpu"],
                      help="local = ingestion (CPU) ; local-gpu = détection (carte NVIDIA)")

    det = sub.add_parser("detect", help="détection locale sur un proxy, sans aucun envoi")
    det.add_argument("--input", "-i", required=True, help="proxy.mp4 local")
    det.add_argument("--out", "-o", required=True, help="dossier de sortie")
    det.add_argument("--step-fps", type=float, default=10.0, help="images analysées par seconde")
    det.add_argument("--annotate-seconds", type=float, default=30.0,
                     help="durée de l'extrait annoté de contrôle (0 pour le désactiver)")
    det.add_argument("--pitch-polygon", default=None,
                     help='contour de l\'aire de jeu, JSON : "[[x, y], …]" (≥ 4 points, 0 à 1)')
    det.add_argument("--reference-ms", type=int, default=None,
                     help="instant (ms) de l'image où le polygone a été tracé")
    det.add_argument("--pitch-spec", default=None,
                     help='délimitation C8 complète, JSON : {"strategy": "far_line", '
                          '"far_line": [[x, y], …], "match_side": "below", '
                          '"side_lines": [{"points": [[x, y], …], "side": "left"}], '
                          '"snap": true, "reference_ms": 25000, "capture_profile": "handheld"}')
    det.add_argument("--venue-map", default=None,
                     help='carte du complexe (C9) : fichier .json, ou JSON en ligne : {"length_m": 105.5, "width_m": 67.5, '
                          '"marking_template": "full_11", "pitch_polygon_m": [[x, y], …], '
                          '"spot": {"x_m": …, "y_m": …, "height_m": 1.6}}')
    det.add_argument("--landmarks", default=None,
                     help='repères manuels (C9, D-31) : fichier .json, ou JSON en ligne : '
                          '[{"image": [u, v], "ground": [x, y]}, …] (≥ 3 avec poste connu, ≥ 4 sinon)')
    det.add_argument("--sensors", default=None,
                     help="chemin du sensors.json de l'enregistrement (gyroscope, GPS)")
    det.add_argument("--match-format", default=None,
                     help='format du match, ex. "8x8" — fourchette d\'effectif attendue')

    args = parser.parse_args(argv)

    if args.command == "work":
        if not math.isfinite(args.poll_seconds) or args.poll_seconds <= 0:
            parser.error("--poll-seconds doit être strictement positif")
        logging.basicConfig(level=logging.INFO, format="%(message)s")
        logging.getLogger("httpx").setLevel(logging.WARNING)
        from .detect_worker import DetectionJobError, run_gpu_worker
        from .local_worker import IngestionError, run_worker

        try:
            if args.provider == "local-gpu":
                return run_gpu_worker(once=args.once, poll_seconds=args.poll_seconds)
            return run_worker(once=args.once, poll_seconds=args.poll_seconds)
        except KeyboardInterrupt:
            return 130
        except (IngestionError, DetectionJobError) as exc:
            print(str(exc), file=sys.stderr)
            return 1

    if args.command == "detect":
        # Local uniquement (D-11) : aucun envoi, aucune écriture en base.
        from .detect_worker import DetectionJobError, run_detect, write_annotated_excerpt
        from .pitch import parse_pitch_polygon

        logging.basicConfig(level=logging.INFO, format="%(message)s")
        source = Path(args.input)
        if not source.exists():
            print(f"fichier introuvable : {source}", file=sys.stderr)
            return 2
        if not math.isfinite(args.step_fps) or args.step_fps <= 0:
            parser.error("--step-fps doit être strictement positif")
        pitch_polygon = None
        if args.pitch_polygon is not None:
            try:
                pitch_polygon = parse_pitch_polygon(args.pitch_polygon)
            except ValueError as exc:
                parser.error(f"--pitch-polygon : {exc}")
            if args.reference_ms is None:
                parser.error("--pitch-polygon exige --reference-ms (instant du tracé)")
        elif args.reference_ms is not None:
            parser.error("--reference-ms n'a de sens qu'avec --pitch-polygon")
        pitch = None
        declared_profile = None
        if args.pitch_spec is not None:
            from .detect_worker import PitchSpec
            try:
                raw = _json_arg(args.pitch_spec)
                pitch = PitchSpec(
                    strategy=raw.get("strategy", "none"),
                    polygon=[tuple(p) for p in raw["polygon"]] if raw.get("polygon") else None,
                    far_line=[tuple(p) for p in raw["far_line"]] if raw.get("far_line") else None,
                    match_side=raw.get("match_side", "below"),
                    side_lines=[
                        ([tuple(p) for p in entry["points"]], entry["side"])
                        for entry in raw.get("side_lines") or []
                    ],
                    snap=bool(raw.get("snap", True)),
                    reference_ms=int(raw.get("reference_ms", 0)),
                    fixed_camera=bool(raw.get("fixed_camera", False)),
                )
                declared_profile = raw.get("capture_profile")
            except (KeyError, TypeError, ValueError) as exc:
                parser.error(f"--pitch-spec : {exc}")
        venue_map = None
        if args.venue_map is not None:
            from .calibration import VenueMap
            try:
                venue_map = VenueMap.from_json(_json_arg(args.venue_map))
            except (KeyError, TypeError, ValueError) as exc:
                parser.error(f"--venue-map : {exc}")
        landmarks = None
        if args.landmarks is not None:
            try:
                landmarks = list(_json_arg(args.landmarks))
            except (TypeError, ValueError) as exc:
                parser.error(f"--landmarks : {exc}")
        sensors = None
        if args.sensors is not None:
            try:
                sensors = json.loads(Path(args.sensors).read_text(encoding="utf-8-sig"))
            except (OSError, ValueError) as exc:
                parser.error(f"--sensors : {exc}")
        try:
            result = run_detect(
                source, Path(args.out), step_fps=args.step_fps,
                pitch_polygon=pitch_polygon, reference_ms=args.reference_ms,
                pitch=pitch, declared_profile=declared_profile,
                venue_map=venue_map, landmarks=landmarks, sensors=sensors,
                match_format=args.match_format,
            )
            if args.annotate_seconds > 0:
                control = Path(args.out) / "controle.mp4"
                write_annotated_excerpt(
                    source, result, control, seconds=args.annotate_seconds,
                    venue_map=venue_map,
                )
            print(json.dumps(result.summary, ensure_ascii=False, indent=2))
            return 0
        except DetectionJobError as exc:
            print(str(exc), file=sys.stderr)
            return 1

    if args.command == "ingest":
        missing = [p for p in args.input if not Path(p).exists()]
        if missing:
            print(f"fichier introuvable : {', '.join(missing)}", file=sys.stderr)
            return 2
        result = run_ingest(
            inputs=args.input,
            out_dir=args.out,
            pitch=PitchProfile.parse(args.pitch),
            with_hls=not args.no_hls,
        )
        print(json.dumps(result.to_dict(), ensure_ascii=False, indent=2))
        return 0 if result.status == "done" else 1

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
