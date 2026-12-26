"""Mode 3 téléphones et capture par segments : de l'enregistrement à la position au sol."""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest

cv2 = pytest.importorskip("cv2")

from eav import stitch
from eav.calibration import landmark_reproj_error_px, panoramic_known, prefer_projection_for_landmarks
from eav.timeline import Clip, Timeline, build_timeline, join_clips

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg absent")

LENGTH, WIDTH = 40.0, 20.0           # terrain de foot à 5
MAST = np.array([20.0, -1.0, 3.0])   # au milieu, à 1 m de la touche (grillage), 3 m de haut
SIZE = (640, 360)
CORNERS = [(0.0, 0.0), (40.0, 0.0), (40.0, 20.0), (0.0, 20.0), (20.0, 20.0), (20.0, 0.0)]


def _camera(yaw_deg: float, tilt_deg: float, hfov_deg: float) -> tuple[np.ndarray, np.ndarray]:
    """Focale et rotation (monde → caméra) d'un téléphone en paysage, face au terrain."""
    yaw, tilt = math.radians(yaw_deg), math.radians(tilt_deg)
    forward = np.array([math.sin(yaw) * math.cos(tilt), math.cos(yaw) * math.cos(tilt), -math.sin(tilt)])
    right = np.array([math.cos(yaw), -math.sin(yaw), 0.0])
    f = SIZE[0] / 2 / math.tan(math.radians(hfov_deg / 2))
    k = np.array([[f, 0, SIZE[0] / 2], [0, f, SIZE[1] / 2], [0, 0, 1.0]])
    return k, np.stack([right, np.cross(forward, right), forward])


def _scene() -> tuple[np.ndarray, np.ndarray]:
    """Pelouse et décor de fond riches en détails (textures en px, 24 px par mètre au sol)."""
    rng = np.random.default_rng(3)

    def noise(h: int, w: int, base: tuple[int, int, int], count: int) -> np.ndarray:
        img = np.full((h, w, 3), base, np.uint8)
        for _ in range(count):
            x, y, r = int(rng.integers(0, w)), int(rng.integers(0, h)), int(rng.integers(3, 16))
            colour = tuple(int(v) for v in np.clip(np.array(base) + rng.integers(-60, 90, 3), 0, 255))
            cv2.rectangle(img, (x, y), (x + r, y + int(rng.integers(3, 16))), colour, -1)
        return img

    ground = noise(24 * 34, 24 * 64, (60, 120, 60), 9000)
    for (x0, y0), (x1, y1) in (((0, 0), (40, 0)), ((40, 0), (40, 20)), ((40, 20), (0, 20)), ((0, 20), (0, 0)),
                               ((20, 0), (20, 20))):
        cv2.line(ground, (24 * (x0 + 12), 24 * (y0 + 4)), (24 * (x1 + 12), 24 * (y1 + 4)), (245, 245, 245), 3)
    wall = noise(700, 5000, (110, 100, 90), 9000)
    return ground, wall


def _view(k: np.ndarray, r: np.ndarray, ground: np.ndarray, wall: np.ndarray) -> np.ndarray:
    """Image vue par un téléphone : sol plat, puis décor cylindrique au-delà."""
    u, v = np.meshgrid(np.arange(SIZE[0]), np.arange(SIZE[1]))
    rays = np.stack([(u - k[0, 2]) / k[0, 0], (v - k[1, 2]) / k[1, 1], np.ones_like(u, float)], -1) @ r
    with np.errstate(divide="ignore", invalid="ignore"):
        d = np.where(rays[..., 2] < -1e-6, -MAST[2] / rays[..., 2], np.inf)
        gx, gy = MAST[0] + d * rays[..., 0], MAST[1] + d * rays[..., 1]
    on_ground = np.isfinite(d) & (gx > -11.5) & (gx < 51) & (gy > -3.5) & (gy < 29)
    img = cv2.remap(ground, np.float32(np.where(on_ground, (gx + 12) * 24, -1)),
                    np.float32(np.where(on_ground, (gy + 4) * 24, -1)), cv2.INTER_LINEAR)
    angle = np.arctan2(rays[..., 0], rays[..., 1])
    lift = rays[..., 2] / np.hypot(rays[..., 0], rays[..., 1])
    back = cv2.remap(wall, np.float32((angle + math.pi) / (2 * math.pi) * 4999), np.float32(350 - lift * 400),
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    return np.where(on_ground[..., None], img, back)


def _film(path: Path, image: np.ndarray, start: float, dur: float, clicks: list[float], fps: int = 10,
          seed: int = 0) -> None:
    """Vidéo fixe avec un son d'ambiance commun, filmée de `start` à `start + dur`."""
    rng = np.random.default_rng(seed)
    rate = 16000
    sound = rng.normal(0, 150, int(rate * dur))
    for i, click in enumerate(clicks):
        at = int((click - start) * rate)
        if 0 <= at < sound.size - 800:
            sound[at:at + 800] += np.random.default_rng(100 + i).normal(0, 9000, 800)
    png, wav = path.with_suffix(".png"), path.with_suffix(".wav")
    cv2.imwrite(str(png), image)
    with wave.open(str(wav), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(np.clip(sound, -32000, 32000).astype(np.int16).tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", str(fps), "-i", str(png), "-i", str(wav),
                    "-t", f"{dur}", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", str(path)], check=True)


@pytest.fixture(scope="module")
def views():
    ground, wall = _scene()
    cams = [_camera(yaw, 24.0, 84.0) for yaw in (-50.0, 0.0, 50.0)]
    return cams, [_view(k, r, ground, wall) for k, r in cams]


@needs_ffmpeg
def test_trois_telephones_donnent_une_vue_et_des_positions_au_sol_justes(tmp_path: Path, views):
    """Vues données dans le désordre, départs décalés : ordre, calage et mètres sont retrouvés."""
    cams, images = views
    clicks = [1.3, 2.1, 3.4, 4.2, 5.9, 6.6]
    paths = [tmp_path / f"{n}.mp4" for n in ("centre", "droite", "gauche")]
    for path, view, start, seed in zip(paths, (1, 2, 0), (0.0, 0.4, 0.7), (1, 2, 3)):
        _film(path, images[view], start, 7.5, clicks, seed=seed)
    target = tmp_path / "panorama.mp4"
    report = stitch.stitch_views(paths, target, fps=10, work_h=360)
    assert report["views"] == 3 and report["mode"] == "three_phones"
    assert report["rig"]["order"] == [2, 0, 1]
    assert report["sync"]["offsets_s"] == pytest.approx([0.0, -0.4, -0.7], abs=0.06)
    assert stitch.read_assembly(target)["pano_model"] == report["pano_model"]

    # Position exacte d'un point du terrain dans la vue : visée réelle → cylindre de l'assemblage.
    rig = stitch.calibrate_views(paths, work_h=360, samples=2)
    info = stitch.probe(target)
    w, h = info["width"], info["height"]

    def where(x: float, y: float) -> list[float] | None:
        for slot in (1, 0, 2):
            k, r = cams[slot]
            c = r @ (np.array([x, y, 0.0]) - MAST)
            if c[2] <= 0:
                continue
            px = k @ (c / c[2])
            if not (2 < px[0] < SIZE[0] - 2 and 2 < px[1] < SIZE[1] - 2):
                continue
            ray = np.array(rig.R[slot]) @ np.linalg.inv(np.array(rig.K[slot])) @ px
            u = rig.scale * math.atan2(ray[0], ray[2]) - rig.canvas[0] - rig.crop[0]
            v = rig.scale * ray[1] / math.hypot(ray[0], ray[2]) - rig.canvas[1] - rig.crop[1]
            return [u * w / rig.crop[2], v * h / rig.crop[3]]
        return None

    marks = [{"image": p, "ground": list(g)} for g in CORNERS if (p := where(*g)) is not None]
    assert len(marks) >= 5  # les coins proches, au pied du grillage, sont bien filmés
    projection, _ = prefer_projection_for_landmarks(marks, spot=None, width=w, height=h,
                                                    pano_model=report["pano_model"])
    errors = []
    for x in (3.0, 10.0, 20.0, 30.0, 37.0):
        for y in (2.0, 10.0, 18.0):
            p = where(x, y)
            if p is not None:
                errors.append(float(np.hypot(*(projection.image_to_ground(np.array([p]))[0] - [x, y]))))
    assert len(errors) >= 13
    assert np.median(errors) < 0.1 and max(errors) < 0.3, errors


def test_projection_exacte_au_dela_de_90_degres():
    """Les coins proches, vus derrière le plan du mât, gardent leur vraie position."""
    w, h, f, cy = 3000, 1200, 850.0, -60.0
    ground = np.array([(0, 0), (40, 0), (40, 20), (0, 20), (-0.5, -2.5), (40.5, -2.5)], float)
    rays = np.column_stack([ground[:, 0] - MAST[0], np.full(len(ground), MAST[2]), ground[:, 1] - MAST[1]])
    reach = np.hypot(rays[:, 0], rays[:, 2])
    px = np.column_stack([w / 2 + f * np.arctan2(rays[:, 0], rays[:, 2]), cy + f * rays[:, 1] / reach])
    marks = [{"image": p.tolist(), "ground": g.tolist()} for p, g in zip(px[:4], ground[:4])]
    fitted = panoramic_known(marks, w, h, f, cy)
    assert fitted is not None and landmark_reproj_error_px(fitted, marks) < 0.01
    assert fitted.image_to_ground(px) == pytest.approx(ground, abs=0.01)
    assert fitted.ground_to_image(ground) == pytest.approx(px, abs=0.01)


@needs_ffmpeg
def test_segments_places_a_leur_heure_sans_derive(tmp_path: Path):
    """Un trou entre deux segments reste un trou : l'image n correspond toujours à n / fps."""
    rows = []
    for i, (start, dur, level) in enumerate(((0.0, 2.0, 40), (2.3, 2.0, 120), (4.7, 2.0, 200))):
        path = tmp_path / f"s{i}.mp4"
        _film(path, np.full((180, 320, 3), level, np.uint8), start, dur, [1.0, 3.0, 5.5])
        rows.append((path, 1_000_000 + start * 1000, dur * 1000))
    line = build_timeline(rows[::-1], lambda p: stitch.probe(p)["duration"])
    assert line.epoch_ms == 1_000_000
    assert [c.start for c in line.clips] == pytest.approx([0.0, 2.3, 4.7], abs=0.05)
    reader = stitch.FrameReader(line, 0.0, (320, 180), 10)
    levels = []
    while (frame := reader.read()) is not None:
        levels.append(float(frame.mean()))
    reader.close()
    assert len(levels) == pytest.approx(67, abs=2)
    assert levels[21] == pytest.approx(40, abs=6)    # trou : dernière image tenue
    assert levels[26] == pytest.approx(120, abs=6)
    assert levels[50] == pytest.approx(200, abs=6)
    sound = np.abs(stitch.read_audio(line, 8000))
    for at in (1.0, 3.0, 5.5):
        assert sound[int((at - 0.05) * 8000):int((at + 0.1) * 8000)].max() > 3000

    # Un segment dont le son est écrit avant l'image, comme le fait parfois Chrome.
    swapped = tmp_path / "s1-inverse.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(rows[1][0]), "-map", "0:a", "-map", "0:v", "-c", "copy",
                    str(swapped)], check=True)
    swapped.replace(rows[1][0])
    joined = tmp_path / "match.mp4"
    join_clips(line, joined, "ffmpeg")
    assert stitch.probe(joined)["duration"] == pytest.approx(6.7, abs=0.2)
    middle = stitch.grab_frame(joined, 3.5, (320, 180))
    assert middle is not None and float(middle.mean()) == pytest.approx(120, abs=6)


def test_horloge_commune_cale_les_videos_meme_sans_son(monkeypatch):
    monkeypatch.setattr(stitch, "read_audio", lambda *a, **k: np.zeros(0, np.float32))
    a = Timeline((Clip(Path("a"), 0.0, 60.0),), 10_000.0)
    b = Timeline((Clip(Path("b"), 0.0, 60.0),), 10_800.0)
    offsets, confidence, origin = stitch.sync_sources([a, b])
    assert offsets == pytest.approx([0.0, -0.8])
    assert origin[1] == "horloge" and confidence[1] >= 0.5


@needs_ffmpeg
def test_handler_reunit_trois_telephones_sans_lancer_l_analyse(tmp_path: Path, views, monkeypatch):
    monkeypatch.setenv("SUNU_R2_HOST", "abc.r2.cloudflarestorage.com")
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    import handler

    def signed(name: str) -> str:
        return f"https://abc.r2.cloudflarestorage.com/b/{name}?X-Amz-Signature=x"

    _, images = views
    payload_views = []
    for slot, image in enumerate(images):
        segments = []
        for i in range(2):
            name = f"t{slot}-{i}.mp4"
            _film(tmp_path / name, image, i * 3.1, 3.0, [0.9, 2.2, 4.0, 5.1], seed=slot * 10 + i)
            segments.append({"url": signed(name), "start_ms": 5_000_000 + i * 3100, "duration_ms": 3000})
        payload_views.append({"clock": True, "segments": segments})

    def fake_download(client, url, target, limit):
        shutil.copy(tmp_path / url.split("/")[-1].split("?")[0], target)
        return target.stat().st_size

    sent = {}
    monkeypatch.setattr(handler, "_download", fake_download)
    monkeypatch.setattr(handler, "_put_file", lambda client, url, path: sent.update({path.name: path.stat().st_size}))
    monkeypatch.setattr(handler, "analyze", lambda *a, **k: pytest.fail("l'analyse ne doit pas partir"))
    result = handler.handler({"input": {
        "version": 1, "views": payload_views, "put_urls": {"panorama.mp4": signed("panorama.mp4")},
        "options": {"web_results": True, "stitch_fps": 10},
    }})
    assert result.get("prepared") is True, result
    assert result["stitch"]["views"] == 3
    assert result["stitch"]["sync"]["origin"][1].startswith("horloge")
    assert sent["panorama.mp4"] > 10_000
    json.dumps(result)  # renvoyé tel quel par RunPod


@needs_ffmpeg
def test_handler_joint_les_segments_d_un_seul_telephone(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("SUNU_R2_HOST", "abc.r2.cloudflarestorage.com")
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    import handler

    def signed(name: str) -> str:
        return f"https://abc.r2.cloudflarestorage.com/b/{name}?X-Amz-Signature=x"

    for i in range(3):
        _film(tmp_path / f"s{i}.mp4", np.full((180, 320, 3), 90, np.uint8), i * 2.1, 2.0, [])
    seen, sent = {}, []

    def fake_download(client, url, target, limit):
        shutil.copy(tmp_path / url.split("/")[-1].split("?")[0], target)
        return 1

    def fake_analyze(source, output, options, **_kwargs):
        seen.update(duration=stitch.probe(source)["duration"], name=source.name)
        output.mkdir(parents=True, exist_ok=True)
        for name in ("summary.json", "tracks.parquet", "detections.parquet", "web-results.zip"):
            (output / name).write_text("{}", encoding="utf-8")
        return {}

    monkeypatch.setattr(handler, "_download", fake_download)
    monkeypatch.setattr(handler, "_put_file", lambda client, url, path: sent.append(url.split("/")[-1].split("?")[0]))
    monkeypatch.setattr(handler, "analyze", fake_analyze)
    names = ("summary.json", "tracks.parquet", "detections.parquet", "web-results.zip", "match.mp4")
    result = handler.handler({"input": {
        "version": 1, "put_urls": {n: signed(n) for n in names}, "options": {"web_results": True},
        "views": [{"segments": [{"url": signed(f"s{i}.mp4"), "start_ms": i * 2100, "duration_ms": 2000}
                                for i in range(3)]}],
    }})
    assert "error" not in result, result
    assert seen["name"] == "source" and seen["duration"] == pytest.approx(6.2, abs=0.25)
    assert sent[0] == "match.mp4" and "summary.json" in sent


def test_vues_sans_zone_commune_refusees(views):
    """Deux téléphones qui ne filment rien en commun : refus clair, jamais une vue inventée."""
    from eav.rig_geometry import match_views, solve_rig

    _, images = views
    assert solve_rig(match_views([[images[0], images[2]]]), [SIZE[0]] * 2) is None
