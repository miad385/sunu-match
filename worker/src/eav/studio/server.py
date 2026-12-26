"""Serveur local du studio (C10, D-33) : 127.0.0.1 uniquement.

Il sert les pages et la vidéo du dossier de sortie (avec les requêtes
partielles « Range », sans lesquelles le navigateur ne peut pas avancer dans
une vidéo), et une petite API :

- GET  /api/setup        : dimensions, durée, carte du complexe, repères nommés ;
- GET  /api/frame.jpg    : image du proxy à l'instant ?t_ms= ;
- POST /api/preview      : gabarit projeté pour des repères (aperçu immédiat) ;
- POST /api/config       : configuration validée → l'analyse démarre ;
- GET  /api/status       : étape en cours ;
- POST /api/teams        : corrections d'équipes → statistiques recalculées.

Rien ne sort du PC : aucune requête vers Internet, aucun envoi (D-11).
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import numpy as np

HOST = "127.0.0.1"
STATIC = Path(__file__).parent / "static"
DRAFT_FILE = "brouillon.json"
SOURCE_FILE = "source.json"


def save_json(path: Path, data: dict[str, Any]) -> None:
    """Remplace le document seulement après son écriture complète."""
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporary, path)


class StudioState:
    """État partagé entre le serveur et la boucle principale."""

    def __init__(self, out_dir: Path, proxy: Path, info: dict[str, Any],
                 venue: dict[str, Any] | None) -> None:
        self.out_dir = out_dir
        self.proxy = proxy
        self.info = info
        self.venue = venue
        self.phase = "setup"          # setup | analysing | ready | error
        self.message = "Configuration du match"
        self.config_ready = threading.Event()
        self.config: dict[str, Any] | None = None
        self.on_teams: Callable[[dict[int, str]], None] | None = None
        self.stop = threading.Event()  # fermeture propre (tests, Ctrl+C)
        self.pause_event = threading.Event()
        self.pause_event.set()
        self.paused = False
        self.engine = "local"
        self.lock = threading.Lock()
        self.desktop = False
        self.home_url = '/'
        self.last_activity = 0.0
        self.progress: dict[str, Any] = {}
        self.pitch_proposal: tuple[dict, str, dict] | None = None
        draft_file = out_dir / DRAFT_FILE
        self.draft = json.loads(draft_file.read_text(encoding="utf-8")) if draft_file.is_file() else None
        previous_config = out_dir / "configuration.json"
        self.previous_config = (json.loads(previous_config.read_text(encoding="utf-8"))
                                if self.draft is None and previous_config.is_file() else None)


def frame_jpeg(proxy: Path, t_ms: float, max_width: int = 1280) -> bytes:
    """Image du proxy à l'instant demandé, en JPEG."""
    import cv2

    cap = cv2.VideoCapture(str(proxy))
    try:
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, float(t_ms)))
        ok, frame = cap.read()
    finally:
        cap.release()
    if not ok:
        raise ValueError("image illisible à cet instant")
    if frame.shape[1] > max_width:
        scale = max_width / frame.shape[1]
        frame = cv2.resize(frame, (max_width, int(frame.shape[0] * scale)))
    ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not ok:
        raise ValueError("encodage JPEG impossible")
    return bytes(buf)


