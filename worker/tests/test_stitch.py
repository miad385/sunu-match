"""Mode 2 téléphones : synchro audio, calibration, panoramique et caméra de suivi."""
from __future__ import annotations

import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest

cv2 = pytest.importorskip("cv2")

from eav import stitch

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg absent")


def _clicks(rate: int, dur: float, times: list[float], seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 200, int(rate * dur))
    for t in times:
        i = int(t * rate)
        x[i:i + 400] += rng.normal(0, 9000, min(400, x.size - i))
    return x.astype(np.float32)


def test_audio_offset_retrouve_le_decalage_et_sa_confiance():
    rate = 8000
    events = [0.7, 1.9, 2.4, 4.1, 5.5, 7.2]
    a = _clicks(rate, 9.0, events, 1)
    b = _clicks(rate, 9.0, [t + 0.734 for t in events], 2)
    off, conf = stitch.audio_offset(a, b, rate)
    assert off == pytest.approx(0.734, abs=0.01)
    assert conf > 0.3
    off2, _ = stitch.audio_offset(b, a, rate)
    assert off2 == pytest.approx(-0.734, abs=0.01)


def test_audio_offset_sans_son_renvoie_zero_et_confiance_nulle():
    assert stitch.audio_offset(np.zeros(10), np.zeros(10)) == (0.0, 0.0)


def test_follow_path_reste_dans_l_image_et_borne_la_vitesse():
    fps, view_w, pano_w = 30.0, 1000.0, 3000.0
    target = np.r_[np.full(60, 500.0), np.full(60, 2600.0), np.full(30, np.nan)]
    path = stitch.follow_path(target, np.ones(target.size), fps, view_w, pano_w, max_speed=0.35)
    assert path.min() >= view_w / 2 - 1e-6 and path.max() <= pano_w - view_w / 2 + 1e-6
    assert np.abs(np.diff(path)).max() <= 0.35 * view_w / fps + 1e-6
    assert path[100] > path[30]  # elle part bien vers la nouvelle zone d'action


def _texture(w: int, h: int) -> np.ndarray:
    """Décor riche en détails (comme des tribunes, panneaux, marquages)."""
    rng = np.random.default_rng(7)
    img = np.full((h, w, 3), 90, np.uint8)
    for _ in range(900):
        x, y = int(rng.integers(0, w)), int(rng.integers(0, h))
        c = tuple(int(v) for v in rng.integers(0, 255, 3))
        if rng.random() < 0.5:
            cv2.circle(img, (x, y), int(rng.integers(4, 22)), c, -1)
        else:
            cv2.rectangle(img, (x, y), (x + int(rng.integers(6, 40)), y + int(rng.integers(6, 40))), c, -1)
    return cv2.GaussianBlur(img, (3, 3), 0)


