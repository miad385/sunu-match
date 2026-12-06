"""Application Windows locale du Studio (D-34)."""
from __future__ import annotations

import ctypes
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.request
import webbrowser
from contextlib import closing
from datetime import datetime
from http.server import ThreadingHTTPServer
from logging.handlers import RotatingFileHandler
from pathlib import Path
from urllib.parse import unquote, urlsplit
from uuid import UUID

from .__main__ import _prepare_proxy, run_analysis
from .server import HOST, SOURCE_FILE, STATIC, StudioState, make_handler, save_json, serve

PORT = 48763
REPO = Path(__file__).resolve().parents[4]
LOG = logging.getLogger(__name__)
APP_ID = "SUNU MATCH Studio"
IDLE_SECONDS = 60
SETUP_IDLE_SECONDS = 300
RENDER_FILES = {"player.html", "rapport.html", "studio.css", "studio-common.js",
                "studio-data.js", "ingest/proxy.mp4", "ingest/follow_tv.mp4"}


class Cancelled(RuntimeError):
    """L’utilisateur a demandé l’arrêt de l’analyse."""


class AppServer(ThreadingHTTPServer):
    """Port réservé au Studio. Windows ne permet pas deux écoutes concurrentes."""

    allow_reuse_address = False

    def server_bind(self) -> None:
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def launch_window(url: str) -> None:
    """Ouvre Edge en mode application, avec les replis Windows prévus."""
    locations = [Path(value) for key in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
                 if (value := os.environ.get(key))]
    for name, relative in (("msedge.exe", "Microsoft/Edge/Application/msedge.exe"),
                           ("chrome.exe", "Google/Chrome/Application/chrome.exe")):
        paths = [path / relative for path in locations]
        if found := shutil.which(name):
            paths.insert(0, Path(found))
        for path in paths:
            if path.is_file():
                try:
                    subprocess.Popen([str(path), f"--app={url}", "--new-window"],
                                     creationflags=subprocess.CREATE_NO_WINDOW)
                    return
                except OSError:
                    LOG.warning("Ouverture de %s impossible", path.name)
    if not webbrowser.open(url):
        raise RuntimeError("Impossible d’ouvrir une fenêtre. Lance Edge ou Chrome.")


def choose_video() -> Path | None:
    """Ouvre le sélecteur natif sur le fil qui l’appelle."""
    import tkinter as tk
    from tkinter import filedialog

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    try:
        path = filedialog.askopenfilename(parent=root, title="Choisir la vidéo du match",
                                         filetypes=[("Vidéos", "*.mp4 *.mov *.mkv *.avi *.webm *.m4v *.mts"),
                                                    ("Tous les fichiers", "*.*")])
        return Path(path) if path else None
    finally:
        root.destroy()


def send_to_recycle_bin(path: Path) -> None:
    """Utilise IFileOperation avec FOFX_RECYCLEONDELETE, sans repli destructif."""
    from ctypes import wintypes

    def guid(value: str):
        return (ctypes.c_ubyte * 16).from_buffer_copy(UUID(value).bytes_le)

    def method(obj, index, result, *params):
        table = ctypes.cast(obj, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        return ctypes.WINFUNCTYPE(result, ctypes.c_void_p, *params)(table[index])

    def check(hr):
        if hr < 0:
            raise OSError(f"Corbeille Windows indisponible (0x{hr & 0xffffffff:08x}).")

    ole = ctypes.windll.ole32
    shell = ctypes.windll.shell32
    check(ole.CoInitializeEx(None, 2))
    operation, item = ctypes.c_void_p(), ctypes.c_void_p()
    try:
        clsid = guid("3ad05575-8857-4850-9277-11b85bdb8e09")
        iid_file_operation = guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8")
        iid_shell_item = guid("43826d1e-e718-42ee-bc55-a1e261c37bfe")
        check(ole.CoCreateInstance(ctypes.byref(clsid), None, 1,
                                   ctypes.byref(iid_file_operation), ctypes.byref(operation)))
        check(shell.SHCreateItemFromParsingName(ctypes.c_wchar_p(str(path)), None,
                                                ctypes.byref(iid_shell_item), ctypes.byref(item)))
        # Ordre des méthodes de IFileOperation dans shobjidl_core.h, après IUnknown.
        flags = 0x00080000 | 0x00100000 | 0x0400 | 0x0004
        check(method(operation, 5, ctypes.c_long, wintypes.DWORD)(operation, flags))
        check(method(operation, 18, ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)(operation, item, None))
        check(method(operation, 21, ctypes.c_long)(operation))
        aborted = wintypes.BOOL()
        check(method(operation, 22, ctypes.c_long, ctypes.POINTER(wintypes.BOOL))(
            operation, ctypes.byref(aborted)))
        if aborted.value or path.exists():
            raise OSError("Dossier conservé. Windows n’a pas pu le mettre à la Corbeille.")
    finally:
        for obj in (item, operation):
            if obj.value:
                method(obj, 2, wintypes.ULONG)(obj)
        ole.CoUninitialize()


def local_detector():
    """Charge le poids Base déjà présent en cache, avec les téléchargements désactivés."""
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
                      DO_NOT_TRACK="1")
    from rfdetr.assets.model_weights import get_model_cache_dir

    from ..detect import Detector

    weights = Path(get_model_cache_dir()) / "rf-detr-base.pth"
    if not weights.is_file():
        raise FileNotFoundError("Les poids RF-DETR Base manquent dans le cache local du Studio.")
    return Detector(weights=str(weights))