def preview_segments(venue: dict[str, Any], landmarks: list[dict[str, Any]],
                     width: int, height: int, *,
                     capture_profile: str | None = None) -> dict[str, Any]:
    """Projette le gabarit des lignes avec la projection choisie (panoramique,
    sténopé ou homographie) : l'utilisateur voit tout de suite si les lignes
    tombent juste, y compris les bords courbes d'une vidéo panoramique."""
    from ..calibration import (
        PanoramicProjection,
        VenueMap,
        marking_segments,
        prefer_projection_for_landmarks,
    )

    vm = VenueMap.from_json(venue)
    need = 3 if vm.spot is not None and capture_profile not in {"overhead", "panoramic"} else 4
    if len(landmarks) < need:
        return {"ok": False, "message": f"Il faut au moins {need} repères."}
    proj, used_homography = prefer_projection_for_landmarks(
        landmarks, spot=vm.spot, width=width, height=height, capture_profile=capture_profile,
    )
    if proj is None:
        return {"ok": False, "message": "Repères incohérents : recommence."}
    steps = 10 if isinstance(proj, PanoramicProjection) else 1
    segs = []
    for x1, y1, x2, y2 in marking_segments(vm):
        pts_m = np.column_stack([np.linspace(x1, x2, steps + 1), np.linspace(y1, y2, steps + 1)])
        pts_px = proj.ground_to_image(pts_m)
        for i in range(steps):
            a, b = pts_px[i], pts_px[i + 1]
            if np.all(np.isfinite(a)) and np.all(np.isfinite(b)):
                segs.append([round(float(v), 1) for v in (*a, *b)])
    zone = []
    if vm.pitch_polygon_m:
        poly = list(vm.pitch_polygon_m)
        for idx in range(len(poly)):
            p0, p1 = poly[idx], poly[(idx + 1) % len(poly)]
            pts_px = proj.ground_to_image(
                np.column_stack([np.linspace(p0[0], p1[0], steps + 1), np.linspace(p0[1], p1[1], steps + 1)])
            )
            for x, y in pts_px[:-1]:
                if np.isfinite(x) and np.isfinite(y):
                    zone.append([round(float(x), 1), round(float(y), 1)])
    est = proj.ground_to_image(np.array([lm["ground"] for lm in landmarks], dtype=np.float64))
    img = np.array([lm["image"] for lm in landmarks], dtype=np.float64)
    err = np.hypot(*(est - img).T)
    if not segs or not np.isfinite(err).all():
        return {"ok": False, "message": "Ces repères ne permettent pas de projeter les lignes."}
    return {"ok": True, "segments": segs, "zone": zone,
            "error_px": round(float(np.median(err)), 1),
            "used_homography": used_homography,
            "panoramic": isinstance(proj, PanoramicProjection)}


def preview_continuity(state: StudioState, body: dict[str, Any]) -> dict[str, Any]:
    """Éprouve le recalage sur trois fenêtres de six secondes au plus, sans GPU."""
    import cv2

    from ..calibration import Calibrator, VenueMap

    info = state.info
    fps = float(info["fps"])
    stride = max(1, round(fps / 5.0))
    landmarks = body["landmarks"]
    anchors = sorted({int(mark["frame"]) for mark in landmarks})
    selected = np.linspace(0, len(anchors) - 1, min(3, len(anchors)), dtype=int)
    last_frame = max(0, round(info["duration_ms"] * fps / 1000) - 1)
    venue = VenueMap.from_json(body["venue"])
    windows = []
    capture = cv2.VideoCapture(str(state.proxy))
    try:
        for selection in selected:
            start = anchors[selection]
            end = min(start + round(6 * fps) - 1, last_frame)
            window_marks = [mark for mark in landmarks if start <= int(mark["frame"]) <= end]
            calibrator = Calibrator(venue, width=info["width"], height=info["height"],
                                    fps=fps, landmarks=window_marks,
                                    capture_profile=body.get("capture_profile"))
            capture.set(cv2.CAP_PROP_POS_FRAMES, start)
            for index in range(start, end + 1):
                if not capture.grab():
                    break
                if (index - start) % stride:
                    continue
                ok, image = capture.retrieve()
                if not ok:
                    break
                calibrator.add_frame(index, image)
            result = calibrator.finish()
            first_lost = next((i for i, frame in result.frames.items() if not frame.calibrated), None)
            windows.append({"start_ms": round(start * 1000 / fps), "frames": len(result.frames),
                            "calibrated": sum(frame.calibrated for frame in result.frames.values()),
                            "first_lost_ms": round(first_lost * 1000 / fps) if first_lost is not None else None})
    finally:
        capture.release()
    return {"anchors": len(anchors), "windows": windows}


