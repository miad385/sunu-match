"""Vidéo d'un téléphone vue comme une seule ligne de temps, même filmée en morceaux.

L'application enregistre par segments de 30 s (rien n'est perdu si le téléphone s'arrête).
Entre deux segments il manque quelques dizaines de millisecondes : coller les fichiers bout à
bout ferait dériver un match d'une heure de plusieurs secondes. Ici chaque segment garde son
heure de départ ; un trou est comblé par la dernière image et par du silence.
"""
from __future__ import annotations

import subprocess
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Clip:
    """Un fichier vidéo placé sur la ligne de temps (secondes)."""

    path: Path
    start: float
    duration: float


@dataclass(frozen=True)
class Timeline:
    """Suite ordonnée de clips d'un même téléphone. `epoch_ms` : heure commune du départ."""

    clips: tuple[Clip, ...]
    epoch_ms: float | None = None

    @property
    def duration(self) -> float:
        return max((c.start + c.duration for c in self.clips), default=0.0)

    def end_of(self, index: int) -> float:
        """Fin utile d'un clip : début du suivant, ou sa propre fin pour le dernier."""
        if index + 1 < len(self.clips):
            return self.clips[index + 1].start
        return self.clips[index].start + self.clips[index].duration

    def locate(self, t: float) -> tuple[Clip, float]:
        """Clip à lire à l'instant t et position dans ce clip."""
        chosen = self.clips[0]
        for clip in self.clips:
            if clip.start <= t + 1e-6:
                chosen = clip
        return chosen, max(0.0, min(t - chosen.start, max(0.0, chosen.duration - 0.05)))


Source = str | Path | Timeline


def build_timeline(segments: Sequence[tuple[Path, float | None, float | None]], probe_duration) -> Timeline:
    """Construit la ligne de temps depuis (fichier, départ en ms, durée en ms).

    Les segments sans heure de départ sont simplement mis bout à bout. Un départ incohérent
    (avant la fin du précédent) est repoussé : deux segments ne se chevauchent jamais.
    """
    if not segments:
        raise ValueError("Aucun segment vidéo reçu pour ce téléphone.")
    timed = all(start is not None for _, start, _ in segments)
    ordered = sorted(segments, key=lambda s: s[1]) if timed else list(segments)
    origin = float(ordered[0][1]) if timed else None
    clips: list[Clip] = []
    cursor = 0.0
    for path, start, length in ordered:
        real = float(probe_duration(path) or 0.0)
        duration = real if real > 0 else float(length or 0.0) / 1000.0
        if duration <= 0.05:
            continue  # segment vide (arrêt pendant la rotation)
        at = max(cursor, (float(start) - origin) / 1000.0) if timed else cursor
        clips.append(Clip(Path(path), at, duration))
        cursor = at + duration
    if not clips:
        raise ValueError("Les segments vidéo de ce téléphone sont vides.")
    return Timeline(tuple(clips), origin)


def join_clips(timeline: Timeline, target: Path, ffmpeg: str) -> None:
    """Réunit les segments d'un seul téléphone, sans réencoder l'image quand c'est possible."""
    listing = target.with_suffix(".txt")
    lines = ["ffconcat version 1.0"]
    cleaned: list[Path] = []
    for i, clip in enumerate(timeline.clips):
        # Chrome écrit tantôt l'image, tantôt le son en premier, et change de base de temps :
        # sans cette remise en ordre, la réunion mélange les pistes et étire la durée.
        clean = target.with_name(f"{target.stem}-{i:04d}.mkv")
        done = subprocess.run([ffmpeg, "-v", "error", "-y", "-i", str(clip.path), "-map", "0:v:0", "-map", "0:a:0?",
                               "-c", "copy", str(clean)], capture_output=True, check=False)
        if done.returncode == 0:
            cleaned.append(clean)
        source = clean if done.returncode == 0 else clip.path
        lines.append(f"file '{source.resolve()}'")
        lines.append(f"duration {timeline.end_of(i) - clip.start:.3f}")
    listing.write_text("\n".join(lines) + "\n", encoding="utf-8")
    base = [ffmpeg, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing)]
    copy = subprocess.run([*base, "-c", "copy", "-movflags", "+faststart", str(target)],
                          capture_output=True, check=False)
    if copy.returncode != 0 or not target.exists() or target.stat().st_size < 1024:
        # Codec non accepté en MP4 (VP8) : réencodage H.264, plus lent mais lisible partout.
        subprocess.run([*base, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
                        "-c:a", "aac", "-movflags", "+faststart", str(target)], check=True, capture_output=True)
    for path in (listing, *cleaned):
        path.unlink(missing_ok=True)