def read_json(path: Path) -> dict:
    """Lit les métadonnées JSON produites par le Studio."""
    return json.loads(path.read_text(encoding="utf-8-sig"))


def studio_revision() -> str:
    """Retourne le commit du code ouvert par le raccourci Windows."""
    try:
        opts = {"cwd": REPO, "text": True, "timeout": 3,
                "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)}
        revision = subprocess.check_output(["git", "rev-parse", "--short=12", "HEAD"], **opts).strip()
        changes = subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], **opts)
    except (OSError, subprocess.SubprocessError):
        return "indisponible"
    return f"{revision}+local" if changes else revision


class StudioApp:
    """Gère la bibliothèque et une analyse locale à la fois."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.revision = studio_revision()
        self.analyses = root / "analyses"
        self.venues = root / "complexes"
        self.analyses.mkdir(parents=True, exist_ok=True)
        self.venues.mkdir(exist_ok=True)
        marker = self.venues / ".import-initial"
        if not marker.exists():
            for source in (REPO / "data" / "venues").glob("*.json"):
                dest = self.venues / source.name
                if not dest.exists():
                    shutil.copyfile(source, dest)
            marker.touch()
        self.last_activity = time.monotonic()
        self.lock = threading.Lock()
        self.cancel = threading.Event()
        self.busy = False
        self.status = {"phase": "idle", "message": ""}
        self.sessions: dict[str, tuple[StudioState, ThreadingHTTPServer]] = {}

    def find(self, parent: Path, ident: str) -> Path:
        """Résout uniquement un élément direct et existant de la bibliothèque."""
        requested = parent / ident
        path = requested.resolve()
        if path.parent != parent.resolve() or requested.is_symlink() or not path.exists():
            raise ValueError("Élément introuvable.")
        return path

    def error(self, exc: Exception) -> None:
        """Consigne l’erreur et expose la fin du journal à la fenêtre locale."""
        LOG.exception("Erreur du Studio")
        log = self.root / "studio.log"
        tail = log.read_bytes()[-4096:].decode("utf-8", errors="replace") if log.exists() else ""
        self.status = {"phase": "error", "message": f"Le Studio a rencontré une erreur. {exc}",
                       "journal": tail}

    def catalog(self) -> dict:
        """Renvoie la liste légère des analyses et des terrains."""
        analyses = []
        for folder in sorted(self.analyses.iterdir(), reverse=True):
            try:
                manifest = read_json(self.find(self.analyses, folder.name) / "analyse.json")
                analyses.append({"id": folder.name, **manifest})
            except (ValueError, OSError):
                continue
        return {"analyses": analyses, "venues": [path.name for path in sorted(self.venues.glob("*.json"))],
                "revision": self.revision}

    def start(self, venue_file: str | None, analysis: str | None = None) -> None:
        """Démarre le sélecteur natif et la préparation dans un fil dédié."""
        with self.lock:
            if self.busy:
                raise ValueError("Une analyse est déjà en cours.")
            venue = read_json(self.find(self.venues, venue_file)) if venue_file else None
            folder = self.find(self.analyses, analysis) if analysis else None
            if folder and read_json(folder / "analyse.json").get("phase") == "ready":
                raise ValueError("Cette analyse est terminée. Ouvre le lecteur ou le rapport.")
            self.busy = True
            self.cancel.clear()
            self.status = {"phase": "choosing", "message": "Choisis la vidéo dans la fenêtre Windows."}
            threading.Thread(target=self._run, args=(venue, folder), daemon=True).start()

    def _run(self, venue: dict | None, folder: Path | None) -> None:
        state = None
        manifest = {}
        try:
            source_file = folder / SOURCE_FILE if folder else None
            source = read_json(source_file) if source_file and source_file.is_file() else {}
            if folder:
                manifest = read_json(folder / "analyse.json")
                venue = source.get("venue")
                previous = self.sessions.pop(folder.name, None)
                if previous:
                    previous[1].shutdown()
                    previous[1].server_close()
            original = Path(source["path"]) if source.get("path") else None
            video = original if original and original.is_file() else choose_video()
            if video is None or self.cancel.is_set():
                self.status = {"phase": "idle", "message": "Choix de vidéo annulé."}
                return
            from ..ingest import probe

            if folder:
                if video.name != manifest.get("title") or (manifest.get("duration_ms") and original != video
                        and abs(probe(video).duration_s * 1000 - manifest["duration_ms"]) > 1000):
                    raise ValueError("Sélectionne la vidéo originale de cette analyse.")
            else:
                slug = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", video.stem).rstrip(". ")[:90] or "match"
                stem = slug + datetime.now().strftime("_%Y%m%d-%H%M")
                folder = self.analyses / stem
                ordinal = 2
                while folder.exists():
                    folder = self.analyses / f"{stem}-{ordinal}"
                    ordinal += 1
                folder.mkdir()
                manifest = {"title": video.name, "date": datetime.now().isoformat(timespec="minutes")}
            manifest["phase"] = "interrupted"
            save_json(folder / "analyse.json", manifest)
            save_json(folder / SOURCE_FILE, {"path": str(video), "venue": venue})
            self.status = {"phase": "preparing", "message": "Préparation de l’aperçu",
                           "percent": 0, "remaining_s": None}
            def prepare_progress(fraction: float, message: str) -> None:
                if self.cancel.is_set():
                    raise Cancelled()
                self.status = {"phase": "preparing", "message": "Préparation · " + message,
                               "percent": round(fraction * 100),
                               "remaining_s": None}

            proxy, peaks = _prepare_proxy(video, folder, progress=prepare_progress)
            if self.cancel.is_set():
                raise Cancelled()
            info = probe(proxy)
            state = StudioState(folder, proxy, {"video_name": video.name,
                                "width": int(info.width), "height": int(info.height),
                                "duration_ms": int(info.duration_s * 1000),
                                "fps": float(info.fps or 25)}, venue)
            state.desktop = True
            state.home_url = f"http://{HOST}:{PORT}/"
            state.last_activity = time.monotonic()
            httpd = serve(state)
            self.sessions[folder.name] = state, httpd
            url = f"http://{HOST}:{httpd.server_port}"
            self.status = {"phase": "setup", "message": "Configuration du match", "url": url}
            manifest["duration_ms"] = state.info["duration_ms"]
            save_json(folder / "analyse.json", manifest)
            while not state.config_ready.wait(0.25):
                if state.stop.is_set() or self.cancel.is_set():
                    LOG.info("Configuration annulée par l’utilisateur (%s).", folder.name)
                    raise Cancelled()
                if time.monotonic() - max(self.last_activity, state.last_activity) > SETUP_IDLE_SECONDS:
                    LOG.warning("Configuration expirée après inactivité (%s).", folder.name)
                    raise Cancelled()

            detection_start = None

            def progress(fraction: float, message: str) -> None:
                nonlocal detection_start
                if state.stop.is_set() or self.cancel.is_set():
                    raise Cancelled()
                eta = percent = None
                if message == "Chargement du détecteur local":
                    stage = "1/4 · Chargement du détecteur"
                elif fraction < 0.95 and message != "Calcul des statistiques":
                    stage = "2/4 · Détection et recalage"
                    detection_start = detection_start or time.monotonic()
                    elapsed = time.monotonic() - detection_start
                    completion = min(fraction / 0.94, 1.0)
                    percent = round(100 * completion)
                    if 0.05 <= completion < 0.95 and elapsed > 10:
                        eta = round(elapsed * (1 - completion) / completion)
                elif message == "Calcul des statistiques":
                    stage = "4/4 · Statistiques et rapport"
                else:
                    stage = "3/4 · Suivi des joueurs"
                state.progress = {"percent": percent, "remaining_s": eta, "stage": stage}
                state.message = message
                self.status = {"phase": "analysing", "message": message, "url": url, **state.progress}

            progress(0, "Chargement du détecteur local")
            from ..detect import SourceDetector

            with closing(SourceDetector(local_detector(), video, state.info["fps"])) as detector:
                run_analysis(state, peaks, detector=detector, progress=progress)
            results = read_json(folder / "studio.json")
            manifest.update(phase="ready", format=results["meta"]["format"],
                            indicative=bool(results["quality"]["indicative"]))
            self.status = {"phase": "ready", "message": "Analyse terminée.", "url": url}
        except Cancelled:
            manifest["phase"] = "interrupted"
            self.status = {"phase": "interrupted", "message": "Analyse interrompue. Le dossier est conservé."}
            if state:
                state.phase, state.message = "interrupted", self.status["message"]
        except Exception as exc:  # noqa: BLE001 — tout échec du fil doit être affiché
            self.error(exc)
            manifest["phase"] = "error"
            if state:
                state.phase, state.message = "error", self.status["message"]
                state.progress = {"journal": self.status["journal"]}
        finally:
            try:
                if folder and manifest:
                    save_json(folder / "analyse.json", manifest)
            except OSError as exc:
                self.error(exc)
            finally:
                self.busy = False
                self.last_activity = time.monotonic()

    def current_urls(self, ident: str) -> tuple[str, str]:
        """Ouvre le serveur de session si disponible, ou les pages du dossier archivé."""
        if ident in self.sessions:
            state, server = self.sessions[ident]
            if state.phase == "ready":
                home = f"http://{HOST}:{server.server_port}/"
                return home + "player.html", home + "rapport.html"
        from urllib.parse import quote

        archived = "/analyses/" + quote(ident) + "/"
        return archived + "player.html", archived + "rapport.html"

    def map_action(self, ident: str, name: str, *, duplicate: bool) -> None:
        """Renomme ou duplique un complexe local sans écraser un fichier."""
        source = self.find(self.venues, ident)
        clean = name.strip()
        if not re.fullmatch(r"[\w À-ÿ’.-]{1,80}", clean) or clean.endswith((".", " ")):
            raise ValueError("Nom de complexe invalide.")
        target = self.venues / (clean + ".json")
        if duplicate:
            with target.open("xb") as output:
                output.write(source.read_bytes())
        elif target != source:
            if target.exists():
                raise ValueError("Un complexe porte déjà ce nom.")
            source.rename(target)

    def removal(self, ident: str) -> None:
        """Place un dossier d’analyse terminé à la Corbeille."""
        if self.busy:
            raise ValueError("Attends la fin de l’analyse avant de supprimer un dossier.")
        path = self.find(self.analyses, ident)
        if not (path / "analyse.json").is_file():
            raise ValueError("Ce dossier n’est pas une analyse du Studio.")
        if entry := self.sessions.pop(ident, None):
            entry[1].shutdown()
            entry[1].server_close()
        send_to_recycle_bin(path)

    def expired(self) -> bool:
        """Attend au moins 60 secondes sans activité en dehors d’une analyse."""
        if self.busy:
            return False
        last = max([self.last_activity] + [state.last_activity for state, _ in self.sessions.copy().values()])
        return time.monotonic() - last > IDLE_SECONDS

    def handler(self):
        """Expose l’accueil et les commandes de la bibliothèque sur le port dédié."""
        app = self
        local = StudioState(self.root, self.root, {}, None)

        class Handler(make_handler(local)):
            def origin(self) -> str:
                return f"http://{HOST}:{self.server.server_port}"

            def local_request(self) -> bool:
                if self.headers.get("Host") != self.origin()[7:]:
                    self._json({"message": "Hôte local requis."}, 403)
                    return False
                app.last_activity = time.monotonic()
                return True

            def do_GET(self) -> None:
                if not self.local_request():
                    return
                path = urlsplit(self.path).path
                try:
                    if path == "/api/instance":
                        self._json({"app": APP_ID})
                    elif path == "/api/library":
                        data = app.catalog()
                        for analysis in data["analyses"]:
                            analysis["player"], analysis["report"] = app.current_urls(analysis["id"])
                        data["online_runpod"] = {
                            "configured": bool(os.environ.get("RUNPOD_ENDPOINT_ID")),
                            "admin_url": os.environ.get("SUNU_ADMIN_URL", "https://terrain-alpha--sunu-match.netlify.app/admin"),
                        }
                        self._json(data)
                    elif path == "/api/app-status":
                        self._json(app.status)
                    elif path == "/":
                        self._file(STATIC / "home.html")
                    elif path in ("/studio.css", "/studio.ico"):
                        self._file(STATIC / path[1:])
                    elif path.startswith("/analyses/"):
                        _, ident, name = path[1:].split("/", 2)
                        folder = app.find(app.analyses, unquote(ident))
                        artifact = (folder / name).resolve()
                        if name not in RENDER_FILES or folder not in artifact.parents or not artifact.is_file():
                            raise ValueError("Fichier introuvable.")
                        if name in {"player.html", "rapport.html", "studio.css", "studio-common.js"}:
                            artifact = STATIC / name
                        if artifact.suffix == ".html":
                            # Les pages du lecteur vivent parfois plus d’une minute après l’accueil.
                            self._desktop_page(artifact)
                        else:
                            self._file(artifact)
                    elif path == "/api/status":
                        self._json(app.status)
                    else:
                        self._json({"message": "Page introuvable."}, 404)
                except (ValueError, OSError) as exc:
                    self._json({"message": str(exc)}, 404)

            def do_POST(self) -> None:
                if not self.local_request():
                    return
                if self.headers.get("Origin") != self.origin():
                    self._json({"message": "Requête locale attendue."}, 403)
                    return
                try:
                    body = self._body()
                    route = urlsplit(self.path).path
                    if route == "/api/new":
                        app.start(body.get("venue"))
                    elif route == "/api/resume":
                        app.start(None, body["id"])
                    elif route == "/api/app-cancel":
                        app.cancel.set()
                    elif route == "/api/open":
                        os.startfile(app.find(app.analyses, body["id"]))
                    elif route == "/api/trash":
                        if body.get("confirmed") is not True:
                            raise ValueError("Confirme l’envoi à la Corbeille.")
                        app.removal(body["id"])
                    elif route in ("/api/duplicate", "/api/rename"):
                        app.map_action(body["id"], body["name"], duplicate=route == "/api/duplicate")
                    elif route == "/api/venue":
                        self._json(read_json(app.find(app.venues, body["id"])))
                        return
                    else:
                        self._json({"message": "Commande introuvable."}, 404)
                        return
                    self._json({"ok": True})
                except (ValueError, KeyError, TypeError, OSError) as exc:
                    self._json({"message": str(exc)}, 400)

        return Handler


def main() -> int:
    """Lance ou retrouve l’instance unique, puis surveille son inactivité."""
    url = f"http://{HOST}:{PORT}/"
    root = Path.home() / "Documents" / APP_ID
    root.mkdir(parents=True, exist_ok=True)
    log = RotatingFileHandler(root / "studio.log", maxBytes=2_500_000, backupCount=1, encoding="utf-8")
    logging.basicConfig(handlers=[log], level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    app = StudioApp(root)
    try:
        httpd = AppServer((HOST, PORT), app.handler())
    except OSError:
        # Ne pas ouvrir un service local étranger qui utiliserait déjà le port.
        with urllib.request.urlopen(url + "api/instance", timeout=3) as response:
            if json.load(response).get("app") != APP_ID:
                raise RuntimeError("Le port du Studio est déjà utilisé.")
        launch_window(url)
        return 0
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        launch_window(url)
        while not app.expired():
            time.sleep(1)
    finally:
        for _, session in list(app.sessions.values()):
            session.shutdown()
            session.server_close()
        httpd.shutdown()
        httpd.server_close()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        LOG.exception("Démarrage du Studio impossible")
        ctypes.windll.user32.MessageBoxW(None, str(exc), APP_ID, 0x10)
        raise SystemExit(1)
