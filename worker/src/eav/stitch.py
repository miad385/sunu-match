"""Mode « 2 téléphones » : deux vidéos filmées côte à côte deviennent un panoramique.

Chaîne (tout en local, OpenCV Apache 2.0 + ffmpeg, aucun matériel dédié) :

1. Synchronisation automatique par le son (corrélation des enveloppes audio), avec
   un score de confiance. Les deux téléphones n'ont pas besoin de démarrer ensemble.
2. Calibration du duo sur plusieurs instants synchronisés : points SIFT, ajustement
   de faisceaux (focale + rotation de chaque téléphone), projection cylindrique.
   L'ordre gauche / droite est trouvé seul. Résolutions, cadences, orientation
   (téléphone retourné) et objectifs différents sont acceptés.
3. Rendu image par image avec des tables de déformation précalculées : compensation
   d'exposition, couture fixe choisie dans la zone de recouvrement (pas de
   scintillement), fondu progressif le long de la couture.
4. Version « suivi » : une caméra virtuelle 16:9 qui suit l'activité (mouvement),
   lissée et bornée en vitesse. Le suivi du ballon par l'IA prend le relais quand
   l'analyse complète tourne sur le panoramique.

Le résultat est une seule vidéo grand angle : toute la chaîne d'analyse existante
(détection, terrain 2D, statistiques) la traite comme une caméra fixe.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from dataclasses import asdict, dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .motion import MotionWatch, beep_offset

AUDIO_RATE = 8000


# ---------------------------------------------------------------------------
# Lecture vidéo / audio via ffmpeg
# ---------------------------------------------------------------------------

def _ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise RuntimeError("ffmpeg introuvable : installe-le pour le mode 2 téléphones.")
    return exe


def probe(path: str | Path) -> dict:
    """Durée, taille affichée (rotation comprise) et cadence d'une vidéo."""
    out = subprocess.run(
        # Sortie complète : « -show_entries stream_side_data » n'existe pas sur tous les ffprobe.
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_streams", "-show_format",
         "-of", "json", str(path)],
        capture_output=True, text=True, check=False,
    )
    try:
        info = json.loads(out.stdout or "{}")
    except json.JSONDecodeError:
        info = {}
    st = (info.get("streams") or [{}])[0]
    w, h = int(st.get("width") or 0), int(st.get("height") or 0)
    rot = 0
    try:
        rot = int(float((st.get("tags") or {}).get("rotate", 0)))
    except (TypeError, ValueError):
        rot = 0
    for sd in st.get("side_data_list") or []:
        if "rotation" in sd:
            rot = int(float(sd["rotation"]))
    if abs(rot) % 180 == 90:
        w, h = h, w
    num, _, den = str(st.get("avg_frame_rate") or "0/1").partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 0.0
    dur = float((info.get("format") or {}).get("duration") or 0.0)
    return {"width": w, "height": h, "fps": fps, "duration": dur, "rotation": rot}


def read_audio(path: str | Path, rate: int = AUDIO_RATE) -> np.ndarray:
    """Piste son mono en flottants (vide si la vidéo n'a pas de son)."""
    proc = subprocess.run(
        [_ffmpeg(), "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(rate),
         "-f", "s16le", "-"],
        capture_output=True, check=False,
    )
    return np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32)


