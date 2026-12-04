"""Étape 1 — Ingestion.

Recollage des segments, métadonnées, proxy d'analyse, HLS de lecture, vignettes
et courbe d'énergie audio. Tout passe par ffmpeg : rien ici n'a besoin de GPU.

La courbe d'énergie audio n'est pas un gadget : sur une vidéo de téléphone
tremblante ou en contre-jour, un but est d'abord un pic sonore. C'est la
mesure la moins chère et la plus robuste du pipeline.
"""
from __future__ import annotations

import json
import math
import subprocess
import tempfile
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from threading import Timer

import numpy as np


class FfmpegError(RuntimeError):
    pass


def _run(cmd: list[str], timeout: int = 3600) -> str:
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
    if proc.returncode != 0:
        raise FfmpegError(f"{' '.join(cmd[:3])}… : {proc.stderr[-800:]}")
    return proc.stdout


@dataclass
class MediaInfo:
    path: Path
    duration_s: float
    width: int
    height: int
    fps: float
    has_audio: bool
    rotation: int = 0
    codec: str = ""

    @property
    def is_portrait(self) -> bool:
        """Un téléphone filmé à la verticale, ça arrive. On le signale, on ne le refuse pas."""
        w, h = (self.height, self.width) if self.rotation in (90, 270) else (self.width, self.height)
        return h > w


def probe(path: str | Path) -> MediaInfo:
    """Lit les métadonnées réelles du fichier, sans faire confiance à son extension."""
    out = _run(
        ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        timeout=120,
    )
    data = json.loads(out)
    video = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    if video is None:
        raise FfmpegError("aucun flux vidéo dans le fichier")
    audio = any(s.get("codec_type") == "audio" for s in data.get("streams", []))

    num, _, den = str(video.get("avg_frame_rate", "0/1")).partition("/")
    fps = float(num) / float(den) if den and float(den) else 0.0
    rotation = 0
    for sd in video.get("side_data_list", []) or []:
        if "rotation" in sd:
            rotation = int(abs(float(sd["rotation"]))) % 360

    return MediaInfo(
        path=Path(path),
        duration_s=float(data.get("format", {}).get("duration", 0.0) or 0.0),
        width=int(video.get("width", 0)),
        height=int(video.get("height", 0)),
        fps=round(fps, 3),
        has_audio=audio,
        rotation=rotation,
        codec=str(video.get("codec_name", "")),
    )


def concat_segments(segments: list[str | Path], out_path: str | Path) -> Path:
    """Recolle les segments de la captation mobile.

    On tente d'abord une concaténation sans réencodage (instantanée). Si les
    segments n'ont pas exactement le même profil — ce qui arrive quand le
    téléphone change de résolution en cours de match — on réencode.
    """
    out_path = Path(out_path)
    segments = [Path(s) for s in segments]
    if not segments:
        raise FfmpegError("aucun segment à recoller")
    if len(segments) == 1:
        return segments[0]

    listing = out_path.with_suffix(".txt")
    listing.write_text("".join(f"file '{s.resolve()}'\n" for s in segments), encoding="utf-8")
    try:
        _run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
              "-c", "copy", "-movflags", "+faststart", str(out_path)])
    except FfmpegError:
        # Repli : réencodage. Plus lent, mais on ne perd pas le match.
        _run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
              "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
              "-c:a", "aac", "-movflags", "+faststart", str(out_path)])
    finally:
        listing.unlink(missing_ok=True)
    return out_path


