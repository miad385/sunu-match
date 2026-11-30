"""Fabrique les vidéos d'essai du worker, sans dépendre d'un vrai match.

Produit un clip de 30 s : fond vert type terrain, un « ballon » qui traverse,
et une ambiance sonore avec un pic marqué entre 15 et 18 s — exactement la
signature d'un but dans un match amateur. Le test d'ingestion doit retrouver
ce pic sans rien savoir d'autre.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).parent / "fixtures"


def make_clip(path: Path, seconds: int = 30) -> Path:
    HERE.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg", "-hide_banner", "-v", "error", "-y",
        "-f", "lavfi", "-i", f"color=c=0x0d2a1b:s=960x540:r=25:d={seconds}",
        "-f", "lavfi", "-i", f"anoisesrc=c=pink:r=8000:d={seconds}:a=0.05",
        "-filter_complex",
        # Positions bornées avec min() : les builds récents de ffmpeg rejettent
        # une expression de position qui peut sortir du cadre, dès la configuration.
        ("[0:v]drawbox=x='min(60+28*t,930)':y=260:w=14:h=14:color=white@1.0:t=fill,"
         "drawbox=x='min(200+10*t,920)':y=160:w=10:h=26:color=yellow@1.0:t=fill[v];"
         "[1:a]volume='if(between(t,15,18),0.9,0.05)':eval=frame[a]"),
        "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-crf", "30", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "64k", "-shortest", str(path),
    ]
    subprocess.run(cmd, check=True, capture_output=True, timeout=300)
    return path


def make_segments(count: int = 3, seconds: int = 4) -> list[Path]:
    """Trois segments distincts, comme ceux produits par la capture mobile."""
    HERE.mkdir(parents=True, exist_ok=True)
    out = []
    for i in range(count):
        p = HERE / f"segment_{i:04d}.mp4"
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-v", "error", "-y",
             "-f", "lavfi", "-i", f"color=c=0x0d2a1b:s=640x360:r=25:d={seconds}",
             "-f", "lavfi", "-i", f"anoisesrc=c=pink:r=8000:d={seconds}:a=0.05",
             "-c:v", "libx264", "-crf", "32", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "48k", "-shortest", str(p)],
            check=True, capture_output=True, timeout=120,
        )
        out.append(p)
    return out


if __name__ == "__main__":
    clip = make_clip(HERE / "match30s.mp4")
    segs = make_segments()
    print(f"fixtures : {clip.name} + {len(segs)} segments", file=sys.stderr)
