"""Rendu diffusion TV 16:9 (Follow-Cam IA) depuis une vidéo large ou panoramique."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import numpy as np


def smooth_camera_centers(timeline: list[dict[str, Any]], total_frames: int,
                          src_w: int, src_h: int, fps: float) -> np.ndarray:
    """Calcule la trajectoire lissée (cx, cy) d'une caméra TV virtuelle centrée sur le ballon."""
    centers = np.full((max(1, total_frames), 2), [src_w / 2.0, src_h / 2.0], dtype=np.float64)
    if not timeline:
        return centers
    ts = []
    xs = []
    ys = []
    for row in timeline:
        f = int(row.get("f", 0))
        b = row.get("ball")
        if b and len(b) >= 4:
            ts.append(f)
            xs.append((b[0] + b[2]) / 2.0)
            ys.append((b[1] + b[3]) / 2.0)
            continue
        boxes = [bx for bx in (row.get("boxes") or []) if len(bx) >= 6 and bx[5] != "hors"]
        if boxes:
            ts.append(f)
            xs.append(float(np.median([(bx[1] + bx[3]) / 2.0 for bx in boxes])))
            ys.append(float(np.median([(bx[2] + bx[4]) / 2.0 for bx in boxes])))
    if not ts:
        return centers
    all_f = np.arange(len(centers), dtype=np.float64)
    raw_x = np.interp(all_f, ts, xs)
    raw_y = np.interp(all_f, ts, ys)
    # Lissage passe-bas (~1,2 s) pour éviter les à-coups de diffusion TV.
    win = max(3, round(1.2 * max(1.0, fps)) | 1)
    pad = win // 2
    kernel = np.hanning(win + 2)[1:-1]
    kernel /= kernel.sum()
    sx = np.convolve(np.pad(raw_x, (pad, pad), mode="edge"), kernel, mode="valid")
    sy = np.convolve(np.pad(raw_y, (pad, pad), mode="edge"), kernel, mode="valid")
    return np.column_stack([sx[: len(centers)], sy[: len(centers)]])


def render_follow_cam_mp4(proxy: Path, studio_json: Path, output_mp4: Path,
                          out_w: int = 1280, out_h: int = 720) -> Path:
    """Produit un flux MP4 16:9 Follow-Cam IA depuis une captation 1, 2 ou 3 caméras."""
    import cv2

    data = json.loads(studio_json.read_text(encoding="utf-8"))
    cap = cv2.VideoCapture(str(proxy))
    if not cap.isOpened():
        raise RuntimeError("Vidéo proxy illisible pour la diffusion TV.")
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or data.get("meta", {}).get("width") or 1280)
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or data.get("meta", {}).get("height") or 720)
    fps = float(cap.get(cv2.CAP_PROP_FPS) or data.get("meta", {}).get("fps") or 25.0)
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    centers = smooth_camera_centers(data.get("timeline") or [], max(total, 1), src_w, src_h, fps)

    # Fenêtre 16:9 adaptée : sur panorama très large, recadre à 88 % de la hauteur pour suivre le jeu.
    crop_h = min(src_h, max(240, int(src_h * (0.90 if src_w >= 2 * src_h else 0.72))))
    crop_w = min(src_w, round(crop_h * (out_w / out_h)))
    crop_h = round(crop_w * (out_h / out_w))

    tmp = output_mp4.with_suffix(".tmp.mp4")
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{out_w}x{out_h}", "-r", f"{fps:.3f}", "-i", "-",
        "-i", str(proxy), "-map", "0:v:0", "-map", "1:a:0?",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest", str(tmp),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    try:
        idx = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            cx, cy = centers[min(idx, len(centers) - 1)]
            x0 = int(max(0, min(src_w - crop_w, round(cx - crop_w / 2.0))))
            y0 = int(max(0, min(src_h - crop_h, round(cy - crop_h / 2.0))))
            cropped = frame[y0:y0 + crop_h, x0:x0 + crop_w]
            resized = cv2.resize(cropped, (out_w, out_h), interpolation=cv2.INTER_LINEAR)
            if proc.stdin is not None:
                proc.stdin.write(resized.tobytes())
            idx += 1
        if proc.stdin is not None:
            proc.stdin.close()
        ret = proc.wait()
        if ret != 0 or not tmp.is_file():
            raise RuntimeError("Encodage Follow-Cam TV échoué.")
        tmp.replace(output_mp4)
        return output_mp4
    finally:
        cap.release()
        if proc.poll() is None:
            proc.kill()