def validate_studio_config(state: StudioState, body: dict[str, Any]) -> None:
    """Contrôle les repères manuels et restaure les suggestions du serveur."""
    from .match import validate_configuration

    for landmark in body.get("landmarks") or []:
        landmark.pop("source", None)
    mode = body.get("calibration_mode")
    if mode == "automatic":
        cached = state.pitch_proposal
        if not cached or cached[:2] != (body["venue"], body["capture_profile"]):
            raise ValueError("Relance la reconnaissance après modification du terrain.")
        body["landmarks"] = cached[2]["landmarks"]
        body["venue"].pop("spot", None)
    groups = validate_configuration(body, state.info["duration_ms"])
    used_homography = False
    for series in groups if mode != "automatic" else []:
        preview = preview_segments(body["venue"], series, state.info["width"], state.info["height"],
                                   capture_profile=body.get("capture_profile"))
        if not preview["ok"] or preview["error_px"] >= 15:
            hint = (" Ajoute un quatrième repère." if len(series) == 3 else " Vérifie les repères de cet instant.")
            seconds = round(series[0]["frame"] / state.info["fps"])
            instant = f"{seconds // 60:02d}:{seconds % 60:02d}"
            raise ValueError(f"Le gabarit ne se recale pas à {instant}." + hint)
        used_homography = used_homography or bool(preview.get("used_homography"))
    if used_homography:
        for series in groups:
            if len(series) < 4:
                seconds = round(series[0]["frame"] / state.info["fps"])
                instant = f"{seconds // 60:02d}:{seconds % 60:02d}"
                raise ValueError(f"Le gabarit ne se recale pas à {instant}. Ajoute un quatrième repère.")
        body["venue"].pop("spot", None)


