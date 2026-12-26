"""Moteur C12 partagé entre le GPU local et le worker RunPod."""
from __future__ import annotations

import json
import os
import time
from collections import defaultdict
from dataclasses import asdict
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from eav.calibration import VenueMap, panoramic_known
from eav.detect import (
    Detection,
    Detector,
    overlapping_quadrants,
    panoramic_strips,
    scale_detection,
    sliding_windows,
    suppress_overlaps,
)
from eav.detect_worker import PitchSpec, landmarks_to_frames, run_detect
from eav.geometry import project_to_pitch
from eav.ingest import probe
from eav.motion import MotionWatch
from eav.stitch import read_assembly
from eav.track import bytetrack_available, tracks_to_table


@lru_cache(maxsize=1)
def _model(weights):
    from rfdetr import RFDETRBase

    return RFDETRBase(pretrain_weights=weights) if weights else RFDETRBase()


@lru_cache(maxsize=2)
def _predictor(weights, precision):
    """Prédicteur RF-DETR optimisé (instantané figé, lot de taille libre).

    Sans lui, RF-DETR prévient « Model is not optimized for inference » et chaque
    image coûte nettement plus cher : c'était le goulot du match de 90 min (#634).
    compile=False garde une taille de lot libre (nos lots varient : champs, tuiles,
    ballon). En cas d'échec, repli sur le modèle d'origine (dégradation gracieuse).
    """
    import torch

    model = _model(weights)
    if os.getenv("SUNU_RFDETR_OPTIMIZE", "1") != "1":
        return model, False
    try:
        dtype = torch.float16 if precision == "fp16" else torch.float32
        return model.inference(compile=False, dtype=dtype), True
    except Exception as error:  # noqa: BLE001 — version de rfdetr ou GPU incompatible
        print(f"Prédicteur optimisé indisponible ({type(error).__name__}) : modèle standard.", flush=True)
        return model, False


