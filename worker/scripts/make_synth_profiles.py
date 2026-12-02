"""Génère les 4 clips synthétiques des profils de captation A, C, D, E (C8).

Aucune image réelle : tout est dessiné (pelouse, lignes, personnages
simplifiés). Les clips servent aux mesures de docs/bench.md et aux tests
de bout en bout (D-20) ; ils sont écrits dans data/out/synth-c8/, dossier
ignoré par Git, et ne quittent jamais la machine tels quels.

- A « plan fixe large » : caméra immobile, lignes blanches visibles ;
- C « sol sans lignes » : caméra qui panoramique, aucune ligne blanche ;
- D « enceinte fermée » : murs tout autour, caméra à la main ;
- E « deux plans » : coupure nette au milieu, deux décors différents.

Usage : python worker/scripts/make_synth_profiles.py
"""
from __future__ import annotations

import math
from pathlib import Path

import cv2
import numpy as np

W, H, FPS = 640, 360, 25
OUT = Path("data/out/synth-c8")

GRASS = (60, 110, 45)       # vert d'herbe (BGR)
GRASS_DARK = (50, 95, 38)
WALL = (120, 118, 112)      # mur gris d'enceinte
SKY = (200, 170, 130)       # ciel bleu doux (BGR)
TEAM_A = (40, 40, 200)      # rouge
TEAM_B = (220, 220, 40)     # jaune
BALL = (245, 245, 245)


def grass_field(with_lines: bool) -> np.ndarray:
    """Un plan large : ciel en haut, pelouse en bas, lignes si demandé."""
    img = np.full((H, W, 3), GRASS, np.uint8)
    img[: H // 4] = SKY
    # Texture de pelouse discrète (deux tons en bandes).
    for y in range(H // 4, H, 24):
        img[y : y + 12] = GRASS_DARK if (y // 24) % 2 else GRASS
    if with_lines:
        # Ligne du fond et ligne médiane, bien blanches et continues.
        cv2.line(img, (0, H // 3), (W, H // 3 + 20), (240, 240, 240), 3)
        cv2.line(img, (W // 2, H // 3 + 10), (W // 2, H), (240, 240, 240), 3)
        cv2.circle(img, (W // 2, 2 * H // 3), 55, (240, 240, 240), 3)
    return img


def enclosed_court() -> np.ndarray:
    """Une enceinte fermée : murs sur tous les bords, sol au centre."""
    img = np.full((H, W, 3), WALL, np.uint8)
    cv2.rectangle(img, (60, 60), (W - 60, H - 60), (90, 120, 70), -1)
    cv2.rectangle(img, (60, 60), (W - 60, H - 60), (200, 200, 200), 2)
    return img


def draw_player(img: np.ndarray, x: float, y: float, color: tuple[int, int, int]) -> None:
    """Personnage simplifié : corps rectangulaire + tête ronde."""
    xi, yi = int(x), int(y)
    cv2.rectangle(img, (xi - 8, yi - 28), (xi + 8, yi), color, -1)
    cv2.circle(img, (xi, yi - 36), 7, (150, 110, 80), -1)


def draw_ball(img: np.ndarray, x: float, y: float) -> None:
    cv2.circle(img, (int(x), int(y)), 5, BALL, -1)


def players_at(t: float, offset_x: float = 0.0) -> list[tuple[float, float, tuple[int, int, int]]]:
    """Huit joueurs qui se déplacent lentement + un ballon (positions)."""
    out: list[tuple[float, float, tuple[int, int, int]]] = []
    for i in range(8):
        base_x = 90 + (i % 4) * 140
        base_y = 200 + (i // 4) * 80
        x = base_x + 40 * math.sin(t * 0.9 + i) - offset_x
        y = base_y + 18 * math.cos(t * 1.3 + i * 2)
        out.append((x, y, TEAM_A if i % 2 else TEAM_B))
    return out


def write_clip(name: str, seconds: float, frame_fn) -> Path:
    """Écrit un clip MP4 image par image ; frame_fn(t) renvoie l'image BGR."""
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.mp4"
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    if not writer.isOpened():
        raise RuntimeError(f"Impossible d'écrire {path}")
    for k in range(int(seconds * FPS)):
        writer.write(frame_fn(k / FPS))
    writer.release()
    print(f"{path} ({seconds:.0f} s)")
    return path


def clip_a(t: float) -> np.ndarray:
    """A : caméra FIXE, plan large avec lignes — profil attendu fixed_wide."""
    img = grass_field(with_lines=True)
    for x, y, color in players_at(t):
        draw_player(img, x, y, color)
    draw_ball(img, W / 2 + 120 * math.sin(t), 2 * H / 3)
    return img


def clip_c(t: float) -> np.ndarray:
    """C : caméra qui panoramique, sol SANS lignes — handheld sans snap.

    Amplitude et fréquence réglées pour une translation médiane ≈ 5 px/image
    (mesure SN Boys : 5,2 px) — en dessous de ~3 px la mesure classe le plan
    en « caméra quasi fixe »."""
    shift = int(110 * math.sin(t * 1.8))
    img = grass_field(with_lines=False)
    img = np.roll(img, shift, axis=1)  # décor qui glisse = caméra qui bouge
    for x, y, color in players_at(t, offset_x=shift):
        draw_player(img, x, y, color)
    draw_ball(img, W / 2 + 120 * math.sin(t) - shift, 2 * H / 3)
    return img


def clip_d(t: float) -> np.ndarray:
    """D : enceinte fermée, caméra à la main qui suit le jeu — 'closed' déclaré."""
    img = enclosed_court()
    dx = int(18 * math.sin(t * 3.0))
    dy = int(12 * math.cos(t * 2.3))
    img = np.roll(img, (dy, dx), axis=(0, 1))
    for x, y, color in players_at(t):
        draw_player(img, x + dx, y + dy, color)
    draw_ball(img, W / 2 + 100 * math.sin(t * 1.4) + dx, H / 2 + dy)
    return img


def clip_e(t: float) -> np.ndarray:
    """E : deux plans, coupure nette à la moitié — profil attendu multi_cam."""
    if t < 6.0:
        # Plan 1 : pelouse verte claire, lignes, léger travelling.
        shift = int(30 * math.sin(t * 0.5))
        img = grass_field(with_lines=True)
        img = np.roll(img, shift, axis=1)
        for x, y, color in players_at(t, offset_x=shift):
            draw_player(img, x, y, color)
        return img
    # Plan 2 : tout change d'un coup — autre teinte, autre décor, autre axe.
    img = np.full((H, W, 3), (70, 90, 60), np.uint8)
    img[: H // 5] = (90, 90, 110)
    cv2.line(img, (0, H // 2), (W, H // 2 - 30), (240, 240, 240), 3)
    shift = int(50 * math.sin((t - 6.0) * 1.1))
    img = np.roll(img, shift, axis=1)
    for x, y, color in players_at(t - 6.0, offset_x=shift):
        draw_player(img, x, y, color)
    return img


def main() -> None:
    write_clip("profil-a-fixe", 12.0, clip_a)
    write_clip("profil-c-sans-lignes", 12.0, clip_c)
    write_clip("profil-d-enceinte", 12.0, clip_d)
    write_clip("profil-e-coupure", 12.0, clip_e)


if __name__ == "__main__":
    main()
