"""Étape 10 — Montage et clips partageables.

Tout est fait par ffmpeg, de façon déterministe. Aucune IA génératrice n'entre
ici : on ne fabrique pas une action qui n'a pas eu lieu. Le génératif
(habillage d'intro, affiche) viendra en amont, sur des plans qui ne sont pas du
jeu.

Deux sorties qui comptent pour l'utilisateur :
 - la bobine des temps forts en 16:9, 3 à 5 minutes, à regarder ;
 - un clip par but en 9:16, 20 à 30 secondes, à envoyer sur WhatsApp ou TikTok.
   C'est ce clip vertical qui fait vivre le produit : c'est lui qu'on partage.
"""
from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

FONT_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/opentype/inter/Inter-Bold.otf",
    "/System/Library/Fonts/Helvetica.ttc",
)


def find_font() -> str | None:
    """Police pour les incrustations. Sans police, on incruste sans texte
    plutôt que d'échouer : le clip reste partageable."""
    for p in FONT_CANDIDATES:
        if Path(p).exists():
            return p
    return None


@dataclass
class Highlight:
    start_s: float
    end_s: float
    label: str
    kind: str = "highlight"          # goal | shot | save | highlight
    focus_x: float = 0.5             # position horizontale de l'action, 0..1
    side: str | None = None
    score: str | None = None
    minute: int | None = None