class BatchedDetector(Detector):
    """Traite les champs et les tuiles RF-DETR par vrais lots CUDA."""

    def __init__(self, options: dict, source: Path, fps: float):
        super().__init__(weights=os.getenv("SUNU_RFDETR_WEIGHTS"), conf=0.3)
        self.precision = options.get("precision", "fp16")
        self._model = None
        self.optimized = False
        self.batch_size = max(1, min(16, int(options.get("batch_size", 4))))
        self.tile_every = max(1, int(options.get("tile_every", 3)))
        self.enable_tiles = options.get("tiles", False)
        self.tiles_require_roi = options.get("tiles_require_roi", False)
        self.use_roi = options.get("roi", True)
        self.assembled = bool(options.get("pano_model"))  # vue réunissant 2 ou 3 téléphones
        self.corners = normalized_corners(options)
        self.polygon = normalized_polygon(options.get("polygon", options.get("corners")))
        self.crop_hull = cv2.convexHull(self.polygon).reshape(-1, 2) if self.polygon is not None else None
        self.anchor = None
        self.watch = None          # lot 7C : recalage par homographie si le cadre a bougé
        self.recovered_frames = 0
        self.window = cv2.createHanningWindow((160, 90), cv2.CV_32F)
        if self.crop_hull is not None and options.get("camera") == "fixed":
            cap = cv2.VideoCapture(str(source))
            try:
                cap.set(cv2.CAP_PROP_POS_FRAMES, round(fps * options.get("reference_ms", 0) / 1000))
                ok, image = cap.read()
                if ok:
                    self.anchor = thumbnail(image)
                    self.watch = MotionWatch(size=(image.shape[1], image.shape[0]), fps=fps)
                    self.watch.measure(image)  # image de référence
            finally:
                cap.release()
        self.frames_seen = 0
        self.anchored_frames = {}
        self.tiles_sent = 0
        self.roi_frames = 0
        self.roi_fraction = 0.0
        self.cuda_window_ms = 0.0
        self.inference_wall_s = 0.0
        self.sample = set(options.get("annotated_frames", []))
        self.predictions = {}
        self._last_ball_center: tuple[float, float] | None = None
        self._last_ball_vel: tuple[float, float] = (0.0, 0.0)
        self._last_ball_frame: int | None = None
        self._missed_ball_streak = 0

    def load(self):
        """Réutilise les poids sur les invocations successives du même processus."""
        if getattr(self, "_model", None) is None:
            self._model, self.optimized = _predictor(self.weights, self.precision)

    def checkpoint_state(self) -> dict:
        """État à garder entre deux tâches RunPod d'un même match (reprise)."""
        anchored = {}
        for index, value in self.anchored_frames.items():
            arr = np.asarray(value, dtype=float)
            anchored[str(index)] = [round(float(v), 6) for v in arr.ravel()]
        return {"anchored": anchored, "frames_seen": self.frames_seen,
                "recovered_frames": self.recovered_frames, "tiles_sent": self.tiles_sent}

    def restore_state(self, state: dict) -> None:
        """Recharge le recalage image par image calculé avant la pause."""
        for key, values in (state.get("anchored") or {}).items():
            arr = np.asarray(values, dtype=np.float64)
            self.anchored_frames[int(key)] = arr.reshape(3, 3) if arr.size == 9 else (float(arr[0]), float(arr[1]))
        self.frames_seen = int(state.get("frames_seen", self.frames_seen))
        self.recovered_frames = int(state.get("recovered_frames", self.recovered_frames))
        self.tiles_sent = int(state.get("tiles_sent", self.tiles_sent))

    def _region(self, frame, index):
        height, width = frame.shape[:2]
        whole = (0, 0, width, height)
        if self.anchor is None:
            return whole, None
        current = thumbnail(frame)
        (dx, dy), response = cv2.phaseCorrelate(self.anchor.copy(), current, self.window)
        if response < 0.35 or abs(dx) > 2.5 or abs(dy) > 2.5:
            # Le téléphone a bougé au-delà d'une petite translation (rotation, choc) :
            # on cherche l'homographie qui ramène l'image dans le cadre de référence.
            H = self._recover(frame)
            if H is None:
                return whole, None
            self.anchored_frames[index] = H
            if not self.use_roi:
                return whole, None
            hull = (self.crop_hull * [width, height]).astype(np.float32).reshape(-1, 1, 2)
            polygon = cv2.perspectiveTransform(hull, np.linalg.inv(H)).reshape(-1, 2)
        else:
            shift = (dx * width / 160, dy * height / 90)
            self.anchored_frames[index] = shift
            if not self.use_roi:
                return whole, None
            polygon = self.crop_hull * [width, height] + shift
        margin = round(max(width, height) * 0.055)
        left, top = np.floor(polygon.min(axis=0)).astype(int) - margin
        right, bottom = np.ceil(polygon.max(axis=0)).astype(int) + margin
        region = (max(0, left), max(0, top), min(width, right), min(height, bottom))
        if region[2] - region[0] < 64 or region[3] - region[1] < 64:
            return whole, None
        self.roi_frames += 1
        self.roi_fraction += (region[2] - region[0]) * (region[3] - region[1]) / (width * height)
        return region, polygon

    def _recover(self, frame):
        """Homographie image courante → référence, ou None si le décor n'est plus reconnu."""
        if self.watch is None:
            return None
        H, shift, _ = self.watch.measure(frame)
        if H is None or shift > 0.25:  # au-delà d'un quart d'image : autre cadrage, pas un recalage
            return None
        self.recovered_frames += 1
        return H

    def _verify_predictor(self, items, torch, threshold):
        """Premier lot : le prédicteur optimisé doit trouver les mêmes objets que le modèle.

        Garde-fou sans GPU de test : si les classes ou le nombre de détections utiles
        divergent, on revient au modèle d'origine pour toute l'analyse.
        """
        self._verified = True
        if not self.optimized:
            return
        images = [np.ascontiguousarray(image[:, :, ::-1]) for _, image in items[: self.batch_size]]
        conf = self.conf if threshold is None else threshold

        def useful(predictions):
            counts = {"player": 0, "ball": 0}
            for prediction in predictions:
                for label in prediction.class_id:
                    name = self.class_map.get(int(label))
                    if name in counts:
                        counts[name] += 1
            return counts

        with torch.inference_mode():
            fast = useful(self._model.predict(images, threshold=conf, include_source_image=False))
            with torch.autocast("cuda", dtype=torch.float16, enabled=self.precision == "fp16"):
                base = useful(_model(self.weights).predict(images, threshold=conf, include_source_image=False))
        gap = abs(fast["player"] - base["player"])
        if gap > max(2, 0.3 * base["player"]):
            print(f"Prédicteur optimisé écarté : {fast} contre {base}.", flush=True)
            self._model, self.optimized = _model(self.weights), False

    def _predict(self, items, threshold=None):
        import torch

        if not getattr(self, "_verified", False) and items:
            self._verify_predictor(items, torch, threshold)

        for offset in range(0, len(items), self.batch_size):
            yield from self._predict_chunk(items[offset:offset + self.batch_size], torch, threshold=threshold)

    def _predict_chunk(self, items, torch, threshold=None):
        images = [np.ascontiguousarray(image[:, :, ::-1]) for _, image in items]
        conf_threshold = self.conf if threshold is None else threshold
        start, finish = (torch.cuda.Event(enable_timing=True) for _ in range(2))
        wall = time.monotonic()
        start.record()
        try:
            # Le prédicteur optimisé est déjà en fp16 : pas d'autocast par-dessus.
            with torch.inference_mode(), torch.autocast("cuda", dtype=torch.float16,
                                                      enabled=self.precision == "fp16" and not self.optimized):
                predictions = self._model.predict(images, threshold=conf_threshold, include_source_image=False)
        except torch.cuda.OutOfMemoryError:
            if len(items) == 1:
                raise
        else:
            finish.record()
            finish.synchronize()
            self.cuda_window_ms += start.elapsed_time(finish)
            self.inference_wall_s += time.monotonic() - wall
            for (slot, _), prediction in zip(items, predictions, strict=True):
                for box, score, label in zip(prediction.xyxy, prediction.confidence, prediction.class_id):
                    name = self.class_map.get(int(label))
                    if name is not None and np.isfinite(box).all() and np.isfinite(score):
                        yield slot, Detection(0, name, float(score), *map(float, box))
            return
        self.inference_wall_s += time.monotonic() - wall
        torch.cuda.empty_cache()
        middle = len(items) // 2
        yield from self._predict_chunk(items[:middle], torch, threshold=threshold)
        yield from self._predict_chunk(items[middle:], torch, threshold=threshold)

    def infer_batch(self, frames, indices=None, start_index=0):
        """Restaure les coordonnées d'origine, découpe panoramiques et retrouve le ballon."""
        self.load()
        if indices is None:
            indices = range(start_index, start_index + len(frames))
        first_pass, tiles, crops_meta, found = [], [], {}, defaultdict(list)
        for index, frame in zip(indices, frames, strict=True):
            (x0, y0, x1, y1), polygon = self._region(frame, index)
            crop = frame[y0:y1, x0:x1]
            ch, cw = crop.shape[:2]
            is_pano = self.assembled or cw >= 2.1 * max(1, ch)
            crops_meta[index] = (crop, x0, y0, polygon, is_pano)
            if is_pano:
                for left, top, right, bottom in panoramic_strips(cw, ch, dense=self.assembled):
                    first_pass.append(((index, x0 + left, y0 + top), crop[top:bottom, left:right]))
            else:
                first_pass.append(((index, x0, y0), crop))
            if (self.enable_tiles and self.frames_seen % self.tile_every == 0
                    and (polygon is not None or not self.tiles_require_roi)):
                tiles.append((index, crop, x0, y0, polygon))
            self.frames_seen += 1
        if first_pass:
            for (index, x, y), d in self._predict(first_pass):
                d.frame = index
                found[index].append(scale_detection(d, 1, 1, x, y))
        active, scheduled_tiles = [], set()
        for index, crop, x0, y0, polygon in tiles:
            first = found[index]
            sizes = [d.y2 - d.y1 for d in first if d.cls == "player"]
            if sizes and np.median(sizes) >= 40 and any(d.cls == "ball" for d in first):
                continue
            scheduled_tiles.add(index)
            for left, top, right, bottom in dict.fromkeys(sliding_windows(crop.shape[1], crop.shape[0])):
                if (left, top, right, bottom) == (0, 0, crop.shape[1], crop.shape[0]):
                    continue
                if polygon is not None:
                    margin = 0.055 * max(frames[0].shape[:2])
                    tile = np.float32([(x0 + left - margin, y0 + top - margin),
                                       (x0 + right + margin, y0 + top - margin),
                                       (x0 + right + margin, y0 + bottom + margin),
                                       (x0 + left - margin, y0 + bottom + margin)])
                    if cv2.intersectConvexConvex(polygon.astype(np.float32), tile)[0] <= 0:
                        continue
                active.append(((index, x0 + left, y0 + top), crop[top:bottom, left:right]))
        self.tiles_sent += len(active)
        if active:
            for (index, x, y), d in self._predict(active):
                d.frame = index
                found[index].append(scale_detection(d, 1, 1, x, y))
        # Passe ciblée pour retrouver un ballon de petite taille lorsque les tuiles ne l'ont pas vu.
        ball_recovery = []
        for index in indices:
            cur = found[index]
            if any(d.cls == "ball" for d in cur):
                continue
            crop, x0, y0, polygon, is_pano = crops_meta[index]
            if polygon is None and self.tiles_require_roi:
                continue
            ch, cw = crop.shape[:2]
            if self._last_ball_center is not None and self._missed_ball_streak < 10:
                df = max(1, index - self._last_ball_frame) if self._last_ball_frame is not None else 1
                vx, vy = self._last_ball_vel
                cx = self._last_ball_center[0] - x0 + max(-180.0, min(180.0, vx * df))
                cy = self._last_ball_center[1] - y0 + max(-120.0, min(120.0, vy * df))
                tw = max(320, round(cw / (2.6 if is_pano else 1.85)))
                th = max(240, round(ch / (1.35 if is_pano else 1.85)))
                left = max(0, min(cw - min(cw, tw), round(cx - tw / 2)))
                top = max(0, min(ch - min(ch, th), round(cy - th / 2)))
                ball_recovery.append(((index, x0 + left, y0 + top), crop[top:min(ch, top + th), left:min(cw, left + tw)]))
            elif index not in scheduled_tiles and self._missed_ball_streak % 2 == 0:
                for left, top, right, bottom in (panoramic_strips(cw, ch, dense=self.assembled) if is_pano else overlapping_quadrants(cw, ch)):
                    ball_recovery.append(((index, x0 + left, y0 + top), crop[top:bottom, left:right]))
        if ball_recovery:
            ball_conf = min(float(self.conf), 0.18)
            for (index, x, y), d in self._predict(ball_recovery, threshold=ball_conf):
                if d.cls == "ball":
                    bw, bh = d.x2 - d.x1, d.y2 - d.y1
                    max_ball = max(64.0, round(crops_meta[index][0].shape[0] * 0.08))
                    if bw <= 0 or bh <= 0 or max(bw, bh) > max_ball or max(bw / bh, bh / bw) > 2.4:
                        continue
                    d.frame = index
                    found[index].append(scale_detection(d, 1, 1, x, y))
        output = []
        for index in indices:
            detections = suppress_overlaps(found[index])
            balls = [d for d in detections if d.cls == "ball"]
            if balls:
                best_ball = max(balls, key=lambda b: b.conf)
                cx = (best_ball.x1 + best_ball.x2) / 2.0
                cy = (best_ball.y1 + best_ball.y2) / 2.0
                if self._last_ball_center is not None and self._last_ball_frame is not None and index > self._last_ball_frame:
                    dt = index - self._last_ball_frame
                    self._last_ball_vel = ((cx - self._last_ball_center[0]) / dt, (cy - self._last_ball_center[1]) / dt)
                self._last_ball_center = (cx, cy)
                self._last_ball_frame = index
                self._missed_ball_streak = 0
            else:
                self._missed_ball_streak += 1
            if index in self.sample:
                self.predictions[index] = [asdict(d) for d in detections]
            output.extend(detections)
        return output


