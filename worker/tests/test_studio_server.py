"""Serveur local du studio (C10) : 127.0.0.1 seulement, lecture par morceaux,
API de configuration. Aucun accès réseau extérieur."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import pytest

from eav.studio.server import HOST, STATIC, StudioState, preview_segments, serve, validate_studio_config

VENUE = {"length_m": 105.5, "width_m": 67.5, "marking_template": "full_11",
         "pitch_polygon_m": [[33.75, 52.75], [67.5, 52.75], [67.5, 105.5], [33.75, 105.5]]}


def _video(path: Path, w: int = 320, h: int = 180, n: int = 10) -> None:
    out = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), 10, (w, h))
    for i in range(n):
        out.write(np.full((h, w, 3), 20 * i, dtype=np.uint8))
    out.release()


@pytest.fixture()
def studio(tmp_path: Path):
    proxy = tmp_path / "proxy.mp4"
    _video(proxy)
    (tmp_path / "data.bin").write_bytes(bytes(range(256)) * 4)
    state = StudioState(tmp_path, proxy, {"width": 320, "height": 180, "fps": 10.0,
                                          "duration_ms": 1000}, VENUE)
    httpd = serve(state)
    yield state, f"http://{HOST}:{httpd.server_address[1]}"
    httpd.shutdown()


def _get(url: str, headers: dict | None = None):
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=5)


def _post(url: str, body: dict):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    return urllib.request.urlopen(req, timeout=5)


def test_ecoute_seulement_en_local(studio):
    _, base = studio
    assert base.startswith("http://127.0.0.1:")


def test_setup_et_repere_nommes(studio):
    _, base = studio
    data = json.loads(_get(base + "/api/setup").read())
    assert data["width"] == 320
    assert data["landmark_names"]["center"] == [33.75, 52.75]
    assert "pitch_corner_1" in data["landmark_names"]


def test_lecture_par_morceaux(studio):
    _, base = studio
    r = _get(base + "/data.bin", {"Range": "bytes=10-19"})
    assert r.status == 206
    assert r.headers["Content-Range"] == "bytes 10-19/1024"
    assert r.read() == bytes(range(10, 20))
    with pytest.raises(urllib.error.HTTPError) as err:
        _get(base + "/data.bin", {"Range": "bytes=5000-"})
    assert err.value.code == 416


def test_pas_de_sortie_du_dossier(studio):
    _, base = studio
    with pytest.raises(urllib.error.HTTPError) as err:
        _get(base + "/../../etc/passwd")
    assert err.value.code == 404


def test_pages_statiques_et_image(studio):
    _, base = studio
    assert b"Configuration du match" in _get(base + "/setup.html").read()
    jpg = _get(base + "/api/frame.jpg?t_ms=300").read()
    assert jpg[:2] == b"\xff\xd8"


def test_config_debloque_l_analyse(studio):
    state, base = studio
    body = {"capture_profile": "fixed_wide", "venue": VENUE, "landmarks": []}
    assert json.loads(_post(base + "/api/config", body).read())["ok"] is True
    assert state.config_ready.is_set() and state.phase == "analysing"
    assert (state.out_dir / "configuration.json").is_file()
    with pytest.raises(urllib.error.HTTPError) as err:
        _post(base + "/api/config", body)
    assert err.value.code == 409


def test_echec_d_ecriture_ne_bloque_pas_un_nouvel_essai(studio, monkeypatch):
    state, base = studio
    body = {"capture_profile": "fixed_wide", "venue": VENUE, "landmarks": []}

    def disk_full(*_args):
        raise OSError("disque indisponible")

    with monkeypatch.context() as patch:
        patch.setattr("eav.studio.server.save_json", disk_full)
        with pytest.raises(urllib.error.HTTPError) as err:
            _post(base + "/api/config", body)
        assert err.value.code == 500
    assert state.phase == "setup" and not state.config_ready.is_set()
    assert _post(base + "/api/config", body).status == 200


def test_brouillon_retrouve_les_reperes_apres_redemarrage(studio):
    state, base = studio
    draft = {"step": 3, "landmarks": [{"name": "center", "frame": 0}, {"name": "center", "frame": 8}]}
    assert _post(base + "/api/draft", draft).status == 200
    restored = StudioState(state.out_dir, state.proxy, state.info, VENUE)
    assert restored.draft == draft
    assert json.loads(_get(base + "/api/setup").read())["draft"] == draft
    with pytest.raises(urllib.error.HTTPError) as err:
        _get(base + "/brouillon.json")
    assert err.value.code == 404


def test_equipes_avant_et_apres_analyse(studio):
    state, base = studio
    with pytest.raises(urllib.error.HTTPError):
        _post(base + "/api/teams", {"3": "A"})
    got: list[dict] = []
    state.on_teams = got.append
    _post(base + "/api/teams", {"3": "A", "4": "pirate"})
    assert got == [{3: "A"}]


def test_apercu_projete_les_lignes():
    """Repères exacts d'une homographie connue : écart quasi nul, lignes rendues."""
    from eav.calibration import VenueMap, landmark_points

    names = landmark_points(VenueMap.from_json(VENUE))
    pick = ["pitch_corner_1", "pitch_corner_2", "pitch_corner_3", "pitch_corner_4"]
    lms = [{"image": [names[k][0] * 4, names[k][1] * 3], "ground": list(names[k])} for k in pick]
    out = preview_segments(VENUE, lms, 1280, 720)
    assert out["ok"] and out["error_px"] < 1.0
    assert len(out["segments"]) > 5 and len(out["zone"]) == 4
    assert preview_segments(VENUE, lms[:2], 1280, 720)["ok"] is False


def test_fichiers_statiques_presents():
    for name in ("setup.html", "player.html", "rapport.html", "studio.css", "studio-common.js"):
        assert (STATIC / name).is_file(), name


def test_preflight_controle_le_recalage_sur_courtes_fenetres(studio):
    from eav.calibration import VenueMap, landmark_points

    _, base = studio
    names = landmark_points(VenueMap.from_json(VENUE))
    pick = ["pitch_corner_1", "pitch_corner_2", "pitch_corner_3", "pitch_corner_4"]
    lms = [{"frame": 0, "name": k, "image": [names[k][0] * 4, names[k][1] * 3], "ground": list(names[k])}
           for k in pick]
    res = json.loads(_post(base + "/api/preflight", {
        "capture_profile": "fixed_wide", "venue": VENUE,
        "calibration_mode": "manual", "landmarks": lms,
    }).read())
    assert res["anchors"] == 1 and len(res["windows"]) == 1
    win = res["windows"][0]
    assert win["frames"] >= 1 and win["calibrated"] <= win["frames"]

    with pytest.raises(urllib.error.HTTPError) as err:
        _post(base + "/api/preflight", {
            "capture_profile": "fixed_wide", "venue": VENUE,
            "calibration_mode": "indicative", "landmarks": [],
        })
    assert err.value.code == 400


def test_apercu_bascule_en_homographie_si_poste_incompatible(studio):
    """Un poste de caméra incohérent avec >= 4 repères bascule proprement
    en homographie et retire le poste obsolète lors de la validation."""
    from eav.calibration import VenueMap, landmark_points

    state, _ = studio
    names = landmark_points(VenueMap.from_json(VENUE))
    pick = ["pitch_corner_1", "pitch_corner_2", "pitch_corner_3", "pitch_corner_4"]
    lms = [{"frame": 0, "name": k, "image": [names[k][0] * 4, names[k][1] * 3], "ground": list(names[k])}
           for k in pick]
    venue_bad_spot = {**VENUE, "spot": {"x_m": 67.5, "y_m": 52.75, "height_m": 20.0}}
    out = preview_segments(venue_bad_spot, lms, 1280, 720)
    assert out["ok"] and out["used_homography"] is True and out["error_px"] < 1.0

    state.info = {"width": 1280, "height": 720, "fps": 25.0, "duration_ms": 1000}
    body = {
        "capture_profile": "fixed_wide",
        "venue": dict(venue_bad_spot),
        "calibration_mode": "manual",
        "landmarks": lms,
    }
    validate_studio_config(state, body)
    assert "spot" not in body["venue"]


def test_page_setup_contient_battement_status(studio):
    """setup.html en mode bureau maintient la session active via /api/status."""
    state, base = studio
    state.desktop = True
    state.home_url = "http://127.0.0.1:1/home"
    html = _get(base + "/setup.html").read().decode("utf-8")
    assert "/api/status" in html
    assert "recalage par homographie" in html
    assert 'value="panoramic"' in html


def test_apercu_panoramique_subdivise_les_courbes_et_followcam(studio):
    """Un aperçu panoramique renvoie des segments courbes subdivisés, et followcam lisse le cadre."""
    from eav.calibration import VenueMap, landmark_points
    from eav.studio.followcam import smooth_camera_centers

    names = landmark_points(VenueMap.from_json(VENUE))
    pick = ["pitch_corner_1", "pitch_corner_2", "pitch_corner_3", "pitch_corner_4"]
    lms = [{"frame": 0, "name": k, "image": [names[k][0] * 12, names[k][1] * 3], "ground": list(names[k])}
           for k in pick]
    out = preview_segments(VENUE, lms, 2560, 720, capture_profile="panoramic")
    assert out["ok"] and out["panoramic"] is True
    assert len(out["segments"]) > 40  # segments subdivisés en courbes

    tl = [{"f": i * 5, "ball": [200 + i * 20, 300, 210 + i * 20, 310]} for i in range(10)]
    centers = smooth_camera_centers(tl, total_frames=50, src_w=2560, src_h=720, fps=25.0)
    assert centers.shape == (50, 2)
    assert centers[-1, 0] > centers[0, 0]

    # Sur un trou d'occlusion de 1,5 s (frames 0..45) entre x=400 et x=460, le ballon reste ancré à ~400..460
    gap_tl = [
        {"f": 0, "ball": [395, 300, 405, 310], "boxes": [[1, 1800, 200, 1840, 300, "A"]]},
        {"f": 38, "ball": [455, 300, 465, 310], "boxes": [[1, 1800, 200, 1840, 300, "A"]]},
    ]
    anchored = smooth_camera_centers(gap_tl, total_frames=50, src_w=2560, src_h=720, fps=25.0)
    assert anchored[20, 0] < 700.0  # ne saute pas vers x=1800 malgré un joueur loin du ballon



def test_pause_reprise_et_engine_runpod(studio):
    """Pause / reprise bascule l'état et le moteur RunPod reste accepté sans lien externe."""
    state, base = studio
    state.phase = "analysing"

    res = json.loads(_post(base + "/api/pause", {}).read())
    assert res["ok"] and res["paused"] is True
    assert not state.pause_event.is_set()
    assert json.loads(_get(base + "/api/status").read())["paused"] is True

    res2 = json.loads(_post(base + "/api/resume", {}).read())
    assert res2["ok"] and res2["paused"] is False
    assert state.pause_event.is_set()
    assert json.loads(_get(base + "/api/status").read())["paused"] is False

    body = {
        "engine": "runpod",
        "capture_profile": "fixed_wide",
        "format": "11x11",
        "venue": VENUE,
        "calibration_mode": "indicative",
        "landmarks": [],
    }
    validate_studio_config(state, body)
    assert body["engine"] == "runpod"