def make_handler(state: StudioState) -> type[BaseHTTPRequestHandler]:
    """Fabrique le gestionnaire de requêtes lié à l'état du studio."""

    class Handler(BaseHTTPRequestHandler):
        server_version = "SunuMatchStudio/1"

        def log_message(self, fmt: str, *args: Any) -> None:  # silence
            return

        # ── réponses ──────────────────────────────────────────────────
        def _json(self, obj: Any, code: int = 200) -> None:
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _body(self) -> Any:
            length = int(self.headers.get("Content-Length") or 0)
            if length > 2_000_000:
                raise ValueError("requête trop grosse")
            return json.loads(self.rfile.read(length) or b"{}")

        def _file(self, path: Path) -> None:
            """Envoie un fichier, avec prise en charge de « Range »."""
            size = path.stat().st_size
            ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
            rng = self.headers.get("Range")
            start, end = 0, size - 1
            m = re.match(r"bytes=(\d*)-(\d*)$", rng or "")
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    end = int(m.group(2)) if m.group(2) else size - 1
                else:
                    start = max(0, size - int(m.group(2)))
                if start >= size or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
                end = min(end, size - 1)
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            else:
                self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            if path.name == "studio-data.js":
                self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            with path.open("rb") as fh:
                fh.seek(start)
                remaining = end - start + 1
                while remaining > 0:
                    chunk = fh.read(min(1 << 20, remaining))
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError):
                        return
                    remaining -= len(chunk)

        def _safe_path(self, rel: str) -> Path | None:
            """Fichier du dossier de sortie ou des pages statiques, jamais au-dessus."""
            rel = rel.lstrip("/") or "index.html"
            for base in (state.out_dir, STATIC):
                p = (base / rel).resolve()
                if p.name not in {DRAFT_FILE, SOURCE_FILE, "brouillon.tmp", "source.tmp"} and (
                    base.resolve() in p.parents and p.is_file()
                ):
                    return p
            return None

        def _desktop_page(self, path: Path) -> None:
            controls = """
<script>
const desktopHome = document.createElement("a");
desktopHome.href = "__STUDIO_HOME__";
desktopHome.textContent = "Accueil";
document.querySelector("header")?.append(desktopHome);
setInterval(() => void fetch("/api/status").catch(() => {}), 10000);
</script>
"""
            controls = controls.replace("__STUDIO_HOME__", state.home_url)
            body = path.read_text(encoding="utf-8").replace("</body>", controls + "</body>").encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        # ── routes ────────────────────────────────────────────────────
        def do_GET(self) -> None:
            url = urlparse(self.path)
            try:
                if state.desktop:
                    if self.headers.get('Host') != f'{HOST}:{self.server.server_port}':
                        self._json({'message': 'Hôte local requis.'}, 403)
                        return
                    state.last_activity = time.monotonic()
                if url.path == "/":
                    page = "player.html" if state.phase == "ready" else "setup.html"
                    self.send_response(302)
                    self.send_header("Location", "/" + page)
                    self.end_headers()
                    return
                if url.path == "/api/setup":
                    from ..calibration import VenueMap, landmark_points
                    from .match import options

                    names = {}
                    if state.venue:
                        names = {k: [round(v[0], 2), round(v[1], 2)] for k, v in
                                 landmark_points(VenueMap.from_json(state.venue)).items()}
                    self._json({**state.info, "venue": state.venue, "landmark_names": names,
                                "desktop": state.desktop, "phase": state.phase,
                                "paused": state.paused, "engine": state.engine,
                                "draft": state.draft, "previous_config": state.previous_config,
                                "online_runpod": {
                                    "configured": bool(os.environ.get("RUNPOD_ENDPOINT_ID") or os.environ.get("SUNU_RUNPOD_ENDPOINT")),
                                    "admin_url": os.environ.get("SUNU_ADMIN_URL", "https://terrain-alpha--sunu-match.netlify.app/admin"),
                                },
                                **options()})
                    return
                if url.path == "/api/status":
                    self._json({"phase": state.phase, "message": state.message, "paused": state.paused, **state.progress})
                    return
                if url.path == "/api/frame.jpg":
                    t_ms = float(parse_qs(url.query).get("t_ms", ["0"])[0])
                    body = frame_jpeg(state.proxy, t_ms)
                    self.send_response(200)
                    self.send_header("Content-Type", "image/jpeg")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                path = self._safe_path(url.path)
                if path is None:
                    self._json({"error": "introuvable"}, 404)
                    return
                if state.desktop and path.suffix == ".html":
                    self._desktop_page(path)
                else:
                    self._file(path)
            except (ValueError, OSError) as exc:
                self._json({"error": str(exc)}, 400)

        def do_POST(self) -> None:
            url = urlparse(self.path)
            try:
                if state.desktop:
                    origin = f"http://{HOST}:{self.server.server_port}"
                    if self.headers.get("Host") != origin[7:] or self.headers.get("Origin") != origin:
                        self._json({"message": "Requête locale attendue."}, 403)
                        return
                    state.last_activity = time.monotonic()
                if url.path == "/api/cancel":
                    state.paused = False
                    state.pause_event.set()
                    state.stop.set()
                    self._json({"ok": True})
                    return
                if url.path == "/api/pause":
                    state.paused = True
                    state.pause_event.clear()
                    state.message = "Analyse en pause — clique sur Reprendre pour continuer."
                    self._json({"ok": True, "paused": True})
                    return
                if url.path == "/api/resume":
                    state.paused = False
                    state.pause_event.set()
                    state.message = "Reprise de l’analyse en cours…"
                    self._json({"ok": True, "paused": False})
                    return
                body = self._body()
                if url.path == "/api/geometry":
                    from ..calibration import VenueMap, landmark_points, marking_segments

                    venue = VenueMap.from_json(body)
                    self._json({"names": landmark_points(venue), "segments": marking_segments(venue)})
                    return
                if url.path == "/api/preview":
                    self._json(preview_segments(body["venue"], body["landmarks"],
                                                state.info["width"], state.info["height"],
                                                capture_profile=body.get("capture_profile")))
                    return
                if url.path == "/api/preflight":
                    if state.phase != "setup" or body.get("calibration_mode") == "indicative":
                        raise ValueError("Prépare des repères avant de contrôler le recalage.")
                    validate_studio_config(state, body)
                    self._json(preview_continuity(state, body))
                    return
                if url.path == "/api/draft":
                    if not isinstance(body, dict) or not isinstance(body.get("landmarks"), list):
                        raise ValueError("Brouillon de repères invalide.")
                    with state.lock:
                        if state.phase != "setup":
                            self._json({"ok": False, "message": "La configuration est fermée."}, 409)
                            return
                        save_json(state.out_dir / DRAFT_FILE, body)
                        state.draft = body
                    self._json({"ok": True})
                    return
                if url.path == "/api/pitch-proposal":
                    from ..calibration import VenueMap
                    from .pitch_proposal import suggest_on_proxy

                    venue = body["venue"]
                    profile = body["capture_profile"]
                    vm = VenueMap.from_json(venue)
                    if not (10 <= vm.length_m <= 130 and 5 <= vm.width_m <= 100):
                        raise ValueError("Vérifie les dimensions du terrain.")
                    if state.phase != "setup":
                        raise ValueError("La configuration du match est fermée.")
                    proposal = suggest_on_proxy(state.proxy, vm, state.info["duration_ms"],
                                                state.info["fps"], float(body.get("t_ms") or 0))
                    state.pitch_proposal = (venue, profile, proposal)
                    self._json(proposal)
                    return
                if url.path == "/api/config":
                    with state.lock:
                        if state.phase != "setup":
                            self._json({"ok": False, "message": "Analyse déjà lancée."}, 409)
                            return
                        if state.desktop:
                            validate_studio_config(state, body)
                        save_json(state.out_dir / "configuration.json", body)
                        state.config = body
                        state.venue = body.get("venue") or state.venue
                        engine = "runpod" if body.get("engine") == "runpod" else "local"
                        state.phase = "analysing"
                        state.message = ("Préparation et envoi sur RunPod Serverless…" if engine == "runpod"
                                         else "Analyse acceptée. Démarrage du détecteur local…")
                        state.config_ready.set()
                    self._json({"ok": True})
                    return
                if url.path == "/api/teams":
                    if state.on_teams is None:
                        self._json({"ok": False, "message": "Analyse pas encore prête."}, 409)
                        return
                    overrides = {int(k): str(v) for k, v in body.items()
                                 if str(v) in ("A", "B", "autres")}
                    state.on_teams(overrides)
                    self._json({"ok": True})
                    return
                if url.path == "/api/export-tv":
                    from .followcam import render_follow_cam_mp4

                    studio_json = state.out_dir / "studio.json"
                    if not studio_json.is_file():
                        self._json({"ok": False, "message": "Analyse requise avant d’exporter la diffusion TV."}, 409)
                        return
                    tv_out = state.out_dir / "ingest" / "follow_tv.mp4"
                    render_follow_cam_mp4(state.proxy, studio_json, tv_out)
                    self._json({"ok": True, "url": "ingest/follow_tv.mp4"})
                    return
                self._json({"error": "introuvable"}, 404)
            except OSError:
                self._json({"ok": False, "message": "Écriture impossible dans le dossier de l’analyse."}, 500)
            except (KeyError, TypeError, ValueError) as exc:
                self._json({"ok": False, "message": str(exc)}, 400)

    return Handler


def serve(state: StudioState, port: int = 0) -> ThreadingHTTPServer:
    """Démarre le serveur en arrière-plan sur 127.0.0.1 ; port 0 = libre."""
    httpd = ThreadingHTTPServer((HOST, port), make_handler(state))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd
