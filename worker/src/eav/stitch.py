"""Mode « 2 ou 3 téléphones » : des vidéos filmées côte à côte deviennent un panoramique.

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
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from .motion import MotionWatch, beep_offset
from .rig_geometry import match_views, solve_rig
from .timeline import Source, Timeline

MAX_VIDEO_BYTES = 4.2e9
AUDIO_RATE = 8000


# ---------------------------------------------------------------------------
# Lecture vidéo / audio via ffmpeg
# ---------------------------------------------------------------------------

def _ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise RuntimeError("ffmpeg introuvable : installe-le pour le mode 2 téléphones.")
    return exe


def probe(path: Source) -> dict:
    """Durée, taille affichée (rotation comprise) et cadence d'une vidéo."""
    if isinstance(path, Timeline):
        return {**probe(path.clips[0].path), "duration": path.duration}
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


def read_audio(path: Source, rate: int = AUDIO_RATE, start: float = 0.0, length: float | None = None) -> np.ndarray:
    """Piste son mono en flottants (vide si la vidéo n'a pas de son).

    `start` et `length` limitent la lecture : caler deux vidéos n'exige pas 90 minutes de son.
    """
    if isinstance(path, Timeline):
        end = path.duration if length is None else min(path.duration, start + length)
        out = np.zeros(max(0, int((end - start) * rate)), np.float32)
        heard = False
        for i, clip in enumerate(path.clips):
            stop = min(end, path.end_of(i))
            if stop <= start or clip.start >= end:
                continue
            begin = max(start, clip.start)
            part = read_audio(clip.path, rate, begin - clip.start, stop - begin)
            at = int((begin - start) * rate)
            part = part[:max(0, out.size - at)]
            out[at:at + part.size] = part
            heard = heard or part.size > 0
        return out if heard else np.zeros(0, np.float32)
    window = ["-ss", f"{start:.3f}"] if start > 0 else []
    limit = ["-t", f"{length:.3f}"] if length is not None else []
    proc = subprocess.run(
        [_ffmpeg(), "-v", "error", *window, "-i", str(path), *limit, "-vn", "-ac", "1", "-ar", str(rate),
         "-f", "s16le", "-"],
        capture_output=True, check=False,
    )
    return np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32)