def thumbnail(frame):
    """Réduit l'image au format utilisé pour contrôler le mouvement du cadre."""
    return cv2.resize(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (160, 90)).astype(np.float32)


def normalized_polygon(value):
    """Vérifie un contour normalisé utilisable pour limiter le traitement."""
    try:
        points = np.asarray(value, dtype=np.float32)
    except (TypeError, ValueError):
        return None
    if (points.ndim != 2 or points.shape[1] != 2 or not 4 <= len(points) <= 64
            or not np.isfinite(points).all() or (points < 0).any() or (points > 1).any()
            or cv2.contourArea(points) < 0.01):
        return None
    return points


def normalized_corners(options):
    """Ne fait une homographie rectangulaire qu’avec quatre coins fiables."""
    corners = normalized_polygon(options.get("corners", options.get("polygon")))
    if corners is None or len(corners) != 4 or not cv2.isContourConvex(corners):
        return None
    if cv2.contourArea(corners, oriented=True) < 0:
        corners = corners[::-1]
    return np.roll(corners, -int(np.argmin(corners.sum(axis=1))), axis=0)


def to_reference(points, anchor):
    """Ramène des points image dans le cadre de référence : translation ou homographie (lot 7C)."""
    points = np.asarray(points, dtype=np.float32).reshape(-1, 2)
    if isinstance(anchor, np.ndarray) and anchor.shape == (3, 3):
        return cv2.perspectiveTransform(points.reshape(-1, 1, 2), anchor).reshape(-1, 2)
    return points - np.asarray(anchor, dtype=np.float32)


