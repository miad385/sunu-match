"""Propose le terrain peint sur un aperçu local en vérifiant ses marquages."""
from __future__ import annotations

from itertools import combinations
from pathlib import Path

import cv2
import numpy as np

from ..calibration import VenueMap, full_pitch_polygon, marking_segments

CORNER_NAMES = ("corner_nw", "corner_ne", "corner_se", "corner_sw")


def _image_lines(image):
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    grass = cv2.inRange(hsv, (28, 48, 38), (100, 255, 255))
    near_grass = cv2.dilate(grass, np.ones((13, 13), np.uint8))
    paint = cv2.bitwise_and(cv2.inRange(hsv, (0, 0, 165), (180, 87, 255)), near_grass)
    height, width = paint.shape
    found = cv2.HoughLinesP(paint, 1, np.pi / 180, 35, minLineLength=round(width * .12),
                           maxLineGap=round(width * .045))
    if found is None:
        return [], paint
    segments = sorted(found.reshape(-1, 4).astype(float), key=lambda s: np.linalg.norm(s[2:] - s[:2]), reverse=True)
    lines = []
    for segment in segments:
        equation = np.cross([*segment[:2], 1], [*segment[2:], 1])
        equation /= np.linalg.norm(equation[:2])
        if equation[0] < 0 or (equation[0] == 0 and equation[1] < 0):
            equation = -equation
        centre = np.array([width / 2, height / 2, 1])
        if any(abs(np.dot(equation[:2], other[:2])) > .996 and abs((equation - other) @ centre) < 10
               for other, _ in lines):
            continue
        lines.append((equation, segment))
        if len(lines) == 12:
            break
    return lines, paint


def _quad(sides, ends, width, height):
    points = []
    for side, end in ((sides[0], ends[0]), (sides[1], ends[0]), (sides[1], ends[1]), (sides[0], ends[1])):
        p = np.cross(side, end)
        if abs(p[2]) < .08:
            return None
        points.append(p[:2] / p[2])
    quad = np.asarray(points, np.float32)
    if ((quad < (-0.6 * width, -0.35 * height)).any()
            or (quad >= (1.6 * width, 1.35 * height)).any()
            or not cv2.isContourConvex(quad)):
        return None
    screen = np.float32([[0, 0], [width, 0], [width, height], [0, height]])
    visible_area, _ = cv2.intersectConvexConvex(quad, screen)
    if visible_area < .16 * width * height:
        return None
    return quad


def inspect_markings(frame, venue):
    """Retourne les lignes visibles et quatre coins seulement si le gabarit concorde."""
    scale = min(1.0, 900 / frame.shape[1])
    image = cv2.resize(frame, None, fx=scale, fy=scale) if scale < 1 else frame
    height, width = image.shape[:2]
    lines, paint = _image_lines(image)
    hints = [np.round(segment / scale, 1).tolist() for _, segment in lines]
    template = marking_segments(venue)
    if len(lines) < 4 or len(template) < 8:
        return {"segments": hints, "corners": [], "confidence": 0.0}

    outline = np.float32(full_pitch_polygon(venue.width_m, venue.length_m))
    interior = np.asarray(template[4:], dtype=np.float32).reshape(-1, 2, 2)
    fractions = np.linspace(0, 1, 12, dtype=np.float32)[None, :, None]
    samples = (interior[:, :1] + (interior[:, 1:] - interior[:, :1]) * fractions).reshape(-1, 2)
    dist = cv2.distanceTransform(255 - paint, cv2.DIST_L2, 3)

    def support(points, tolerance):
        x, y = np.rint(points).astype(int).T
        valid = (x >= 0) & (x < width) & (y >= 0) & (y < height)
        if not valid.any():
            return 0.0, 0
        return float(((dist[y[valid], x[valid]] <= tolerance).sum()) / int(valid.sum())), int(valid.sum())

    best, quality = None, 0.0
    for group in combinations(lines, 4):
        a, b, c, d = [line for line, _ in group]
        for sides, ends in (((a, b), (c, d)), ((a, c), (b, d)), ((a, d), (b, c))):
            quad = _quad(sides, ends, width, height)
            if quad is None:
                continue
            edge_scores = [support(np.linspace(quad[i], quad[(i + 1) % 4], 70), 3.5) for i in range(4)]
            visible_edges = [s for s, cnt in edge_scores if cnt >= 15]
            if len(visible_edges) < 3 or min(visible_edges) < .43:
                continue
            # Les deux orientations possibles sont départagées par la ligne médiane et les surfaces.
            for corners in (quad, np.roll(quad, 1, axis=0)):
                if cv2.contourArea(corners, oriented=True) < 0:
                    corners = corners[[1, 0, 3, 2]]
                if corners[2].sum() < corners[0].sum():
                    corners = np.roll(corners, 2, axis=0)
                transform = cv2.getPerspectiveTransform(outline, corners)
                points = cv2.perspectiveTransform(samples[None], transform)[0]
                inner, inner_cnt = support(points, 3.5)
                halfway, half_cnt = support(points[:12], 3.5)
                if inner_cnt < 24 or half_cnt < 6:
                    continue
                score = .7 * inner + .3 * float(np.mean(visible_edges))
                if inner >= .38 and halfway >= .55 and score > quality:
                    quality, best = score, corners.copy()
    return {"segments": hints, "corners": [] if best is None else np.round(best / scale, 1).tolist(),
            "confidence": round(min(.9, quality), 2)}


def suggest_on_proxy(proxy: Path, venue: VenueMap, duration_ms: float, fps: float,
                     current_ms: float) -> dict:
    """Échantillonne plusieurs instants. Un plan recadré conserve ses lignes visibles."""
    instants = {max(0, round(min(current_ms, duration_ms - 200)))}
    instants.update(round(duration_ms * f) for f in (.08, .26, .48, .68, .9))
    frames = []
    capture = cv2.VideoCapture(str(proxy))
    try:
        for t_ms in sorted(instants):
            capture.set(cv2.CAP_PROP_POS_MSEC, t_ms)
            ok, frame = capture.read()
            if ok:
                frames.append({"t_ms": t_ms, **inspect_markings(frame, venue)})
    finally:
        capture.release()
    world = full_pitch_polygon(venue.width_m, venue.length_m)
    landmarks = [{"frame": round(row["t_ms"] * fps / 1000), "t_ms": row["t_ms"],
                  "name": name, "image": xy, "ground": point, "source": "auto"}
                 for row in frames for name, xy, point in zip(CORNER_NAMES, row["corners"], world)]
    return {"frames": frames, "landmarks": landmarks, "source": "auto"}
