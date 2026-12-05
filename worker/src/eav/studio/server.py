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
        self.lock = threading.Lock()
        self.desktop = False
        self.home_url = '/'
        self.last_activity = 0.0
        self.progress: dict[str, Any] = {}
        self.pitch_proposal: tuple[dict, str, dict] | None = None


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
                     width: int, height: int) -> dict[str, Any]:
    """Projette le gabarit des lignes avec la pose (ou l'homographie) tirée
    des repères : l'utilisateur voit tout de suite si les lignes tombent
    juste. D-31 : 3 repères avec poste connu, 4 sinon."""
    from ..calibration import (
        PoseProjection,
        VenueMap,
        homography_from_landmarks,
        marking_segments,
        pose_from_landmarks,
    )

    vm = VenueMap.from_json(venue)
    need = 3 if vm.spot is not None else 4
    if len(landmarks) < need:
        return {"ok": False, "message": f"Il faut au moins {need} repères."}
    if vm.spot is not None:
        pose = pose_from_landmarks(landmarks, spot=vm.spot, width=width, height=height)
        proj: Any = PoseProjection(pose, vm.spot, width, height) if pose else None
    else:
        proj = homography_from_landmarks(landmarks)
    if proj is None:
        return {"ok": False, "message": "Repères incohérents : recommence."}
    segs = []
    for x1, y1, x2, y2 in marking_segments(vm):
        a, b = proj.ground_to_image(np.array([[x1, y1], [x2, y2]]))
        if np.all(np.isfinite(a)) and np.all(np.isfinite(b)):
            segs.append([round(float(v), 1) for v in (*a, *b)])
    zone = []
    if vm.pitch_polygon_m:
        pts = proj.ground_to_image(np.array(vm.pitch_polygon_m, dtype=np.float64))
        zone = [[round(float(x), 1), round(float(y), 1)] for x, y in pts if np.isfinite(x)]
    est = proj.ground_to_image(np.array([lm["ground"] for lm in landmarks], dtype=np.float64))
    img = np.array([lm["image"] for lm in landmarks], dtype=np.float64)
    err = np.hypot(*(est - img).T)
    return {"ok": True, "segments": segs, "zone": zone,
            "error_px": round(float(np.nanmedian(err)), 1)}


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
                if base.resolve() in p.parents and p.is_file():
                    return p
            return None

        def _desktop_page(self, path: Path) -> None:
            controls = """
<section class="card noprint" id="desktop-progress" hidden>
  <h2 id="desktop-stage">Détection</h2>
  <progress max="100" id="desktop-percent"></progress>
  <span id="desktop-time" role="status"></span>
  <button id="desktop-cancel">Annuler</button>
  <pre id="desktop-journal" style="white-space:pre-wrap"></pre>
</section>
<script>
const desktopHome = document.createElement("a");
desktopHome.href = "__STUDIO_HOME__";
desktopHome.textContent = "Accueil";
document.querySelector("header")?.append(desktopHome);
const desktopCancel = document.getElementById("desktop-cancel");
desktopCancel.onclick = async () => {
  desktopCancel.disabled = true;
  try {
    const response = await fetch("/api/cancel", {method: "POST"});
    if (!response.ok) throw new Error("Annulation indisponible.");
    document.getElementById("desktop-time").textContent = "Annulation demandée…";
  } catch (error) {
    document.getElementById("desktop-time").textContent = error.message;
    desktopCancel.disabled = false;
  }
};
async function desktopHeartbeat() {
  try {
    const reply = await fetch("/api/status");
    const state = await reply.json();
    if (!location.pathname.endsWith("/setup.html")) return;
    const active = ["setup", "analysing"].includes(state.phase);
    document.getElementById("desktop-progress").hidden = state.phase === "ready";
    desktopCancel.hidden = !active;
    document.getElementById("desktop-stage").textContent = state.stage || state.message;
    document.getElementById("desktop-percent").hidden = state.percent == null;
    if (state.percent != null) document.getElementById("desktop-percent").value = state.percent;
    document.getElementById("desktop-time").textContent = state.remaining_s == null
      ? "" : "Environ " + state.remaining_s + " s restantes";
    document.getElementById("desktop-journal").textContent = state.journal || "";
  } catch (error) {
    document.getElementById("desktop-time").textContent = "Le serveur local ne répond plus.";
  }
}
desktopHeartbeat();
setInterval(desktopHeartbeat, 10000);
if (location.pathname.endsWith("/setup.html")) setInterval(desktopHeartbeat, 2000);
</script>
"""
            controls = controls.replace("__STUDIO_HOME__", state.home_url)
            body = path.read_text(encoding="utf-8").replace("</body>", controls + "</body>").encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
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
                    page = "setup.html" if state.phase in ("setup", "analysing") else "player.html"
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
                                "desktop": state.desktop, **options()})
                    return
                if url.path == "/api/status":
                    self._json({"phase": state.phase, "message": state.message, **state.progress})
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
                        state.stop.set()
                        self._json({"ok": True})
                        return
                body = self._body()
                if url.path == "/api/geometry":
                    from ..calibration import VenueMap, landmark_points, marking_segments

                    venue = VenueMap.from_json(body)
                    self._json({"names": landmark_points(venue), "segments": marking_segments(venue)})
                    return
                if url.path == "/api/preview":
                    self._json(preview_segments(body["venue"], body["landmarks"],
                                                state.info["width"], state.info["height"]))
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
                            from .match import validate_configuration

                            landmarks = body.get("landmarks") or []
                            for landmark in landmarks:
                                landmark.pop("source", None)
                            mode = body.get("calibration_mode")
                            if mode == "automatic":
                                cached = state.pitch_proposal
                                if not cached or cached[:2] != (body["venue"], body["capture_profile"]):
                                    raise ValueError("Relance la reconnaissance après modification du terrain.")
                                body["landmarks"] = cached[2]["landmarks"]
                                body["venue"].pop("spot", None)
                            groups = validate_configuration(body, state.info["duration_ms"])
                            for series in groups if mode != "automatic" else []:
                                preview = preview_segments(body["venue"], series,
                                                           state.info["width"], state.info["height"])
                                if not preview["ok"] or preview["error_px"] >= 15:
                                    hint = (" Ajoute un quatrième repère." if len(series) == 3 else
                                            " Vérifie les repères de cet instant.")
                                    raise ValueError("Le gabarit ne se recale pas assez précisément." + hint)
                        state.config = body
                        state.venue = body.get("venue") or state.venue
                        state.phase, state.message = "analysing", "Analyse en cours…"
                    (state.out_dir / "configuration.json").write_text(
                        json.dumps(body, ensure_ascii=False, indent=2), encoding="utf-8")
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
                self._json({"error": "introuvable"}, 404)
            except (KeyError, TypeError, ValueError) as exc:
                self._json({"ok": False, "message": str(exc)}, 400)

    return Handler


def serve(state: StudioState, port: int = 0) -> ThreadingHTTPServer:
    """Démarre le serveur en arrière-plan sur 127.0.0.1 ; port 0 = libre."""
    httpd = ThreadingHTTPServer((HOST, port), make_handler(state))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd
