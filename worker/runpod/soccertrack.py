"""Convertit des annotations SoccerTrack v2 (GSR JSON ou MOT CSV/TXT) en manifeste benchmark.py."""
from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from benchmark import write

_PLAYER_LABELS = {"player", "goalkeeper", "keeper", "gk", "referee", "person", "pedestrian", "1", "2", "3"}
_BALL_LABELS = {"ball", "sports ball", "4", "0"}


def _parse_pair(raw: str, cast=int) -> tuple[Any, Any]:
    sep = "x" if "x" in raw.lower() else ","
    left, right = raw.lower().split(sep, 1)
    return cast(left.strip()), cast(right.strip())


def _normalize_cls(raw: Any, default: str | None = None) -> str | None:
    if raw is None:
        return default
    text = str(raw).strip().lower()
    if text in _BALL_LABELS:
        return "ball"
    if text in _PLAYER_LABELS or text.startswith(("player", "goalkeeper", "referee")):
        return "player"
    return default


def scale_xyxy(
    xyxy: tuple[float, float, float, float],
    src_size: tuple[int, int],
    dst_size: tuple[int, int],
) -> list[float] | None:
    """Met à l'échelle une boîte xyxy vers la résolution cible du benchmark."""
    sw, sh = src_size
    dw, dh = dst_size
    if sw <= 0 or sh <= 0 or dw <= 0 or dh <= 0:
        raise ValueError("Résolutions source et cible invalides")
    sx, sy = dw / sw, dh / sh
    x1 = max(0.0, min(float(dw), float(xyxy[0]) * sx))
    y1 = max(0.0, min(float(dh), float(xyxy[1]) * sy))
    x2 = max(0.0, min(float(dw), float(xyxy[2]) * sx))
    y2 = max(0.0, min(float(dh), float(xyxy[3]) * sy))
    if x2 <= x1 or y2 <= y1:
        return None
    return [round(x1, 2), round(y1, 2), round(x2, 2), round(y2, 2)]


def _bbox_to_xyxy(bbox: Any) -> tuple[float, float, float, float] | None:
    if isinstance(bbox, (list, tuple)) and len(bbox) >= 4:
        x, y, w, h = map(float, bbox[:4])
        return x, y, x + w, y + h
    if not isinstance(bbox, dict):
        return None
    if all(k in bbox for k in ("x1", "y1", "x2", "y2")):
        return float(bbox["x1"]), float(bbox["y1"]), float(bbox["x2"]), float(bbox["y2"])
    if all(k in bbox for k in ("x", "y", "w", "h")):
        x, y, w, h = float(bbox["x"]), float(bbox["y"]), float(bbox["w"]), float(bbox["h"])
        return x, y, x + w, y + h
    if all(k in bbox for k in ("x_center", "y_center", "w", "h")):
        w, h = float(bbox["w"]), float(bbox["h"])
        cx, cy = float(bbox["x_center"]), float(bbox["y_center"])
        return cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2
    return None


def load_gsr_annotations(
    path: Path,
    frame_offset: int | None = None,
) -> tuple[dict[int, list[dict[str, Any]]], tuple[int, int] | None]:
    """Charge un fichier GSR JSON (format SoccerNet GameState / SoccerTrack v2)."""
    data = json.loads(path.read_text("utf-8-sig"))
    items = data.get("predictions") if "predictions" in data else data.get("annotations", [])
    categories = {cat["id"]: cat.get("name") for cat in data.get("categories", []) if "id" in cat}
    image_map: dict[Any, int] = {}
    detected_size: tuple[int, int] | None = None
    images = data.get("images", [])
    if images:
        numeric_ids = [int(img["image_id"]) for img in images if str(img.get("image_id", "")).isdigit()]
        auto_offset = -1 if (frame_offset is None and numeric_ids and min(numeric_ids) == 1) else (frame_offset or 0)
        for pos, img in enumerate(images):
            iid = img.get("image_id", img.get("id"))
            if detected_size is None and img.get("width") and img.get("height"):
                detected_size = (int(img["width"]), int(img["height"]))
            if iid is not None:
                image_map[iid] = (int(iid) + auto_offset) if str(iid).isdigit() else pos
    offset = frame_offset or 0

    frames: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for row in items:
        if "frame" in row:
            frame_idx = int(row["frame"]) + offset
        else:
            iid = row.get("image_id")
            if iid in image_map:
                frame_idx = image_map[iid]
            elif iid is not None and str(iid).isdigit():
                frame_idx = int(iid) + (-1 if frame_offset is None else frame_offset)
            else:
                continue
        if frame_idx < 0:
            continue
        attrs = row.get("attributes") or {}
        cat_name = categories.get(row.get("category_id")) or row.get("category") or attrs.get("role")
        cls = _normalize_cls(cat_name, default=_normalize_cls(row.get("category_id")))
        xyxy = _bbox_to_xyxy(row.get("bbox_image", row.get("bbox")))
        if cls is None or xyxy is None:
            continue
        frames[frame_idx].append({"cls": cls, "xyxy": xyxy})
    return dict(frames), detected_size


def load_mot_annotations(
    path: Path,
    default_cls: str = "player",
    frame_offset: int | None = None,
) -> dict[int, list[dict[str, Any]]]:
    """Charge des boîtes au format MOTChallenge CSV/TXT (frame, id, left, top, w, h, ...)."""
    raw_frames: dict[int, list[dict[str, Any]]] = defaultdict(list)
    lines = path.read_text("utf-8-sig").splitlines()
    if not lines:
        return {}
    has_comma = "," in lines[0]
    rows = csv.reader(lines) if has_comma else (line.split() for line in lines if line.strip())
    header: list[str] | None = None
    for row in rows:
        if not row:
            continue
        first = row[0].strip()
        if header is None and not first.lstrip("-").isdigit():
            header = [col.strip().lower() for col in row]
            continue
        if header is not None:
            mapped = dict(zip(header, row))
            frame_raw = mapped.get("frame") or mapped.get("frame_id")
            left = mapped.get("bb_left") or mapped.get("x1") or mapped.get("x")
            top = mapped.get("bb_top") or mapped.get("y1") or mapped.get("y")
            width = mapped.get("bb_width") or mapped.get("w") or mapped.get("width")
            height = mapped.get("bb_height") or mapped.get("h") or mapped.get("height")
            cls_raw = mapped.get("class") or mapped.get("cls") or mapped.get("category") or mapped.get("role")
            if None in (frame_raw, left, top, width, height):
                continue
            x, y, w, h = float(left), float(top), float(width), float(height)
            cls = _normalize_cls(cls_raw, default=default_cls)
        else:
            if len(row) < 6:
                continue
            frame_raw = first
            x, y, w, h = map(float, row[2:6])
            cls_raw = row[7] if len(row) > 7 and not row[7].strip().lstrip(".-").isdigit() else None
            cls = _normalize_cls(cls_raw, default=default_cls)
        frame_idx = int(float(frame_raw))
        if cls is not None and w > 0 and h > 0:
            raw_frames[frame_idx].append({"cls": cls, "xyxy": (x, y, x + w, y + h)})
    if not raw_frames:
        return {}
    if frame_offset is None:
        frame_offset = 0 if min(raw_frames) == 0 else -1
    return {
        idx + frame_offset: items
        for idx, items in raw_frames.items()
        if idx + frame_offset >= 0
    }


def build_manifest(
    source_key: str,
    raw_frames: dict[int, list[dict[str, Any]]],
    src_size: tuple[int, int] = (3840, 2160),
    dst_size: tuple[int, int] = (1280, 720),
    source_fps: float = 25.0,
    sample_fps: float = 5.0,
    match_type: str = "fixed_wide",
    pitch_size: tuple[float, float] = (105.0, 68.0),
    polygon: list[list[float]] | None = None,
    max_frames: int | None = None,
) -> dict[str, Any]:
    """Construit un manifeste JSON prêt pour `benchmark.py run`."""
    step = max(1, round(source_fps / sample_fps))
    sampled: dict[int, list[dict[str, Any]]] = {}
    for frame_idx in sorted(raw_frames):
        if frame_idx % step:
            continue
        scaled_items = []
        for label in raw_frames[frame_idx]:
            box = scale_xyxy(label["xyxy"], src_size, dst_size)
            if box is not None:
                scaled_items.append({"cls": label["cls"], "xyxy": box})
        if scaled_items:
            sampled[frame_idx] = scaled_items

    if max_frames is not None and len(sampled) > max_frames > 0:
        keys = sorted(sampled)
        stride = len(keys) / max_frames
        selected = {keys[int(i * stride)] for i in range(max_frames)}
        # Conserve au moins une image avec ballon si l'annotation en contient.
        if not any(item["cls"] == "ball" for k in selected for item in sampled[k]):
            ball_key = next((k for k in keys if any(item["cls"] == "ball" for item in sampled[k])), None)
            if ball_key is not None:
                selected.add(ball_key)
        sampled = {k: sampled[k] for k in sorted(selected)}

    if not sampled:
        raise ValueError("Aucune image annotée échantillonnée trouvée")

    options: dict[str, Any] = {
        "camera": "fixed" if match_type == "fixed_wide" else "moving",
        "roi": True,
        "tiles": False,
        "sample_fps": sample_fps,
        "pitch": {"length_m": float(pitch_size[0]), "width_m": float(pitch_size[1])},
    }
    if polygon is not None:
        options["polygon"] = polygon

    return {
        "source_key": source_key,
        "match_type": match_type,
        "options": options,
        "annotations": {str(k): v for k, v in sampled.items()},
    }


def main() -> None:
    """Point d'entrée CLI de conversion SoccerTrack v2 -> manifeste benchmark.py."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Fichier GSR (.json) ou MOT (.csv/.txt) SoccerTrack v2")
    parser.add_argument("output", type=Path, help="Chemin du manifeste JSON de sortie")
    parser.add_argument("--source-key", required=True, help="Clé R2 de la vidéo 720p (ex: benchmarks/st_01.mp4)")
    parser.add_argument("--ball-input", type=Path, help="Fichier MOT/CSV optionnel pour les boîtes ballon")
    parser.add_argument("--match-type", default="fixed_wide", choices=("fixed_wide", "handheld", "broadcast"))
    parser.add_argument("--source-size", default="3840x2160", help="Résolution d'annotation source (LxH)")
    parser.add_argument("--target-size", default="1280x720", help="Résolution vidéo envoyée au benchmark (LxH)")
    parser.add_argument("--source-fps", type=float, default=25.0)
    parser.add_argument("--sample-fps", type=float, default=5.0)
    parser.add_argument("--frame-offset", type=int, default=None, help="Décalage d'indice d'image (défaut auto)")
    parser.add_argument("--pitch", default="105x68", help="Dimensions terrain LxW en mètres")
    parser.add_argument("--polygon", help="Polygone ROI normalisé JSON (optionnel)")
    parser.add_argument("--max-frames", type=int, help="Plafond d'images annotées à conserver")
    args = parser.parse_args()

    src_size = _parse_pair(args.source_size, int)
    dst_size = _parse_pair(args.target_size, int)
    pitch_size = _parse_pair(args.pitch, float)
    polygon = json.loads(args.polygon) if args.polygon else None

    if args.input.suffix.lower() == ".json":
        frames, detected = load_gsr_annotations(args.input, frame_offset=args.frame_offset)
        if detected is not None and args.source_size == "3840x2160":
            src_size = detected
    else:
        frames = load_mot_annotations(args.input, default_cls="player", frame_offset=args.frame_offset)

    if args.ball_input:
        ball_frames = load_mot_annotations(args.ball_input, default_cls="ball", frame_offset=args.frame_offset)
        for frame_idx, items in ball_frames.items():
            frames.setdefault(frame_idx, []).extend(items)

    manifest = build_manifest(
        source_key=args.source_key,
        raw_frames=frames,
        src_size=src_size,
        dst_size=dst_size,
        source_fps=args.source_fps,
        sample_fps=args.sample_fps,
        match_type=args.match_type,
        pitch_size=pitch_size,
        polygon=polygon,
        max_frames=args.max_frames,
    )
    write(args.output, manifest)


if __name__ == "__main__":
    main()