def _encode_with_progress(cmd: list[str], duration_s: float, on_progress: Callable[[float], None]) -> None:
    """Relaye le temps de sortie de FFmpeg et arrête le processus sur interruption."""
    with tempfile.TemporaryFile() as errors, subprocess.Popen(
        [*cmd[:1], "-nostdin", "-progress", "pipe:1", *cmd[1:]],
        stdout=subprocess.PIPE, stderr=errors, text=True,
    ) as process:
        assert process.stdout is not None
        watchdog = Timer(3600, process.kill)
        watchdog.start()
        try:
            for line in process.stdout:
                key, _, value = line.strip().partition("=")
                if key == "out_time_us" and value.isdigit():
                    on_progress(min(0.99, int(value) / 1_000_000 / duration_s))
            if process.wait() != 0:
                errors.seek(0)
                raise FfmpegError("Échec de l’encodage : " + errors.read()[-800:].decode(errors="replace"))
        except BaseException:
            if process.poll() is None:
                process.kill()
            raise
        finally:
            watchdog.cancel()


def make_proxy(src: str | Path, out_path: str | Path, height: int = 720, fps: float = 25.0,
               *, duration_s: float = 0, on_progress: Callable[[float], None] | None = None) -> Path:
    """Proxy d'analyse : c'est sur lui que tourne toute la vision, jamais sur le master."""
    out_path = Path(out_path)
    partial = out_path.with_stem(out_path.stem + ".partial")
    try:
        command = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src),
            "-vf", f"scale=-2:{height}:flags=bicubic,fps={fps}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
            "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", str(partial),
        ]
        if on_progress and duration_s > 0:
            _encode_with_progress(command, duration_s, on_progress)
        else:
            _run(command)
        partial.replace(out_path)
    finally:
        partial.unlink(missing_ok=True)
    return out_path


def make_hls(src: str | Path, out_dir: str | Path, variants: tuple[int, ...] = (480, 720)) -> Path:
    """HLS multi-débit : indispensable sur un réseau mobile irrégulier."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for h in variants:
        (out_dir / f"{h}p").mkdir(exist_ok=True)
        _run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src),
            "-vf", f"scale=-2:{h}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "24",
            "-c:a", "aac", "-b:a", "96k",
            "-hls_time", "4", "-hls_playlist_type", "vod",
            "-hls_segment_filename", str(out_dir / f"{h}p" / "seg_%04d.ts"),
            str(out_dir / f"{h}p" / "index.m3u8"),
        ])
    master = out_dir / "master.m3u8"
    lines = ["#EXTM3U", "#EXT-X-VERSION:3"]
    bandwidth = {480: 1_200_000, 720: 2_500_000, 1080: 5_000_000}
    for h in variants:
        lines.append(f"#EXT-X-STREAM-INF:BANDWIDTH={bandwidth.get(h, 2_000_000)},RESOLUTION=x{h}")
        lines.append(f"{h}p/index.m3u8")
    master.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return master


def make_thumbs(src: str | Path, out_dir: str | Path, count: int = 6) -> list[Path]:
    """Quelques vignettes réparties : pour l'aperçu, et pour la calibration manuelle."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    info = probe(src)
    if info.duration_s <= 0:
        return []
    paths: list[Path] = []
    for i in range(count):
        t = info.duration_s * (i + 0.5) / count
        p = out_dir / f"thumb_{i:02d}.jpg"
        _run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.3f}", "-i", str(src),
              "-frames:v", "1", "-vf", "scale=-2:360", "-q:v", "4", str(p)], timeout=120)
        paths.append(p)
    return paths


@dataclass
class AudioEnergy:
    """Énergie sonore par seconde, et pics détectés."""

    rms: np.ndarray = field(default_factory=lambda: np.zeros(0))
    sample_hz: float = 1.0
    peaks_s: list[float] = field(default_factory=list)


def audio_energy(src: str | Path, window_s: float = 1.0) -> AudioEnergy:
    """Courbe d'énergie sonore et pics d'ambiance.

    Un but, c'est un pic d'énergie suivi d'une accalmie. On ne décide rien ici :
    on produit un indice que l'étape « événements » fusionne avec la vision.
    """
    info = probe(src)
    if not info.has_audio:
        return AudioEnergy()

    sr = 8000
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-v", "quiet", "-i", str(src),
         "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
        capture_output=True, timeout=1800, check=False,
    )
    if proc.returncode != 0 or not proc.stdout:
        return AudioEnergy()

    samples = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
    win = max(1, int(sr * window_s))
    usable = (len(samples) // win) * win
    if usable == 0:
        return AudioEnergy()
    frames = samples[:usable].reshape(-1, win)
    rms = np.sqrt(np.mean(frames**2, axis=1))

    # Pic = dépassement net de la médiane locale, puis retour au calme.
    if len(rms) >= 5:
        median = float(np.median(rms))
        mad = float(np.median(np.abs(rms - median))) or 1e-6
        z = (rms - median) / (1.4826 * mad)
        peaks = [float(i * window_s) for i in range(len(rms)) if z[i] > 3.5]
    else:
        peaks = []

    return AudioEnergy(rms=rms, sample_hz=1.0 / window_s, peaks_s=_dedupe(peaks, min_gap_s=8.0))


def _dedupe(times: list[float], min_gap_s: float) -> list[float]:
    """Un but ne produit qu'un seul pic utile : on fusionne les secondes voisines."""
    out: list[float] = []
    for t in sorted(times):
        if not out or t - out[-1] >= min_gap_s:
            out.append(t)
    return out


def estimate_shake(src: str | Path, sample_frames: int = 60) -> float:
    """Mesure les secousses sur des paires d'images consécutives, de 0 à 1."""
    import cv2  # import local : l'ingestion de base ne doit pas dépendre d'OpenCV

    cap = cv2.VideoCapture(str(src))
    width, height = 160, 90
    shifts: list[tuple[float, float]] = []
    residuals: list[float] = []
    try:
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) if cap.isOpened() else 0
        if total < 2 or sample_frames < 1:
            return 0.0
        window = cv2.createHanningWindow((width, height), cv2.CV_32F)
        indices = np.linspace(0, total - 2, min(sample_frames, total - 1), dtype=int)
        for index in indices:
            if not cap.set(cv2.CAP_PROP_POS_FRAMES, int(index)):
                continue
            ok_first, first = cap.read()
            ok_second, second = cap.read()
            if not ok_first or not ok_second:
                continue
            before = cv2.resize(cv2.cvtColor(first, cv2.COLOR_BGR2GRAY), (width, height),
                                interpolation=cv2.INTER_AREA).astype(np.float32)
            after = cv2.resize(cv2.cvtColor(second, cv2.COLOR_BGR2GRAY), (width, height),
                               interpolation=cv2.INTER_AREA).astype(np.float32)
            dx = dy = 0.0
            if before.std() >= 1.0 and after.std() >= 1.0:
                shift, response = cv2.phaseCorrelate(before.copy(), after.copy(), window)
                if response >= 0.15 and all(map(math.isfinite, shift)):
                    dx, dy = shift
            shifts.append((dx, dy))
            # Après compensation du mouvement global, le résidu mesure ce que
            # la translation n’explique pas, notamment la rotation et le flou.
            transform = np.float32([[1, 0, -dx], [0, 1, -dy]])
            aligned = cv2.warpAffine(after, transform, (width, height), borderMode=cv2.BORDER_REFLECT_101)
            crop_x = min(width // 4, max(2, math.ceil(abs(dx)) + 1))
            crop_y = min(height // 4, max(2, math.ceil(abs(dy)) + 1))
            difference = np.abs(aligned - before)[crop_y:-crop_y, crop_x:-crop_x]
            residuals.append(float(np.mean(difference)))
    finally:
        cap.release()
    if not residuals:
        return 0.0

    # Un panoramique régulier produit une translation similaire à chaque
    # instant. Les variations mettent en évidence les à-coups.
    changes = np.linalg.norm(np.diff(shifts, axis=0), axis=1)
    jitter = float(np.percentile(changes, 75)) if changes.size else 0.0
    residual = float(np.percentile(residuals, 75))
    return min(1.0, jitter / 4.0 + residual / 35.0)