def grab_frame(path: Source, t: float, size: tuple[int, int]) -> np.ndarray | None:
    """Une image à l'instant t (secondes), redimensionnée en (largeur, hauteur)."""
    if isinstance(path, Timeline):
        clip, local = path.locate(t)
        return grab_frame(clip.path, local, size)
    w, h = size
    proc = subprocess.run(
        [_ffmpeg(), "-v", "error", "-ss", f"{max(0.0, t):.3f}", "-i", str(path), "-frames:v", "1",
         "-vf", f"scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
        capture_output=True, check=False,
    )
    if len(proc.stdout) != w * h * 3:
        return None
    return np.frombuffer(proc.stdout, np.uint8).reshape(h, w, 3).copy()


class _ClipReader:
    """Lit un fichier à cadence et taille imposées, à partir d'un instant donné."""

    def __init__(self, path: str | Path, start: float, size: tuple[int, int], fps: float):
        self.w, self.h = size
        self.proc = subprocess.Popen(
            [_ffmpeg(), "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-i", str(path),
             "-vf", f"fps={fps},scale={self.w}:{self.h}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=self.w * self.h * 3 * 4,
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


class FrameReader:
    """Lit une vidéo (ou une suite de segments) comme un flux continu à cadence fixe.

    Une image manquante entre deux segments est remplacée par la précédente : l'image n
    correspond toujours à l'instant `start + n / fps`, donc les téléphones restent calés.
    """

    def __init__(self, path: Source, start: float, size: tuple[int, int], fps: float):
        self.source, self.start, self.size, self.fps = path, start, size, fps
        self.n = 0
        self.last: np.ndarray | None = None
        self.clip = -1
        self.reader: _ClipReader | None = None
        if not isinstance(path, Timeline):
            self.reader = _ClipReader(path, start, size, fps)

    def read(self) -> np.ndarray | None:
        if not isinstance(self.source, Timeline):
            return self.reader.read() if self.reader else None
        t = self.start + self.n / self.fps
        if t >= self.source.duration:
            return None
        wanted = 0
        for i, clip in enumerate(self.source.clips):
            if clip.start <= t + 1e-6:
                wanted = i
        if wanted != self.clip:
            if self.reader:
                self.reader.close()
            clip = self.source.clips[wanted]
            self.clip = wanted
            self.reader = _ClipReader(clip.path, max(0.0, t - clip.start), self.size, self.fps)
        frame = self.reader.read() if self.reader else None
        if frame is not None:
            self.last = frame
        self.n += 1
        if self.last is None:
            return np.zeros((self.size[1], self.size[0], 3), np.uint8)
        return self.last

    def close(self) -> None:
        if self.reader:
            self.reader.close()


@lru_cache(maxsize=1)
def _gpu_encoder() -> bool:
    """Vrai si la carte graphique sait encoder ici (essai réel d'une image, sinon processeur)."""
    test = subprocess.run([_ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=black:s=640x360:d=0.2",
                           "-c:v", "h264_nvenc", "-f", "null", "-"], capture_output=True, check=False)
    return test.returncode == 0


def _encoder(crf: int) -> list[str]:
    if _gpu_encoder():
        return ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", str(crf + 2)]
    return ["-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf)]


class FrameWriter:
    """Encode des images BGR en H.264 (yuv420p, lecture web immédiate)."""

    def __init__(self, path: str | Path, size: tuple[int, int], fps: float, crf: int = 21,
                 max_bitrate: float | None = None):
        w, h = size
        cap = (["-maxrate", str(int(max_bitrate)), "-bufsize", str(int(max_bitrate * 2))] if max_bitrate else [])
        self.proc = subprocess.Popen(
            [_ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}",
             "-r", f"{fps}", "-i", "-", *_encoder(crf), *cap,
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


def sync_offset(a: np.ndarray, b: np.ndarray, rate: int = AUDIO_RATE,
                max_shift_s: float = 120.0) -> tuple[float, float]:
    """Synchro des deux vidéos : signal de l'app (bips) s'il est entendu, sinon bruit ambiant.

    Les bips donnent un calage à ~20 ms près ; la corrélation affine au centième si elle
    tombe au même endroit. Sinon le bip fait foi (la corrélation s'est trompée de pic).
    """
    corr = audio_offset(a, b, rate, max_shift_s)
    beep = beep_offset(a, b, rate)
    if beep is None or abs(beep[0]) > max_shift_s:
        return corr
    if abs(corr[0] - beep[0]) <= 0.1:
        return corr[0], max(corr[1], beep[1])
    return beep


def sync_sources(sources: list[Source]) -> tuple[list[float], list[float], list[str]]:
    """Décalage de chaque vidéo par rapport à la première, confiance et origine du calage.

    Filmées dans l'application, les vidéos portent une heure commune (horloge partagée entre
    les téléphones) : elle donne le calage à ~0,1 s près et le son l'affine. Importées depuis
    l'appareil photo, elles sont calées par le son seul.
    """
    offsets, confs, origins = [0.0], [1.0], ["reference"]
    first = sources[0]
    epoch = first.epoch_ms if isinstance(first, Timeline) else None
    cache: dict[tuple[int, float, float | None], np.ndarray] = {}

    def audio(i: int, start: float, length: float | None) -> np.ndarray:
        key = (i, round(start, 3), length)
        if key not in cache:
            cache[key] = read_audio(sources[i], start=start, length=length)
        return cache[key]

    for i, other in enumerate(sources[1:], start=1):
        theirs = other.epoch_ms if isinstance(other, Timeline) else None
        if epoch is not None and theirs is not None:
            prior = (epoch - theirs) / 1000.0
            begin = max(0.0, -prior)  # premier instant filmé par les deux (temps de la première)
            fine, conf = sync_offset(audio(0, begin, 300.0), audio(i, begin + prior, 300.0), max_shift_s=2.0)
            if conf >= 0.25 and abs(fine) <= 1.5:
                offsets.append(prior + fine)
                confs.append(max(conf, 0.7))
                origins.append("horloge+son")
            else:
                offsets.append(prior)
                confs.append(0.6)
                origins.append("horloge")
            continue
        off, conf = sync_offset(audio(0, 0.0, 1200.0), audio(i, 0.0, 1200.0))
        if conf < 0.2:  # départs très éloignés : on écoute tout
            wide = sync_offset(audio(0, 0.0, None), audio(i, 0.0, None), max_shift_s=1800.0)
            off, conf = wide if wide[1] > conf else (off, conf)
        offsets.append(off)
        confs.append(conf)
        origins.append("son")
    return offsets, confs, origins


# ---------------------------------------------------------------------------
# 2. Calibration des vues
# ---------------------------------------------------------------------------

VIEW_NAMES = {2: ("gauche", "droite"), 3: ("gauche", "centre", "droite")}


@dataclass
class Rig:
    """Paramètres d'assemblage de 2 ou 3 téléphones (réutilisables pour tout le match)."""

    order: list[int]                    # index des vidéos de gauche à droite
    offsets_s: list[float]              # vidéo i = première + offset (voir audio_offset)
    sync_confidence: float
    work_size: list[list[int]]          # taille de travail de chaque vue [w, h], de gauche à droite
    focal: list[float]
    K: list[list[list[float]]]
    R: list[list[list[float]]]
    scale: float                        # rayon du cylindre (px)
    canvas: list[int]                   # [x, y, w, h] du panoramique avant recadrage
    crop: list[int]                     # [x, y, w, h] utile
    gains: list[list[float]] = field(default_factory=list)  # gain BGR par vue
    seams: list[list[int]] = field(default_factory=list)     # abscisse par ligne de chaque couture
    inliers: int = 0                     # points communs de la paire la plus faible
    confidence: float = 0.0
    sync_origin: list[str] = field(default_factory=list)
    calib_t: float = 0.0                 # instant (temps de la première vidéo) de la calibration

    @property
    def offset_s(self) -> float:
        """Décalage de la deuxième vidéo (compatibilité avec le mode 2 téléphones)."""
        return self.offsets_s[1]

    def pano_model(self) -> dict:
        """Modèle cylindrique du panoramique rendu, en fractions de sa taille.

        Sert à passer de l'image au terrain sans deviner la courbure (indispensable à 180°).
        """
        _, y, w, h = self.crop
        return {"focal_ratio": self.scale / w, "cy_ratio": -(self.canvas[1] + y) / h}

    def to_json(self) -> str:
        return json.dumps(asdict(self))

    @staticmethod
    def from_json(s: str) -> Rig:
        return Rig(**json.loads(s))


def _work_size(info: dict, target_h: int) -> tuple[int, int]:
    h = min(target_h, info["height"] or target_h)
    w = round((info["width"] or 16) * h / max(1, info["height"] or 9) / 2) * 2
    return w, int(h // 2 * 2)


def calibrate_views(
    videos: list[Source],
    work_h: int = 720,
    samples: int = 5,
    sync: tuple[list[float], list[float], list[str]] | None = None,
) -> Rig:
    """Estime synchro, ordre et géométrie de 2 ou 3 vues à partir de leurs vidéos."""
    n = len(videos)
    if n not in VIEW_NAMES:
        raise ValueError("L'assemblage accepte 2 ou 3 téléphones.")
    infos = [probe(v) for v in videos]
    offsets, confs, origins = sync if sync is not None else sync_sources(videos)
    sync_conf = min(confs[1:])
    sizes = [_work_size(info, work_h) for info in infos]
    # Instants communs à toutes les vidéos (temps de la première).
    t0 = max(-off for off in offsets) + 0.3
    t1 = min(info["duration"] - off for info, off in zip(infos, offsets)) - 0.3
    if t1 <= t0:
        raise ValueError("Les vidéos ne se recouvrent pas dans le temps : vérifie qu'elles filment le même match.")
    moments: list[tuple[float, list[np.ndarray]]] = []
    for t in np.linspace(t0, t1, num=max(1, samples) + 2)[1:-1]:
        frames = [grab_frame(v, float(t + off), size) for v, off, size in zip(videos, offsets, sizes)]
        if all(f is not None for f in frames):
            moments.append((float(t), frames))
    links = match_views([frames for _, frames in moments])
    solved = solve_rig(links, [w for w, _ in sizes])
    if solved is None:
        raise ValueError(
            "Pas assez de zone commune entre les téléphones : tourne-les pour que chaque voisin filme "
            "la même bande du terrain (au moins 10 à 15 % de l'image)."
        )
    all_focals, rotations, inliers = solved
    # Ordre de gauche à droite : direction dans laquelle regarde chaque téléphone.
    order = sorted(range(n), key=lambda k: math.atan2(rotations[k][0, 2], rotations[k][2, 2]))
    calib_t, frames = moments[len(moments) // 2]
    ordered = [frames[k] for k in order]
    focals = [float(all_focals[k]) for k in order]
    scale = float(np.median(focals))
    warper = cv2.PyRotationWarper("cylindrical", scale)
    work = [sizes[k] for k in order]
    Ks = [np.float32([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1]]) for f, (w, h) in zip(focals, work)]
    Rs = [rotations[k].astype(np.float32) for k in order]

    rois = [warper.warpRoi(sz, K, R) for sz, K, R in zip(work, Ks, Rs)]
    x0 = min(r[0] for r in rois)
    y0 = min(r[1] for r in rois)
    x1 = max(r[0] + r[2] for r in rois)
    y1 = max(r[1] + r[3] for r in rois)
    # Garde-fou : au-delà d'un tour complet ou d'une hauteur absurde, la géométrie est fausse.
    if x1 - x0 > 2 * math.pi * scale or y1 - y0 > 6 * scale:
        raise ValueError("Calibration impossible : les images communes ne permettent pas de situer les téléphones.")
    canvas = [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]

    rig = Rig(
        order=order, offsets_s=[float(o) for o in offsets], sync_confidence=float(sync_conf),
        work_size=[list(sz) for sz in work], focal=focals,
        K=[K.tolist() for K in Ks], R=[R.tolist() for R in Rs], scale=scale,
        canvas=canvas, crop=canvas[:], inliers=inliers, sync_origin=origins, calib_t=calib_t,
    )
    comp = Compositor(rig)
    warped, masks = comp.warp_all(ordered)
    rig.gains = _gains(warped, masks)
    rig.seams = _seams(warped, masks, rig.gains)
    rig.crop = _valid_crop(masks) if n == 2 else _wide_crop(masks)
    rig.confidence = float(np.clip(inliers / 150.0, 0.0, 1.0) * (0.5 + 0.5 * sync_conf))
    return rig


def calibrate(video_a: Source, video_b: Source, work_h: int = 720, samples: int = 5,
              offset: tuple[float, float] | None = None) -> Rig:
    """Calibration d'un duo (raccourci de calibrate_views)."""
    sync = None if offset is None else ([0.0, offset[0]], [1.0, offset[1]], ["reference", "son"])
    return calibrate_views([video_a, video_b], work_h=work_h, samples=samples, sync=sync)


def _gains(warped: list[np.ndarray], masks: list[np.ndarray]) -> list[list[float]]:
    """Gains BGR qui égalisent l'exposition de proche en proche, dans les zones communes."""
    raw = [np.ones(3)]
    for k in range(1, len(warped)):
        both = (masks[k - 1] > 0) & (masks[k] > 0)
        ratio = np.ones(3)
        if both.sum() >= 500:
            ma = warped[k - 1][both].reshape(-1, 3).astype(np.float64).mean(0) + 1e-6
            mb = warped[k][both].reshape(-1, 3).astype(np.float64).mean(0) + 1e-6
            ratio = ma / mb
        raw.append(raw[-1] * ratio)
    stack = np.stack(raw)
    stack = stack / np.exp(np.log(stack).mean(0))  # aucune vue n'est la référence : on partage l'écart
    return np.clip(stack, 0.6, 1.6).tolist()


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


def _seams(warped: list[np.ndarray], masks: list[np.ndarray], gains: list[list[float]]) -> list[list[int]]:
    """Une couture entre chaque paire de voisins, sans qu'elles se croisent."""
    n = len(warped)
    if n == 2:
        return [_seam(warped, masks, gains)]
    # La vue du centre garde au moins le tiers médian de son emprise : la gauche et la droite
    # peuvent se recouvrir l'une l'autre, les coutures doivent rester de part et d'autre.
    seams = []
    for k in range(1, n):
        a, b = masks[k - 1].copy(), masks[k].copy()
        for middle, side in ((k - 1, "right"), (k, "left")):
            if 0 < middle < n - 1:
                cols = np.where(masks[middle].any(0))[0]
                third = (cols.max() - cols.min()) // 3
                if side == "right":
                    a[:, :cols.min() + 2 * third] = 0
                else:
                    b[:, cols.max() - 2 * third:] = 0
        seams.append(_seam([warped[k - 1], warped[k]], [a, b], [gains[k - 1], gains[k]]))
    for k in range(1, len(seams)):
        seams[k] = [max(right, left + 96) for left, right in zip(seams[k - 1], seams[k])]
    return seams


def _valid_crop(masks: list[np.ndarray]) -> list[int]:
    """Plus grand rectangle sans bord noir (lignes et colonnes couvertes à 99 %)."""
    cover = np.logical_or.reduce([m > 0 for m in masks])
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


def _wide_crop(masks: list[np.ndarray], keep: float = 0.4) -> list[int]:
    """Cadre d'un panoramique à 3 vues : on garde le terrain au pied du mât, quitte à laisser
    des coins noirs. Un rectangle sans bord noir couperait les joueurs les plus proches."""
    cover = np.logical_or.reduce([m > 0 for m in masks])
    rows = np.where(cover.mean(1) >= keep)[0]
    if rows.size == 0:
        return _valid_crop(masks)
    y0, y1 = int(rows.min()), int(rows.max()) + 1
    cols = np.where(cover[y0:y1].mean(0) >= keep)[0]
    if cols.size == 0:
        return _valid_crop(masks)
    x0, x1 = int(cols.min()), int(cols.max()) + 1
    return [x0, y0, (x1 - x0) // 2 * 2, (y1 - y0) // 2 * 2]


# ---------------------------------------------------------------------------
# 3. Rendu du panoramique
# ---------------------------------------------------------------------------

class Compositor:
    """Assemble des images synchronisées (de gauche à droite) avec des tables précalculées."""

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
            hh, ww = min(hh, ch - oy), min(ww, cw - ox)
            fx[oy:oy + hh, ox:ox + ww] = xm[:hh, :ww]
            fy[oy:oy + hh, ox:ox + ww] = ym[:hh, :ww]
            # Tables en virgule fixe : remap deux à trois fois plus rapide.
            self.maps.append(cv2.convertMaps(fx, fy, cv2.CV_16SC2))
        self.feather_px = feather_px
        self.weights: list[np.ndarray] = []
        if rig.seams:
            self._build()

    def _masks(self) -> list[np.ndarray]:
        return [self._mask(k) > 0 for k in range(len(self.maps))]

    def _mask(self, k: int) -> np.ndarray:
        """Zone couverte par une vue (255 / 0). Interpolation linéaire : le mode « plus proche
        voisin » d'OpenCV 5 déclare couverts des pixels hors image avec ces tables compactes."""
        w, h = self.rig.work_size[k]
        ones = np.full((int(h), int(w)), 255, np.uint8)
        soft = cv2.remap(ones, *self.maps[k], cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        return np.where(soft >= 254, 255, 0).astype(np.uint8)

    def warp_all(self, frames: list[np.ndarray]) -> tuple[list[np.ndarray], list[np.ndarray]]:
        """Projette chaque image sur le cylindre commun ; renvoie aussi les masques valides."""
        out, masks = [], []
        for k, (img, (m1, m2)) in enumerate(zip(frames, self.maps)):
            out.append(cv2.remap(img, m1, m2, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT))
            masks.append(self._mask(k))
        return out, masks

    def _build(self) -> None:
        """Une seule table pour tout le panoramique + un bandeau de fondu par couture.

        Hors des fondus, chaque pixel vient d'un seul téléphone : on empile les images et un
        unique remap suffit. Seuls les bandeaux autour des coutures mélangent deux vues.
        """
        cw, ch = self.size
        n = len(self.maps)
        masks = self._masks()
        xs = np.arange(cw, dtype=np.float32)[None, :]
        # Poids de la vue de droite de chaque couture : 0 à gauche, 1 à droite, fondu linéaire.
        self.weights = []
        for k, seam in enumerate(self.rig.seams):
            ramp = np.clip((xs - np.float32(seam)[:, None]) / (2.0 * self.feather_px) + 0.5, 0.0, 1.0)
            ramp = np.where(masks[k + 1] & ~masks[k], np.where(ramp > 0, 1.0, ramp), ramp)
            ramp = np.where(masks[k] & ~masks[k + 1], np.where(ramp < 1, 0.0, ramp), ramp)
            self.weights.append(ramp.astype(np.float32))
        owner = np.zeros((ch, cw), np.int32)
        for k, ramp in enumerate(self.weights):
            owner[ramp >= 0.5] = k + 1
        # Pixel que sa vue ne couvre pas : confié à la vue la plus proche qui le voit.
        for y_view in range(n):
            hole = (owner == y_view) & ~masks[y_view]
            for other in sorted((v for v in range(n) if v != y_view), key=lambda v: abs(v - y_view)):
                take = hole & masks[other]
                owner[take] = other
                hole &= ~take
        gains = self.rig.gains or [[1.0] * 3] * n
        ramp256 = np.arange(256, dtype=np.float32)[:, None]
        self.luts = [np.clip(ramp256 * np.float32(g), 0, 255).astype(np.uint8).reshape(256, 1, 3) for g in gains]
        x, y, w, h = self.rig.crop
        self.crop = (slice(y, y + h), slice(x, x + w))
        owner = owner[self.crop]
        sizes = [tuple(int(v) for v in s) for s in self.rig.work_size]
        self.tops = [sum(s[1] for s in sizes[:k]) for k in range(n)]
        self.stack_size = (max(s[0] for s in sizes), sum(s[1] for s in sizes))
        floats = []
        for m1, m2 in self.maps:
            full = cv2.convertMaps(m1, m2, cv2.CV_32FC1)
            floats.append((full[0][self.crop], full[1][self.crop]))
        mx = np.full((h, w), -1.0, np.float32)
        my = np.full((h, w), -1.0, np.float32)
        for k in range(n):
            sel = (owner == k) & masks[k][self.crop]
            mx[sel] = floats[k][0][sel]
            my[sel] = floats[k][1][sel] + self.tops[k]
        self.fast_maps = cv2.convertMaps(mx, my, cv2.CV_16SC2)
        self.bands = []
        for k, ramp in enumerate(self.weights):
            wb = ramp[self.crop]
            both = masks[k][self.crop] & masks[k + 1][self.crop]
            band = (wb > 0.0) & (wb < 1.0) & both & ((owner == k) | (owner == k + 1))
            cols = np.where(band.any(0))[0]
            if not cols.size:
                continue
            bx0, bx1 = int(cols.min()), int(cols.max()) + 1
            tables = [cv2.convertMaps(np.ascontiguousarray(floats[v][0][:, bx0:bx1]),
                                      np.ascontiguousarray(floats[v][1][:, bx0:bx1]), cv2.CV_16SC2)
                      for v in (k, k + 1)]
            # Mélange en entiers (0 à 256) : quatre fois plus rapide qu'en flottants.
            weight = np.repeat(np.round(wb[:, bx0:bx1, None] * 256), 3, axis=2).astype(np.uint16)
            inside = np.repeat(band[:, bx0:bx1, None], 3, axis=2)
            self.bands.append((k, bx0, bx1, tables, weight, inside))

    def compose(self, *views: np.ndarray) -> np.ndarray:
        """Panoramique recadré d'images déjà synchronisées, données de gauche à droite."""
        assert self.weights, "assemblage non calibré"
        # Gains d'exposition appliqués sur les petites images sources (moins coûteux).
        lit = [cv2.LUT(v, lut) for v, lut in zip(views, self.luts)]
        sw, sh = self.stack_size
        stack = np.zeros((sh, sw, 3), np.uint8)
        for img, top in zip(lit, self.tops):
            stack[top:top + img.shape[0], :img.shape[1]] = img
        out = cv2.remap(stack, self.fast_maps[0], self.fast_maps[1], cv2.INTER_LINEAR,
                        borderMode=cv2.BORDER_CONSTANT)
        for k, bx0, bx1, tables, weight, inside in self.bands:
            pa = cv2.remap(lit[k], *tables[0], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.uint16)
            pb = cv2.remap(lit[k + 1], *tables[1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.uint16)
            mixed = ((pa * (256 - weight) + pb * weight) >> 8).astype(np.uint8)
            np.copyto(out[:, bx0:bx1], mixed, where=inside)
        return out


def render_views(
    videos: list[Source],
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
    n_views = len(videos)
    infos = [probe(v) for v in videos]
    # Temps de départ dans chaque vidéo pour que toutes commencent au même instant.
    t0 = max(0.0, *(-off for off in rig.offsets_s))
    starts = [max(0.0, t0 + off) for off in rig.offsets_s]
    common = min(info["duration"] - start for info, start in zip(infos, starts))
    if duration:
        common = min(common, duration)
    sizes = [tuple(rig.work_size[rig.order.index(i)]) for i in range(n_views)]
    # Lot 7C : chaque téléphone est surveillé ; s'il bouge, son image est recalée sur
    # celle de la calibration (et non sur la première, souvent encore en cours de réglage).
    watches = [MotionWatch(size=sizes[i], fps=fps) for i in range(n_views)] if stabilize else None
    if watches:
        for i, watch in enumerate(watches):
            reference = grab_frame(videos[i], rig.calib_t + rig.offsets_s[i], sizes[i])
            if reference is not None:
                watch.measure(reference)
    readers = [FrameReader(videos[i], starts[i], sizes[i], fps) for i in range(n_views)]
    _, _, cw, ch = rig.crop
    scale = min(1.0, max_width / cw)
    out_w, out_h = int(cw * scale) // 2 * 2, int(ch * scale) // 2 * 2
    # Un envoi unique vers le stockage est limité à 5 Go : on plafonne le débit selon la durée.
    bitrate = min(14e6, MAX_VIDEO_BYTES * 8 / max(60.0, common))
    writer = FrameWriter(out_path, (out_w, out_h), fps, max_bitrate=bitrate)
    total = int(common * fps)
    n = 0
    try:
        while n < total:
            frames = [r.read() for r in readers]
            if any(f is None for f in frames):
                break
            if watches:
                frames = [watches[i].correct(frames[i], n / fps) for i in range(n_views)]
            pano = comp.compose(*(frames[i] for i in rig.order))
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


def render_panorama(video_a: Source, video_b: Source, rig: Rig, out_path: str | Path, **options) -> dict:
    """Rendu d'un duo (raccourci de render_views)."""
    return render_views([video_a, video_b], rig, out_path, **options)


TAG = "sunu-match:"


def finish_video(video: Path, sound_from: Source, start: float, target: Path, report: dict) -> None:
    """Ajoute le son du premier téléphone et range le rapport d'assemblage dans la vidéo.

    La courbure de la vue voyage ainsi avec le fichier : l'analyse, lancée plus tard, la relit
    (read_assembly) sans dépendre d'une base de données.
    """
    import wave

    rate = 22050
    track = target.with_suffix(".wav")
    tag = ["-metadata", f"comment={TAG}{json.dumps(report, separators=(',', ':'))}"]
    end = ["-movflags", "+faststart", str(target)]
    sound = read_audio(sound_from, rate, start=start)
    done = None
    if sound.size >= rate:
        with wave.open(str(track), "wb") as handle:
            handle.setnchannels(1)
            handle.setsampwidth(2)
            handle.setframerate(rate)
            handle.writeframes(np.clip(sound, -32768, 32767).astype(np.int16).tobytes())
        done = subprocess.run(
            [_ffmpeg(), "-v", "error", "-y", "-i", str(video), "-i", str(track), "-map", "0:v", "-map", "1:a",
             "-c:v", "copy", "-c:a", "aac", "-b:a", "96k", "-shortest", *tag, *end], capture_output=True, check=False)
        track.unlink(missing_ok=True)
    if done is None or done.returncode != 0:
        subprocess.run([_ffmpeg(), "-v", "error", "-y", "-i", str(video), "-c", "copy", *tag, *end],
                       check=True, capture_output=True)
    video.unlink(missing_ok=True)


def read_assembly(video: str | Path) -> dict | None:
    """Rapport d'assemblage rangé dans une vidéo par finish_video, ou None."""
    ffprobe = shutil.which("ffprobe") or "ffprobe"
    try:
        out = subprocess.run([ffprobe, "-v", "error", "-show_entries", "format_tags=comment", "-of", "json", str(video)],
                             capture_output=True, text=True, check=False).stdout
        comment = json.loads(out or "{}").get("format", {}).get("tags", {}).get("comment", "")
        return json.loads(comment[len(TAG):]) if comment.startswith(TAG) else None
    except (OSError, ValueError):
        return None


def stitch_views(videos: list[Source], target: Path, *, fps: float = 25.0, work_h: int = 1080,
                 max_width: int = 3840, samples: int = 6, discard: bool = False) -> dict:
    """Chaîne de production : calage, calibration, rendu avec le son ; renvoie le rapport.

    `discard` : efface les vidéos des autres téléphones dès le rendu fini (disque limité)."""
    rig = calibrate_views(videos, work_h=work_h, samples=samples)
    silent = target.with_name("assemblage-muet.mp4")
    pano = render_views(videos, rig, silent, fps=fps, max_width=max_width)
    if pano["frames"] < fps:
        raise ValueError("L'assemblage n'a produit aucune image : une des vidéos est illisible.")
    if discard:
        for video in videos[1:]:
            for path in [c.path for c in video.clips] if isinstance(video, Timeline) else [Path(video)]:
                path.unlink(missing_ok=True)
    report = {
        "mode": "three_phones" if len(videos) == 3 else "two_phones",
        "views": len(videos),
        "panorama": pano,
        "pano_model": {k: round(v, 5) for k, v in rig.pano_model().items()},
        "sync": {"offset_s": round(rig.offset_s, 3), "offsets_s": [round(o, 3) for o in rig.offsets_s],
                 "confidence": round(rig.sync_confidence, 2), "origin": rig.sync_origin, "source": "auto"},
        "rig": {"order": rig.order, "inliers": rig.inliers, "confidence": round(rig.confidence, 2)},
    }
    finish_video(silent, videos[0], max(0.0, *(-off for off in rig.offsets_s)), target, report)
    return report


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