def _write_cam(path: Path, scene: np.ndarray, x0: int, w: int, start: float, dur: float, fps: int,
               clicks: list[float], gain: float) -> None:
    h = scene.shape[0]
    tmp_v = path.with_suffix(".v.mp4")
    wr = cv2.VideoWriter(str(tmp_v), cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
    for i in range(int(dur * fps)):
        t = start + i / fps
        f = scene.copy()
        bx = int(200 + 140 * t)  # un « joueur » qui traverse le terrain
        cv2.rectangle(f, (bx, h // 2), (bx + 30, h // 2 + 60), (255, 255, 255), -1)
        crop = np.clip(f[:, x0:x0 + w].astype(np.float32) * gain, 0, 255).astype(np.uint8)
        wr.write(crop)
    wr.release()
    rate = 8000
    audio = _clicks(rate, dur, [c - start for c in clicks if c - start > 0.05], 3)
    wav = path.with_suffix(".wav")
    with wave.open(str(wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(np.clip(audio, -32000, 32000).astype(np.int16).tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp_v), "-i", str(wav), "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path)], check=True)


@needs_ffmpeg
def test_deux_videos_decalees_donnent_un_panoramique_et_un_suivi(tmp_path: Path):
    scene = _texture(1600, 480)
    clicks = [0.8, 1.6, 2.3, 3.1, 3.9, 4.6, 5.4]
    # Caméra A (droite, démarre 0,5 s plus tard, plus sombre) ; caméra B (gauche).
    a, b = tmp_path / "a.mp4", tmp_path / "b.mp4"
    _write_cam(a, scene, 700, 900, start=0.5, dur=5.5, fps=30, clicks=clicks, gain=0.85)
    _write_cam(b, scene, 0, 900, start=0.0, dur=6.0, fps=30, clicks=clicks, gain=1.0)

    rig = stitch.calibrate(a, b, work_h=480, samples=3)
    assert rig.order == [1, 0]  # B est bien reconnue comme la vue de gauche
    assert rig.offset_s == pytest.approx(0.5, abs=0.05)  # A a démarré 0,5 s après B
    assert rig.inliers >= 40
    ga, gb = rig.gains  # dans l'ordre gauche, droite : la droite (A, plus sombre) est éclaircie
    assert np.mean(gb) > np.mean(ga)

    rep = stitch.render_panorama(a, b, rig, tmp_path / "pano.mp4", fps=30)
    assert rep["frames"] >= 140
    assert rep["width"] > 1300  # plus large que chaque téléphone (900 px)

    fol = stitch.render_follow(tmp_path / "pano.mp4", tmp_path / "suivi.mp4", out_size=(640, 360))
    assert fol["frames"] == rep["frames"]
    path = np.array(fol["path"])
    assert path[-1] > path[0]  # la caméra suit le joueur vers la droite


def test_compose_rapide_identique_au_melange_de_reference():
    scene = _texture(1400, 400)
    left, right = scene[:, :800].copy(), scene[:, 600:].copy()
    st = cv2.Stitcher_create(cv2.Stitcher_PANORAMA)
    st.setRegistrationResol(-1)
    assert st.estimateTransform([left, right]) == cv2.Stitcher_OK
    cams = st.cameras()
    sizes = [[800, 400], [800, 400]]
    rig = stitch.Rig(order=[0, 1], offsets_s=[0.0, 0.0], sync_confidence=1.0, work_size=sizes,
                     focal=[float(c.focal) for c in cams], K=[c.K().astype(np.float32).tolist() for c in cams],
                     R=[c.R.astype(np.float32).tolist() for c in cams], scale=float(np.median([c.focal for c in cams])),
                     canvas=[0, 0, 0, 0], crop=[0, 0, 0, 0], gains=[[1.1, 1.0, 0.95], [0.9, 1.0, 1.05]])
    warper = cv2.PyRotationWarper("cylindrical", rig.scale)
    rois = [warper.warpRoi((800, 400), np.float32(K), np.float32(R)) for K, R in zip(rig.K, rig.R)]
    x0, y0 = min(r[0] for r in rois), min(r[1] for r in rois)
    rig.canvas = [x0, y0, max(r[0] + r[2] for r in rois) - x0, max(r[1] + r[3] for r in rois) - y0]
    comp = stitch.Compositor(rig)
    warped, masks = comp.warp_all([left, right])
    rig.seams = [stitch._seam(warped, masks, rig.gains)]
    rig.crop = stitch._valid_crop(masks)
    comp = stitch.Compositor(rig)
    fast = comp.compose(left, right).astype(np.float32)
    wa, wb = [w[comp.crop].astype(np.float32) for w in comp.warp_all([left, right])[0]]
    ref = wa * np.float32(rig.gains[0]) + (wb * np.float32(rig.gains[1]) - wa * np.float32(rig.gains[0])) * comp.weights[0][comp.crop][..., None]
    assert np.abs(fast - np.clip(ref, 0, 255)).mean() < 2.0


@needs_ffmpeg
def test_handler_runpod_assemble_puis_analyse_le_panoramique(tmp_path: Path, monkeypatch):
    """Contrat RunPod : source_url_b déclenche l'assemblage, l'analyse voit une caméra fixe."""
    import json as _json

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / "runpod"))
    monkeypatch.setenv("SUNU_R2_HOST", "acct.r2.cloudflarestorage.com")
    import handler

    scene = _texture(1600, 480)
    clicks = [0.8, 1.6, 2.3, 3.1, 3.9, 4.6, 5.4]
    a, b = tmp_path / "a.mp4", tmp_path / "b.mp4"
    _write_cam(a, scene, 700, 900, start=0.5, dur=5.5, fps=30, clicks=clicks, gain=0.85)
    _write_cam(b, scene, 0, 900, start=0.0, dur=6.0, fps=30, clicks=clicks, gain=1.0)
    files = {"https://acct.r2.cloudflarestorage.com/in/a.mp4?X-Amz-Signature=x": a,
             "https://acct.r2.cloudflarestorage.com/in/b.mp4?X-Amz-Signature=x": b}

    def fake_download(client, url, target, limit):
        shutil.copyfile(files[url], target)
        return target.stat().st_size

    seen = {}

    def fake_analyze(source, output, options, **_kwargs):
        seen["camera"] = options.get("camera")
        seen["width"] = stitch.probe(source)["width"]
        output.mkdir(parents=True, exist_ok=True)
        for name in ("tracks.parquet", "detections.parquet", "web-results.zip"):
            (output / name).write_bytes(b"x")
        (output / "summary.json").write_text("{}", encoding="utf-8")
        return {"ok": True}

    uploads = {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def put(self, url, content, headers):
            uploads[url.split("/")[-1].split("?")[0]] = b"".join(content)

            class R:
                def raise_for_status(self):
                    return None
            return R()

    monkeypatch.setattr(handler, "_download", fake_download)
    monkeypatch.setattr(handler, "analyze", fake_analyze)
    monkeypatch.setattr(handler.httpx, "Client", FakeClient)
    put = {n: f"https://acct.r2.cloudflarestorage.com/out/{n}?X-Amz-Signature=y"
           for n in ("summary.json", "tracks.parquet", "detections.parquet", "web-results.zip", "panorama.mp4")}
    res = handler.handler({"input": {
        "version": 1, "source_url": next(iter(files)), "source_url_b": list(files)[1],
        "put_urls": put, "options": {"web_results": True, "camera": "moving", "stitch_fps": 30},
    }})
    assert "error" not in res, res
    assert seen["camera"] == "fixed" and seen["width"] > 1300
    assert set(res["artifacts"]) >= {"panorama.mp4", "summary.json"}
    assert len(uploads["panorama.mp4"]) > 10_000
    summary = _json.loads(uploads["summary.json"])
    assert summary["stitch"]["sync"]["offset_s"] == pytest.approx(0.5, abs=0.05)