def select_highlights(
    events: list[dict],
    audio_peaks_s: list[float],
    duration_s: float,
    max_count: int = 24,
) -> list[Highlight]:
    """Choisit les moments à montrer, par ordre d'intérêt.

    Priorité : buts, puis tirs et arrêts, puis pics d'ambiance non expliqués.
    Les fenêtres qui se chevauchent sont fusionnées : personne ne veut voir le
    même but trois fois de suite.
    """
    out: list[Highlight] = []

    windows = {
        "goal": (8.0, 12.0),
        "shot": (5.0, 5.0),
        "save": (5.0, 5.0),
        "penalty": (10.0, 15.0),
    }
    for e in events:
        kind = str(e.get("type", ""))
        if kind not in windows:
            continue
        before, after = windows[kind]
        t = float(e.get("t_ms", 0)) / 1000.0
        out.append(
            Highlight(
                start_s=max(0.0, t - before),
                end_s=min(duration_s, t + after),
                label={"goal": "BUT", "shot": "Occasion", "save": "Arrêt", "penalty": "Penalty"}[kind],
                kind=kind,
                side=e.get("side"),
                minute=int(t // 60),
            )
        )

    known = [h.start_s + (h.end_s - h.start_s) / 2 for h in out]
    for pk in audio_peaks_s:
        if any(abs(pk - k) < 10.0 for k in known):
            continue
        out.append(
            Highlight(
                start_s=max(0.0, pk - 8.0),
                end_s=min(duration_s, pk + 12.0),
                label="Moment fort",
                kind="highlight",
                minute=int(pk // 60),
            )
        )

    out.sort(key=lambda h: h.start_s)
    merged: list[Highlight] = []
    for h in out:
        if merged and h.start_s <= merged[-1].end_s:
            prev = merged[-1]
            # On garde l'étiquette la plus forte des deux.
            keep = prev if prev.kind == "goal" or h.kind != "goal" else h
            merged[-1] = Highlight(
                start_s=prev.start_s, end_s=max(prev.end_s, h.end_s),
                label=keep.label, kind=keep.kind, focus_x=keep.focus_x,
                side=keep.side, score=keep.score, minute=prev.minute,
            )
        else:
            merged.append(h)

    priority = {"goal": 0, "penalty": 1, "save": 2, "shot": 3, "highlight": 4}
    merged.sort(key=lambda h: (priority.get(h.kind, 9), h.start_s))
    return merged[:max_count]


def escape_drawtext(text: str) -> str:
    """Rend un texte sûr pour le filtre drawtext de ffmpeg.

    Piège coûteux : une apostrophe droite dans le texte OUVRE une chaîne dans la
    syntaxe des filtres et avale toutes les virgules suivantes — le filtre
    d'après est alors interprété comme la valeur de la dernière option, et
    ffmpeg échoue sur un message incompréhensible. On remplace donc l'apostrophe
    droite par l'apostrophe typographique, qui est à la fois sûre et plus juste.
    """
    return (
        text.replace("\\", "")
        .replace("'", "\u2019")
        .replace('"', "")
        .replace(":", r"\:")
        .replace("%", r"\%")
    )


def _overlay_filter(h: Highlight, width: int, height: int, font: str | None,
                    team_a: str = "", team_b: str = "") -> str:
    """Bandeau d'habillage : barre basse, étiquette, minute, nom des équipes."""
    bar_h = max(48, height // 10)
    parts = [f"drawbox=x=0:y=ih-{bar_h}:w=iw:h={bar_h}:color=black@0.55:t=fill"]
    if font:
        size = max(18, bar_h // 3)
        # drawtext : W et H désignent l'image, text_w la largeur du texte.
        y = f"H-{bar_h}+{bar_h // 4}"
        parts.append(
            f"drawtext=fontfile={font}:text='{escape_drawtext(h.label)}':x={bar_h // 3}:"
            f"y={y}:fontsize={size}:fontcolor=white"
        )
        if h.minute is not None:
            # Prime typographique (U+2032) et non apostrophe droite : c'est la
            # bonne notation pour une minute de jeu, et elle ne casse pas le filtre.
            parts.append(
                f"drawtext=fontfile={font}:text='{h.minute}\u2032':x=W-{bar_h * 2}:"
                f"y={y}:fontsize={size}:fontcolor=0xf2b01e"
            )
        if team_a and team_b:
            label = escape_drawtext(f"{team_a} - {team_b}")
            parts.append(
                f"drawtext=fontfile={font}:text='{label}':x=(W-text_w)/2:"
                f"y={y}:fontsize={max(14, size - 4)}:fontcolor=white@0.85"
            )
    return ",".join(parts)


def cut_clip(
    src: str | Path,
    h: Highlight,
    out_path: str | Path,
    aspect: str = "16:9",
    team_a: str = "",
    team_b: str = "",
) -> Path:
    """Découpe un moment et l'habille, au format demandé.

    Le 9:16 n'est pas un simple redimensionnement : on recadre autour de
    l'action (`focus_x`), sinon on obtient un plan vertical où le ballon est
    hors champ la moitié du temps.
    """
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    font = find_font()
    duration = max(1.0, h.end_s - h.start_s)

    if aspect == "9:16":
        w, hh = 1080, 1920
        # Recadrage vertical centré sur l'action, borné pour rester dans l'image.
        geom = (
            f"crop=w='min(iw,ih*9/16)':h=ih:"
            f"x='clip(iw*{h.focus_x:.3f}-min(iw,ih*9/16)/2,0,iw-min(iw,ih*9/16))':y=0,"
            f"scale={w}:{hh}:force_original_aspect_ratio=increase,crop={w}:{hh}"
        )
    elif aspect == "1:1":
        w, hh = 1080, 1080
        geom = f"crop=w='min(iw,ih)':h='min(iw,ih)':x='(iw-min(iw,ih))/2':y=0,scale={w}:{hh}"
    else:
        w, hh = 1280, 720
        geom = f"scale={w}:{hh}:force_original_aspect_ratio=decrease,pad={w}:{hh}:(ow-iw)/2:(oh-ih)/2:black"

    vf = f"{geom},{_overlay_filter(h, w, hh, font, team_a, team_b)}"
    cmd = [
        "ffmpeg", "-hide_banner", "-v", "error", "-y",
        "-ss", f"{h.start_s:.3f}", "-t", f"{duration:.3f}", "-i", str(src),
        "-vf", vf,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=900, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"montage du clip impossible : {proc.stderr[-600:]}")
    return out_path


def build_reel(
    src: str | Path,
    highlights: list[Highlight],
    out_path: str | Path,
    team_a: str = "",
    team_b: str = "",
    work_dir: str | Path | None = None,
) -> Path:
    """Assemble la bobine des temps forts, dans l'ordre chronologique."""
    out_path = Path(out_path)
    work = Path(work_dir or out_path.parent / "_reel")
    work.mkdir(parents=True, exist_ok=True)
    ordered = sorted(highlights, key=lambda h: h.start_s)
    pieces: list[Path] = []
    for i, h in enumerate(ordered):
        p = work / f"piece_{i:03d}.mp4"
        pieces.append(cut_clip(src, h, p, aspect="16:9", team_a=team_a, team_b=team_b))

    listing = work / "list.txt"
    listing.write_text("".join(f"file '{p.resolve()}'\n" for p in pieces), encoding="utf-8")
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-v", "error", "-y", "-f", "concat", "-safe", "0",
         "-i", str(listing), "-c", "copy", "-movflags", "+faststart", str(out_path)],
        capture_output=True, text=True, timeout=900, check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"assemblage de la bobine impossible : {proc.stderr[-600:]}")
    shutil.rmtree(work, ignore_errors=True)
    return out_path