def grab_frame(path: str | Path, t: float, size: tuple[int, int]) -> np.ndarray | None:
    """Une image à l'instant t (secondes), redimensionnée en (largeur, hauteur)."""
    w, h = size
    proc = subprocess.run(
        [_ffmpeg(), "-v", "error", "-ss", f"{max(0.0, t):.3f}", "-i", str(path), "-frames:v", "1",
         "-vf", f"scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
        capture_output=True, check=False,
    )
    if len(proc.stdout) != w * h * 3:
        return None
    return np.frombuffer(proc.stdout, np.uint8).reshape(h, w, 3).copy()


class FrameReader:
    """Lit une vidéo à cadence et taille imposées, à partir d'un instant donné."""

    def __init__(self, path: str | Path, start: float, size: tuple[int, int], fps: float):
        self.w, self.h = size
        self.proc = subprocess.Popen(
            [_ffmpeg(), "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-i", str(path),
             "-vf", f"fps={fps},scale={self.w}:{self.h}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
            stdout=subprocess.PIPE, bufsize=self.w * self.h * 3 * 4,
        )

    def read(self) -> np.ndarray | None:
        n = self.w * self.h * 3
        buf = self.proc.stdout.read(n) if self.proc.stdout else b""
        if len(buf) != n:
            return None
        return np.frombuffer(buf, np.uint8).reshape(self.h, self.w, 3)

    def close(self) -> None:
        if self.proc.stdout:
            self.proc.stdout.close()
        self.proc.kill()
        self.proc.wait()


class FrameWriter:
    """Encode des images BGR en H.264 (yuv420p, lecture web immédiate)."""

    def __init__(self, path: str | Path, size: tuple[int, int], fps: float, crf: int = 21):
        w, h = size
        self.proc = subprocess.Popen(
            [_ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}",
             "-r", f"{fps}", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
             "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path)],
            stdin=subprocess.PIPE,
        )

    def write(self, frame: np.ndarray) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(np.ascontiguousarray(frame).tobytes())

    def close(self) -> None:
        if self.proc.stdin:
            self.proc.stdin.close()
        self.proc.wait()


# ---------------------------------------------------------------------------
# 1. Synchronisation par le son
# ---------------------------------------------------------------------------

def _envelope(x: np.ndarray, rate: int) -> np.ndarray:
    x = x - (x.mean() if x.size else 0.0)
    k = max(1, int(rate * 0.01))
    e = np.convolve(np.abs(x), np.ones(k) / k, mode="same")
    return (e - e.mean()) / (e.std() + 1e-9)


def audio_offset(a: np.ndarray, b: np.ndarray, rate: int = AUDIO_RATE, max_shift_s: float = 120.0) -> tuple[float, float]:
    """Décalage (s) tel qu'un son entendu à l'instant t dans A l'est à t + décalage dans B.

    Renvoie aussi une confiance 0..1 : netteté du pic de corrélation comparé au
    meilleur pic secondaire (au-delà de ±0,25 s). Sous ~0,3 : synchro douteuse.
    """
    if a.size < rate or b.size < rate:
        return 0.0, 0.0
    ea, eb = _envelope(a, rate), _envelope(b, rate)
    n = 1 << math.ceil(math.log2(ea.size + eb.size))
    corr = np.fft.irfft(np.fft.rfft(eb, n) * np.conj(np.fft.rfft(ea, n)), n)
    lags = np.arange(n)
    lags = np.where(lags > n // 2, lags - n, lags)
    ok = np.abs(lags) <= int(max_shift_s * rate)
    corr = np.where(ok, corr, -np.inf)
    i = int(np.argmax(corr))
    peak = float(corr[i])
    guard = int(0.25 * rate)
    others = corr.copy()
    others[np.abs(lags - lags[i]) <= guard] = -np.inf
    second = float(np.max(others[np.isfinite(others)])) if np.isfinite(others).any() else 0.0
    conf = 0.0 if peak <= 0 else float(np.clip(1.0 - max(second, 0.0) / peak, 0.0, 1.0))
    return float(lags[i]) / rate, conf


def sync_offset(a: np.ndarray, b: np.ndarray, rate: int = AUDIO_RATE) -> tuple[float, float]:
    """Synchro des deux vidéos : signal de l'app (bips) s'il est entendu, sinon bruit ambiant.

    Les bips donnent un calage à ~20 ms près ; la corrélation affine au centième si elle
    tombe au même endroit. Sinon le bip fait foi (la corrélation s'est trompée de pic).
    """
    corr = audio_offset(a, b, rate)
    beep = beep_offset(a, b, rate)
    if beep is None:
        return corr
    if abs(corr[0] - beep[0]) <= 0.1:
        return corr[0], max(corr[1], beep[1])
    return beep


# ---------------------------------------------------------------------------
# 2. Calibration du duo
# ---------------------------------------------------------------------------

@dataclass
class Rig:
    """Paramètres d'assemblage d'un duo de téléphones (réutilisables pour tout le match)."""

    order: list[int]                    # index des vidéos de gauche à droite (0 = A, 1 = B)
    offset_s: float                     # B = A + offset (voir audio_offset)
    sync_confidence: float
    work_size: list[list[int]]          # taille de travail de chaque vidéo [w, h]
    focal: list[float]
    K: list[list[list[float]]]
    R: list[list[list[float]]]
    scale: float                        # rayon du cylindre (px)
    canvas: list[int]                   # [x, y, w, h] du panoramique avant recadrage
    crop: list[int]                     # [x, y, w, h] utile (sans bords noirs)
    gains: list[list[float]] = field(default_factory=list)  # gain BGR par vidéo
    seam_x: list[int] = field(default_factory=list)          # abscisse de couture par ligne
    inliers: int = 0
    confidence: float = 0.0

    def to_json(self) -> str:
        return json.dumps(asdict(self))

    @staticmethod
    def from_json(s: str) -> Rig:
        return Rig(**json.loads(s))


def _work_size(info: dict, target_h: int) -> tuple[int, int]:
    h = min(target_h, info["height"] or target_h)
    w = round((info["width"] or 16) * h / max(1, info["height"] or 9) / 2) * 2
    return w, int(h // 2 * 2)


def _match_count(a: np.ndarray, b: np.ndarray) -> tuple[int, float]:
    """Nombre de correspondances fiables entre deux images et décalage horizontal médian."""
    sift = cv2.SIFT_create(3000)
    ka, da = sift.detectAndCompute(cv2.cvtColor(a, cv2.COLOR_BGR2GRAY), None)
    kb, db = sift.detectAndCompute(cv2.cvtColor(b, cv2.COLOR_BGR2GRAY), None)
    if da is None or db is None or len(ka) < 8 or len(kb) < 8:
        return 0, 0.0
    pairs = cv2.BFMatcher().knnMatch(da, db, k=2)
    good = [m for m, n in (p for p in pairs if len(p) == 2) if m.distance < 0.7 * n.distance]
    if len(good) < 8:
        return len(good), 0.0
    pa = np.float32([ka[m.queryIdx].pt for m in good])
    pb = np.float32([kb[m.trainIdx].pt for m in good])
    H, mask = cv2.findHomography(pb, pa, cv2.RANSAC, 4.0)
    if H is None:
        return 0, 0.0
    sel = mask.ravel().astype(bool)
    # Le point commun est à droite dans A et à gauche dans B si A est la vue de gauche.
    dx = float(np.median(pa[sel, 0] / a.shape[1] - pb[sel, 0] / b.shape[1]))
    return int(sel.sum()), dx


def calibrate(
    video_a: str | Path,
    video_b: str | Path,
    work_h: int = 720,
    samples: int = 5,
    offset: tuple[float, float] | None = None,
) -> Rig:
    """Estime synchro, ordre gauche/droite et géométrie du duo à partir des deux vidéos."""
    ia, ib = probe(video_a), probe(video_b)
    if offset is None:
        offset = sync_offset(read_audio(video_a), read_audio(video_b))
    off, sync_conf = offset
    sa, sb = _work_size(ia, work_h), _work_size(ib, work_h)
    # Instants communs aux deux vidéos (temps de A).
    t0 = max(0.0, -off) + 0.3
    t1 = min(ia["duration"], ib["duration"] - off) - 0.3
    if t1 <= t0:
        raise ValueError("Les deux vidéos ne se recouvrent pas dans le temps : vérifie qu'elles filment le même match.")
    times = np.linspace(t0, t1, num=max(1, samples) + 2)[1:-1]

    best: tuple[int, float, np.ndarray, np.ndarray] | None = None
    for t in times:
        fa = grab_frame(video_a, float(t), sa)
        fb = grab_frame(video_b, float(t + off), sb)
        if fa is None or fb is None:
            continue
        n, dx = _match_count(fa, fb)
        if best is None or n > best[0]:
            best = (n, dx, fa, fb)
    if best is None or best[0] < 20:
        raise ValueError(
            "Pas assez de zone commune entre les deux téléphones : décale-les pour qu'ils filment "
            "tous les deux une bande du terrain (au moins 10 à 15 % de l'image)."
        )
    inliers, dx, fa, fb = best
    order = [0, 1] if dx > 0 else [1, 0]
    imgs = [fa, fb]
    ordered = [imgs[i] for i in order]

    st = cv2.Stitcher_create(cv2.Stitcher_PANORAMA)
    st.setRegistrationResol(-1)  # pleine taille de travail : focales sans facteur caché
    st.setPanoConfidenceThresh(0.4)
    st.setWaveCorrection(True)
    status = st.estimateTransform(ordered)
    if status != cv2.Stitcher_OK:
        raise ValueError(f"Calibration impossible (code {status}) : la zone commune est trop faible ou floue.")
    cams = st.cameras()
    focals = [float(c.focal) for c in cams]
    scale = float(np.median(focals))
    warper = cv2.PyRotationWarper("cylindrical", scale)
    Ks = [c.K().astype(np.float32) for c in cams]
    Rs = [c.R.astype(np.float32) for c in cams]
    sizes = [(im.shape[1], im.shape[0]) for im in ordered]

    rois = [warper.warpRoi(sz, K, R) for sz, K, R in zip(sizes, Ks, Rs)]
    x0 = min(r[0] for r in rois)
    y0 = min(r[1] for r in rois)
    x1 = max(r[0] + r[2] for r in rois)
    y1 = max(r[1] + r[3] for r in rois)
    canvas = [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]

    rig = Rig(
        order=order, offset_s=off, sync_confidence=sync_conf,
        work_size=[list(sz) for sz in sizes], focal=focals,
        K=[K.tolist() for K in Ks], R=[R.tolist() for R in Rs], scale=scale,
        canvas=canvas, crop=canvas[:], inliers=inliers,
    )
    comp = Compositor(rig)
    warped, masks = comp.warp_all(ordered)
    rig.gains = _gains(warped, masks)
    rig.seam_x = _seam(warped, masks, rig.gains)
    rig.crop = _valid_crop(masks)
    rig.confidence = float(np.clip(inliers / 150.0, 0.0, 1.0) * (0.5 + 0.5 * sync_conf))
    return rig


def _gains(warped: list[np.ndarray], masks: list[np.ndarray]) -> list[list[float]]:
    """Gains BGR qui égalisent l'exposition dans la zone vue par les deux téléphones."""
    both = (masks[0] > 0) & (masks[1] > 0)
    if both.sum() < 500:
        return [[1.0, 1.0, 1.0], [1.0, 1.0, 1.0]]
    ma = warped[0][both].reshape(-1, 3).astype(np.float64).mean(0) + 1e-6
    mb = warped[1][both].reshape(-1, 3).astype(np.float64).mean(0) + 1e-6
    target = np.sqrt(ma * mb)
    ga, gb = np.clip(target / ma, 0.6, 1.6), np.clip(target / mb, 0.6, 1.6)
    return [ga.tolist(), gb.tolist()]


def _seam(warped: list[np.ndarray], masks: list[np.ndarray], gains: list[list[float]]) -> list[int]:
    """Couture verticale de moindre différence (programmation dynamique), une abscisse par ligne.

    Fixe pour tout le match : pas de saut d'une image à l'autre. Le passage est
    cherché là où les deux vues se ressemblent le plus (moins de dédoublement).
    """
    h, w = masks[0].shape
    both = (masks[0] > 0) & (masks[1] > 0)
    cols = np.where(both.any(0))[0]
    if cols.size == 0:
        # Pas de recouvrement : couture au bord droit de la vue de gauche.
        edge = int(np.where(masks[0].any(0))[0].max()) if masks[0].any() else w // 2
        return [edge] * h
    a = warped[0].astype(np.float32) * np.float32(gains[0])
    b = warped[1].astype(np.float32) * np.float32(gains[1])
    cost = np.abs(a - b).sum(2)
    cost = cv2.GaussianBlur(cost, (0, 0), 3)
    big = 1e6
    cost[~both] = big
    lo, hi = int(cols.min()), int(cols.max()) + 1
    c = cost[:, lo:hi]
    # Léger rappel vers le centre du recouvrement pour éviter les bords.
    centre = np.abs(np.arange(hi - lo) - (hi - lo) / 2.0) / max(1.0, (hi - lo) / 2.0)
    c = c + centre[None, :] * 8.0
    acc = c.copy()
    back = np.zeros(c.shape, np.int32)
    for y in range(1, h):
        prev = acc[y - 1]
        left = np.concatenate([[np.inf], prev[:-1]])
        right = np.concatenate([prev[1:], [np.inf]])
        stack = np.stack([left, prev, right])
        k = np.argmin(stack, 0)
        acc[y] += stack[k, np.arange(stack.shape[1])]
        back[y] = k - 1
    xs = np.zeros(h, np.int32)
    xs[-1] = int(np.argmin(acc[-1]))
    for y in range(h - 1, 0, -1):
        xs[y - 1] = int(np.clip(xs[y] + back[y, xs[y]], 0, c.shape[1] - 1))
    xs = cv2.GaussianBlur(xs.astype(np.float32).reshape(-1, 1), (1, 0), 6).ravel()
    return [int(lo + x) for x in xs]


def _valid_crop(masks: list[np.ndarray]) -> list[int]:
    """Plus grand rectangle sans bord noir (lignes et colonnes couvertes à 99 %)."""
    cover = (masks[0] > 0) | (masks[1] > 0)
    h, w = cover.shape
    rows = np.where(cover.mean(1) > 0.97)[0]
    if rows.size == 0:
        return [0, 0, w, h]
    y0, y1 = int(rows.min()), int(rows.max()) + 1
    band = cover[y0:y1]
    colsok = np.where(band.mean(0) > 0.995)[0]
    if colsok.size == 0:
        return [0, y0, w, y1 - y0]
    x0, x1 = int(colsok.min()), int(colsok.max()) + 1
    # Affine par le haut et le bas jusqu'à ce que la bande soit pleine.
    for _ in range(200):
        sub = cover[y0:y1, x0:x1]
        if sub.mean() > 0.999 or y1 - y0 < 32:
            break
        top, bot = sub[0].mean(), sub[-1].mean()
        if top <= bot:
            y0 += 2
        else:
            y1 -= 2
    w2 = (x1 - x0) // 2 * 2
    h2 = (y1 - y0) // 2 * 2
    return [x0, y0, w2, h2]


# ---------------------------------------------------------------------------
# 3. Rendu du panoramique
# ---------------------------------------------------------------------------

class Compositor:
    """Assemble une paire d'images synchronisées avec des tables précalculées."""

    def __init__(self, rig: Rig, feather_px: int = 24):
        self.rig = rig
        warper = cv2.PyRotationWarper("cylindrical", rig.scale)
        cx, cy, cw, ch = rig.canvas
        self.size = (cw, ch)
        self.maps: list[tuple[np.ndarray, np.ndarray]] = []
        for (w, h), K, R in zip(rig.work_size, rig.K, rig.R):
            roi, xm, ym = warper.buildMaps((int(w), int(h)), np.float32(K), np.float32(R))
            fx = np.full((ch, cw), -1.0, np.float32)
            fy = np.full((ch, cw), -1.0, np.float32)
            ox, oy = roi[0] - cx, roi[1] - cy
            hh, ww = xm.shape
            fx[oy:oy + hh, ox:ox + ww] = xm
            fy[oy:oy + hh, ox:ox + ww] = ym
            # Tables en virgule fixe : remap deux à trois fois plus rapide.
            self.maps.append(cv2.convertMaps(fx, fy, cv2.CV_16SC2))
        self.feather_px = feather_px
        self.weight: np.ndarray | None = None
        if rig.seam_x:
            self._build_weight()

    def warp_all(self, frames: list[np.ndarray]) -> tuple[list[np.ndarray], list[np.ndarray]]:
        """Projette chaque image sur le cylindre commun ; renvoie aussi les masques valides."""
        out, masks = [], []
        for img, (m1, m2) in zip(frames, self.maps):
            out.append(cv2.remap(img, m1, m2, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT))
            ones = np.full(img.shape[:2], 255, np.uint8)
            masks.append(cv2.remap(ones, m1, m2, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT))
        return out, masks

    def _build_weight(self) -> None:
        cw, _ch = self.size
        ones = [np.full((int(h), int(w)), 255, np.uint8) for w, h in self.rig.work_size]
        masks = [cv2.remap(o, m1, m2, cv2.INTER_NEAREST) > 0 for o, (m1, m2) in zip(ones, self.maps)]
        xs = np.arange(cw, dtype=np.float32)[None, :]
        seam = np.float32(self.rig.seam_x)[:, None]
        # Poids de la vue de droite : 0 à gauche de la couture, 1 à droite, fondu linéaire.
        wb = np.clip((xs - seam) / (2.0 * self.feather_px) + 0.5, 0.0, 1.0)
        wb = np.where(masks[1] & ~masks[0], 1.0, wb)
        wb = np.where(masks[0] & ~masks[1], 0.0, wb)
        self.weight = wb.astype(np.float32)[..., None]
        g = self.rig.gains or [[1.0] * 3, [1.0] * 3]
        self.ga = np.float32(g[0])
        self.gb = np.float32(g[1])
        ramp = np.arange(256, dtype=np.float32)[:, None]
        self.lut_a = np.clip(ramp * self.ga, 0, 255).astype(np.uint8).reshape(256, 1, 3)
        self.lut_b = np.clip(ramp * self.gb, 0, 255).astype(np.uint8).reshape(256, 1, 3)
        x, y, w, h = self.rig.crop
        self.crop = (slice(y, y + h), slice(x, x + w))
        self._build_fast(wb[y:y + h, x:x + w])

    def _build_fast(self, wb: np.ndarray) -> None:
        """Une seule table pour tout le panoramique + un bandeau de fondu.

        Hors du fondu, chaque pixel vient d'un seul téléphone : on empile les deux images
        (gauche en haut, droite en dessous) et un unique remap suffit. Seul le bandeau
        autour de la couture (quelques dizaines de colonnes) mélange les deux vues.
        """
        x, y, w, h = self.rig.crop
        (wa, ha), (wb_w, hb) = [tuple(int(v) for v in s) for s in self.rig.work_size]
        self.stack_size = (max(wa, wb_w), ha + hb)
        fx = []
        for m1, m2 in self.maps:
            full = cv2.convertMaps(m1, m2, cv2.CV_32FC1)
            fx.append((full[0][y:y + h, x:x + w], full[1][y:y + h, x:x + w]))
        use_b = wb >= 0.5
        mx = np.where(use_b, fx[1][0], fx[0][0]).astype(np.float32)
        my = np.where(use_b, fx[1][1] + ha, fx[0][1]).astype(np.float32)
        # Pixels hors de toute vue : pointés hors de l'image empilée (restent noirs).
        invalid_a = (fx[0][0] < 0) & ~use_b
        invalid_b = (fx[1][0] < 0) & use_b
        mx[invalid_a | invalid_b] = -1
        my[invalid_a | invalid_b] = -1
        self.fast_maps = cv2.convertMaps(mx, my, cv2.CV_16SC2)
        band = (wb > 0.0) & (wb < 1.0)
        cols = np.where(band.any(0))[0]
        if cols.size:
            bx0, bx1 = int(cols.min()), int(cols.max()) + 1
            self.band = (bx0, bx1)
            self.band_maps = [
                cv2.convertMaps(np.ascontiguousarray(f[0][:, bx0:bx1]), np.ascontiguousarray(f[1][:, bx0:bx1]),
                                cv2.CV_16SC2)
                for f in fx
            ]
            self.band_w = np.ascontiguousarray(wb[:, bx0:bx1, None]).astype(np.float32)
        else:
            self.band = None

    def compose(self, left: np.ndarray, right: np.ndarray) -> np.ndarray:
        """Panoramique recadré d'une paire (gauche, droite) déjà synchronisée."""
        assert self.weight is not None
        # Gains d'exposition appliqués sur les petites images sources (moins coûteux).
        la = cv2.LUT(left, self.lut_a)
        rb = cv2.LUT(right, self.lut_b)
        sw, sh = self.stack_size
        stack = np.zeros((sh, sw, 3), np.uint8)
        stack[:la.shape[0], :la.shape[1]] = la
        stack[la.shape[0]:la.shape[0] + rb.shape[0], :rb.shape[1]] = rb
        out = cv2.remap(stack, self.fast_maps[0], self.fast_maps[1], cv2.INTER_LINEAR,
                        borderMode=cv2.BORDER_CONSTANT)
        if self.band is not None:
            bx0, bx1 = self.band
            pa = cv2.remap(la, *self.band_maps[0], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
            pb = cv2.remap(rb, *self.band_maps[1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
            out[:, bx0:bx1] = np.clip(pa + (pb - pa) * self.band_w, 0, 255).astype(np.uint8)
        return out


def render_panorama(
    video_a: str | Path,
    video_b: str | Path,
    rig: Rig,
    out_path: str | Path,
    fps: float = 30.0,
    max_width: int = 3840,
    duration: float | None = None,
    on_progress=None,
    stabilize: bool = True,
) -> dict:
    """Écrit la vidéo panoramique ; renvoie taille, nombre d'images et durée."""
    comp = Compositor(rig)
    paths = [Path(video_a), Path(video_b)]
    # Temps de départ dans chaque vidéo pour que les deux commencent au même instant.
    starts = [max(0.0, -rig.offset_s), max(0.0, rig.offset_s)]
    infos = [probe(p) for p in paths]
    common = min(infos[0]["duration"] - starts[0], infos[1]["duration"] - starts[1])
    if duration:
        common = min(common, duration)
    sizes = [tuple(rig.work_size[rig.order.index(i)]) for i in range(2)]
    readers = [FrameReader(paths[i], starts[i], sizes[i], fps) for i in range(2)]
    # Lot 7C : chaque téléphone est surveillé ; s'il bouge, son image est recalée.
    watches = [MotionWatch(size=sizes[i], fps=fps) for i in range(2)] if stabilize else None
    _, _, cw, ch = rig.crop
    scale = min(1.0, max_width / cw)
    out_w, out_h = int(cw * scale) // 2 * 2, int(ch * scale) // 2 * 2
    writer = FrameWriter(out_path, (out_w, out_h), fps)
    total = int(common * fps)
    n = 0
    try:
        while n < total:
            fr = [r.read() for r in readers]
            if fr[0] is None or fr[1] is None:
                break
            if watches:
                fr = [watches[i].correct(fr[i], n / fps) for i in range(2)]
            left, right = fr[rig.order[0]], fr[rig.order[1]]
            pano = comp.compose(left, right)
            if scale < 1.0:
                pano = cv2.resize(pano, (out_w, out_h), interpolation=cv2.INTER_AREA)
            elif pano.shape[1] != out_w or pano.shape[0] != out_h:
                pano = pano[:out_h, :out_w]
            writer.write(pano)
            n += 1
            if on_progress and n % 30 == 0:
                on_progress(n / max(1, total))
    finally:
        for r in readers:
            r.close()
        writer.close()
    out = {"width": out_w, "height": out_h, "frames": n, "fps": fps, "duration": n / fps}
    if watches:
        out["motion"] = [w.summary() for w in watches]
    return out


# ---------------------------------------------------------------------------
# 4. Version « suivi de l'action » (caméra virtuelle)
# ---------------------------------------------------------------------------

def follow_path(activity_x: np.ndarray, weights: np.ndarray, fps: float, view_w: float, pano_w: float,
                sigma_s: float = 0.8, max_speed: float = 0.35) -> np.ndarray:
    """Trajectoire lissée du centre de la caméra virtuelle (pixels du panoramique).

    activity_x : centre d'activité par image (NaN si rien ne bouge) ; weights : force
    de l'activité. Lissage gaussien pondéré, puis vitesse bornée (max_speed largeurs
    de vue par seconde) dans les deux sens : pas d'à-coups, pas de retard visible.
    """
    n = activity_x.size
    half = view_w / 2.0
    x = np.where(np.isfinite(activity_x), activity_x, np.nan)
    w = np.where(np.isfinite(x), np.maximum(weights, 1e-3), 0.0)
    x = np.where(np.isfinite(x), x, pano_w / 2.0)
    sig = max(1.0, sigma_s * fps)
    k = int(3 * sig)
    ker = np.exp(-0.5 * (np.arange(-k, k + 1) / sig) ** 2)
    num = np.convolve(x * w, ker, mode="same")
    den = np.convolve(w, ker, mode="same")
    prior = pano_w / 2.0
    smooth = np.where(den > 1e-6, (num + prior * 1e-3) / (den + 1e-3), prior)
    vmax = max_speed * view_w / fps
    fwd = smooth.copy()
    for i in range(1, n):
        fwd[i] = fwd[i - 1] + np.clip(smooth[i] - fwd[i - 1], -vmax, vmax)
    bwd = fwd.copy()
    for i in range(n - 2, -1, -1):
        bwd[i] = bwd[i + 1] + np.clip(fwd[i] - bwd[i + 1], -vmax, vmax)
    path = (fwd + bwd) / 2.0
    return np.clip(path, half, pano_w - half)


def render_follow(pano_path: str | Path, out_path: str | Path, out_size: tuple[int, int] = (1920, 1080),
                  zoom: float = 1.0) -> dict:
    """Vidéo 16:9 qui suit l'activité du panoramique (mouvement des joueurs)."""
    info = probe(pano_path)
    pw, ph, fps = info["width"], info["height"], info["fps"] or 30.0
    # Passe 1 : activité sur une version réduite.
    sw = 480
    sh = max(2, int(ph * sw / pw) // 2 * 2)
    rd = FrameReader(pano_path, 0.0, (sw, sh), fps)
    bg = cv2.createBackgroundSubtractorMOG2(history=int(fps * 4), varThreshold=24, detectShadows=False)
    xs, ws = [], []
    try:
        while True:
            f = rd.read()
            if f is None:
                break
            fg = bg.apply(f)
            fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            col = (fg > 0).sum(0).astype(np.float64)
            tot = col.sum()
            if tot < 15:
                xs.append(np.nan)
                ws.append(0.0)
            else:
                cdf = np.cumsum(col) / tot
                xs.append(float(np.searchsorted(cdf, 0.5)) * pw / sw)  # médiane : robuste aux isolés
                ws.append(float(min(1.0, tot / (sw * sh * 0.02))))
    finally:
        rd.close()
    view_h = int(ph / max(1.0, zoom)) // 2 * 2
    view_w = min(pw, int(view_h * 16 / 9) // 2 * 2)
    path = follow_path(np.array(xs), np.array(ws), fps, view_w, pw)
    # Passe 2 : recadrage pleine définition.
    rd = FrameReader(pano_path, 0.0, (pw, ph), fps)
    wr = FrameWriter(out_path, out_size, fps)
    n = 0
    y0 = (ph - view_h) // 2
    try:
        while n < path.size:
            f = rd.read()
            if f is None:
                break
            x0 = int(round(path[n] - view_w / 2))  # noqa: RUF046 (path peut être un scalaire numpy 1.x)
            crop = f[y0:y0 + view_h, x0:x0 + view_w]
            wr.write(cv2.resize(crop, out_size, interpolation=cv2.INTER_AREA))
            n += 1
    finally:
        rd.close()
        wr.close()
    return {"frames": n, "view": [view_w, view_h], "path": path.tolist()}


def stitch_pair(video_a: str | Path, video_b: str | Path, out_dir: str | Path, fps: float = 30.0,
                work_h: int = 720, max_width: int = 3840, follow: bool = True) -> dict:
    """Chaîne complète : calibration, panoramique, version suivie, rapport JSON."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    rig = calibrate(video_a, video_b, work_h=work_h)
    (out / "rig.json").write_text(rig.to_json(), encoding="utf-8")
    pano = render_panorama(video_a, video_b, rig, out / "panorama.mp4", fps=fps, max_width=max_width)
    report = {
        "panorama": pano,
        "sync": {"offset_s": round(rig.offset_s, 3), "confidence": round(rig.sync_confidence, 2), "source": "auto"},
        "rig": {"order": rig.order, "inliers": rig.inliers, "confidence": round(rig.confidence, 2),
                "focal": [round(f, 1) for f in rig.focal]},
        "motion": pano.get("motion", []),
    }
    if follow:
        fol = render_follow(out / "panorama.mp4", out / "suivi.mp4")
        report["follow"] = {"frames": fol["frames"], "view": fol["view"]}
    (out / "rapport.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    import argparse

    p = argparse.ArgumentParser(description="SUNU MATCH — assembler deux vidéos en panoramique")
    p.add_argument("video_a")
    p.add_argument("video_b")
    p.add_argument("--out", default="panorama-out")
    p.add_argument("--fps", type=float, default=30.0)
    p.add_argument("--work-h", type=int, default=720)
    p.add_argument("--max-width", type=int, default=3840)
    p.add_argument("--no-follow", action="store_true")
    a = p.parse_args(argv)
    rep = stitch_pair(a.video_a, a.video_b, a.out, fps=a.fps, work_h=a.work_h, max_width=a.max_width,
                      follow=not a.no_follow)
    print(json.dumps(rep, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