def project_fixed(result, detector, options, info):
    """Projette en mètres les pistes d'images où le cadre fixe reste fiable."""
    pitch = options.get("pitch", {})
    length, width = float(pitch.get("length_m", 0)), float(pitch.get("width_m", 0))
    if (result.membership is not None or detector.corners is None or not detector.anchored_frames
            or not (0 < length <= 200 and 0 < width <= 200)):
        return
    corners = (detector.corners * [info.width, info.height]).astype(np.float32)
    ground = np.float32([(0, 0), (length, 0), (length, width), (0, width)])
    matrix = cv2.getPerspectiveTransform(corners, ground)
    curved = None
    if options.get("pano_model"):  # vue assemblée : les lignes droites y sont courbes
        model = options["pano_model"]
        curved = panoramic_known([{"image": c.tolist(), "ground": g.tolist()} for c, g in zip(corners, ground)],
                                 info.width, info.height, model["focal_ratio"] * info.width,
                                 model["cy_ratio"] * info.height)
    positions, confidences, sources = {}, {}, {}
    for track in result.tracks:
        points = np.asarray([((x1 + x2) / 2, y2) for x1, _, x2, y2 in track.boxes])
        valid = np.array([frame in detector.anchored_frames for frame in track.frames], dtype=bool)
        anchors = [detector.anchored_frames.get(frame, (0, 0)) for frame in track.frames]
        reference = np.vstack([to_reference(p, a) for p, a in zip(points, anchors)]) if len(points) else points
        projected = (curved.image_to_ground(reference) if curved is not None and len(reference)
                     else project_to_pitch(matrix, reference))
        projected[~valid] = np.nan
        positions[track.track_id] = projected
        confidences[track.track_id] = [0.6 if ok else 0.0 for ok in valid]
        sources[track.track_id] = ["assisted" if ok else "auto" for ok in valid]
    tracks_to_table(result.tracks, positions, sources=sources, confs=confidences).write_parquet(
        result.tracks_path
    )
    result.summary["ground_projection"] = {"source": "assisted", "confidence": 0.6,
                                            "frames": len(detector.anchored_frames)}


def analyze(source: Path, output: Path, options: dict, *, deadline: float | None = None,
            on_checkpoint=None) -> dict:
    """Exécute la détection, ByteTrack et le recalage C12 sur un fichier local."""
    import torch

    if not torch.cuda.is_available() or not bytetrack_available():
        raise RuntimeError("CUDA et ByteTrack doivent être installés")
    if options.get("precision", "fp16") not in ("fp16", "fp32"):
        raise ValueError("Précision non prise en charge")
    torch.set_float32_matmul_precision("highest")
    torch.backends.cudnn.allow_tf32 = False
    info = probe(source)
    fps = float(info.fps or 25)
    assembly = read_assembly(source)
    if assembly and assembly.get("pano_model"):
        options = {**options, "pano_model": assembly["pano_model"], "camera": "fixed"}
    detector = BatchedDetector(options, source, fps)
    track_started = time.monotonic()
    polygon = detector.polygon.tolist() if detector.polygon is not None else None
    pitch = PitchSpec(strategy="polygon", polygon=polygon, reference_ms=options.get("reference_ms", 0),
                      fixed_camera=options.get("camera") == "fixed") if polygon else None
    venue_map = VenueMap.from_json(options["venue_map"]) if options.get("venue_map") else None
    raw_landmarks = options.get("landmarks") or None
    landmarks = (landmarks_to_frames(raw_landmarks, fps=fps, reference_ms=int(options.get("reference_ms") or 0))
                 if raw_landmarks else None)
    result = run_detect(source, output, detector=detector, pitch=pitch,
                        step_fps=max(1, min(15, float(options.get("sample_fps", 5)))),
                        venue_map=venue_map, landmarks=landmarks,
                        match_format=options.get("match_format"),
                        deadline=deadline, on_checkpoint=on_checkpoint,
                        require_checkpoint=options.get("resume_required") is True,
                        checkpoint_every_s=float(options.get("checkpoint_every_s", 600)),
                        pano_model=options.get("pano_model"))
    if assembly:
        result.summary["stitch"] = assembly
    project_fixed(result, detector, options, info)
    if options.get("web_results"):
        from zipfile import ZIP_DEFLATED, ZipFile

        from eav.studio.analysis import build_studio
        from eav.web_results import web_payloads

        data = build_studio(result, proxy=source, venue_map=venue_map, fps=fps,
                            step_fps=max(1, min(15, float(options.get("sample_fps", 5)))),
                            width=int(info.width), height=int(info.height),
                            frame_times_ms=getattr(result, "frame_times_ms", None) or None)
        with ZipFile(output / "web-results.zip", "w", compression=ZIP_DEFLATED) as archive:
            for name, body in web_payloads(data).items():
                archive.writestr(name, body)
    if detector.sample:
        (output / "predictions.json").write_text(json.dumps(detector.predictions), encoding="utf-8")
    result.summary["inference"] = {
        "precision": detector.precision, "cuda_window_s": detector.cuda_window_ms / 1000,
        "inference_wall_s": detector.inference_wall_s, "analysis_wall_s": time.monotonic() - track_started,
        "gpu": torch.cuda.get_device_name(), "vram_allocated_peak_bytes": torch.cuda.max_memory_allocated(),
        "vram_reserved_peak_bytes": torch.cuda.max_memory_reserved(),
        "sampled_frames": detector.frames_seen, "roi_frames": detector.roi_frames,
        "mean_roi_area": detector.roi_fraction / detector.roi_frames if detector.roi_frames else None,
        "active_tiles": detector.tiles_sent, "duration_s": info.duration_s,
        "recovered_frames": detector.recovered_frames, "optimized_predictor": detector.optimized,
    }
    result.summary_path.write_text(json.dumps(result.summary, allow_nan=False), encoding="utf-8")
    return result.summary
