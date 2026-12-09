"""Synchronisation cloud du Studio local avec le même compte Supabase que la PWA."""
from __future__ import annotations

import json
import logging
import os
import subprocess
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

LOG = logging.getLogger(__name__)
REPO = Path(__file__).resolve().parents[4]


def _load_supabase_config() -> tuple[str, str]:
    """Lit l'URL et la clé publique Supabase depuis l'environnement ou .env."""
    env_url = (os.getenv("VITE_SUPABASE_URL") or os.getenv("SUPABASE_URL") or "").strip()
    env_key = (os.getenv("VITE_SUPABASE_PUBLISHABLE_KEY") or os.getenv("SUPABASE_ANON_KEY") or "").strip()
    if env_url and env_key:
        return env_url.rstrip("/"), env_key
    for candidate in (REPO / ".env", Path(".env"), Path("../.env")):
        if not candidate.is_file():
            continue
        vals: dict[str, str] = {}
        for line in candidate.read_text(encoding="utf-8-sig", errors="ignore").splitlines():
            k, sep, v = line.partition("=")
            if sep:
                vals[k.strip()] = v.strip().strip("\"'")
        url = env_url or vals.get("VITE_SUPABASE_URL") or vals.get("SUPABASE_URL") or ""
        key = env_key or vals.get("VITE_SUPABASE_PUBLISHABLE_KEY") or vals.get("SUPABASE_ANON_KEY") or ""
        if url and key:
            return url.rstrip("/"), key
    return "", ""


def send_windows_toast(title: str, body: str) -> None:
    """Affiche une notification système non bloquante sous Windows (repli silencieux sinon)."""
    if os.name != "nt":
        return
    clean_title = title.replace("'", " ").replace('"', " ")[:100]
    clean_body = body.replace("'", " ").replace('"', " ")[:220]
    script = (
        "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime] > $null;"
        "$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent("
        "[Windows.UI.Notifications.ToastTemplateType]::ToastText02);"
        f"$xml.GetElementsByTagName('text').Item(0).InnerText = '{clean_title}';"
        f"$xml.GetElementsByTagName('text').Item(1).InnerText = '{clean_body}';"
        "$toast = [Windows.UI.Notifications.ToastNotification]::new($xml);"
        "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('SUNU MATCH Studio').Show($toast);"
    )
    try:
        subprocess.Popen(
            ["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        pass


class StudioCloudClient:
    """Gère la session utilisateur Supabase du Studio et la synchronisation des matchs."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.session_file = root / "session.json"
        self.url, self.anon_key = _load_supabase_config()

    @property
    def configured(self) -> bool:
        return bool(self.url and self.anon_key)

    def _read_session(self) -> dict[str, Any] | None:
        if not self.session_file.is_file():
            return None
        try:
            data = json.loads(self.session_file.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data.get("access_token"):
                return data
        except (OSError, ValueError):
            pass
        return None

    def _write_session(self, data: dict[str, Any]) -> None:
        tmp = self.session_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.session_file)

    def status(self) -> dict[str, Any]:
        """Retourne l'état de connexion sans jamais exposer les jetons au navigateur."""
        sess = self._read_session()
        user = sess.get("user") if sess else None
        return {
            "configured": self.configured,
            "signed_in": bool(user and user.get("id")),
            "user": {"id": user["id"], "email": user.get("email"), "name": user.get("name")} if user else None,
        }

    def login(self, email: str, password: str) -> dict[str, Any]:
        """Connecte l'utilisateur avec le même compte Supabase que la PWA."""
        if not self.configured:
            raise ValueError("Configuration Supabase absente sur ce PC (.env).")
        with httpx.Client(timeout=15) as cli:
            res = cli.post(
                f"{self.url}/auth/v1/token?grant_type=password",
                headers={"apikey": self.anon_key, "Content-Type": "application/json"},
                json={"email": email.strip(), "password": password},
            )
            if res.status_code >= 400:
                msg = (res.json() if res.headers.get("content-type", "").startswith("application/json") else {}).get(
                    "error_description"
                ) or "Identifiants invalides."
                raise ValueError(msg)
            payload = res.json()
        user = payload.get("user") or {}
        meta = user.get("user_metadata") or {}
        sess = {
            "access_token": payload["access_token"],
            "refresh_token": payload.get("refresh_token"),
            "user": {
                "id": user["id"],
                "email": user.get("email"),
                "name": meta.get("full_name") or meta.get("name") or user.get("email"),
            },
        }
        self._write_session(sess)
        return self.status()

    def logout(self) -> None:
        """Déconnecte le compte du Studio local."""
        self.session_file.unlink(missing_ok=True)

    def _refresh_session(self, sess: dict[str, Any]) -> dict[str, Any] | None:
        token = sess.get("refresh_token")
        if not token or not self.configured:
            return None
        try:
            with httpx.Client(timeout=15) as cli:
                res = cli.post(
                    f"{self.url}/auth/v1/token?grant_type=refresh_token",
                    headers={"apikey": self.anon_key, "Content-Type": "application/json"},
                    json={"refresh_token": token},
                )
                if res.status_code >= 400:
                    return None
                payload = res.json()
        except httpx.HTTPError:
            return None
        user = payload.get("user") or sess.get("user") or {}
        updated = {
            "access_token": payload["access_token"],
            "refresh_token": payload.get("refresh_token") or token,
            "user": {
                "id": user.get("id") or sess["user"]["id"],
                "email": user.get("email") or sess["user"].get("email"),
                "name": (user.get("user_metadata") or {}).get("full_name") or sess["user"].get("name"),
            },
        }
        self._write_session(updated)
        return updated

    def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        sess = self._read_session()
        if not sess or not self.configured:
            raise ValueError("Connecte-toi à ton compte SUNU MATCH dans le Studio.")
        headers = {
            "apikey": self.anon_key,
            "Authorization": f"Bearer {sess['access_token']}",
            **kwargs.pop("headers", {}),
        }
        with httpx.Client(timeout=30) as cli:
            res = cli.request(method, f"{self.url}{path}", headers=headers, **kwargs)
            if res.status_code == 401:
                refreshed = self._refresh_session(sess)
                if refreshed:
                    headers["Authorization"] = f"Bearer {refreshed['access_token']}"
                    res = cli.request(method, f"{self.url}{path}", headers=headers, **kwargs)
            return res

    def list_account_data(self) -> dict[str, Any]:
        """Récupère les matchs et complexes synchronisés de l'utilisateur depuis Supabase."""
        if not self.status()["signed_in"]:
            return {"matches": [], "venues": []}
        res = self._request(
            "GET",
            "/rest/v1/matches?deleted_at=is.null&order=created_at.desc&limit=30"
            "&select=id,format,status,score_a,score_b,kickoff_at,created_at,"
            "match_teams(side,label),recordings(id,status,raw_uri,proxy_uri)",
        )
        matches = res.json() if res.status_code < 400 else []
        vres = self._request(
            "GET",
            "/rest/v1/venues?order=created_at.desc&limit=20&select=id,name",
        )
        venues = vres.json() if vres.status_code < 400 else []
        return {"matches": matches, "venues": venues}

    def notify_user(self, title: str, body: str, *, match_id: str | None = None, kind: str = "analysis_done") -> None:
        """Insère une notification temps réel sur le compte Supabase de l'utilisateur."""
        st = self.status()
        if not st["signed_in"]:
            return
        try:
            self._request(
                "POST",
                "/rest/v1/notifications",
                headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
                json={
                    "profile_id": st["user"]["id"],
                    "match_id": match_id,
                    "kind": kind,
                    "title": title,
                    "body": body,
                },
            )
        except Exception as exc:  # noqa: BLE001 — ne jamais faire échouer l'analyse locale
            LOG.warning("Notification cloud ignorée : %s", exc)

    def sync_analysis(self, folder: Path, match_id: str, recording_id: str | None = None) -> dict[str, Any]:
        """Publie les résultats Studio (meta.json, timelines) vers le match du compte connecté."""
        studio_file = folder / "studio.json"
        if not studio_file.is_file():
            raise FileNotFoundError("studio.json introuvable dans cette analyse.")
        from .. import web_results

        data = json.loads(studio_file.read_text(encoding="utf-8"))
        payloads = web_results.web_payloads(data)

        if not recording_id:
            r = self._request(
                "GET",
                f"/rest/v1/recordings?match_id=eq.{match_id}&order=created_at.desc&limit=1&select=id",
            )
            rows = r.json() if r.status_code < 400 else []
            if rows:
                recording_id = str(rows[0]["id"])
            else:
                recording_id = str(uuid4())
                cr = self._request(
                    "POST",
                    "/rest/v1/recordings",
                    headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
                    json={
                        "id": recording_id,
                        "match_id": match_id,
                        "source": "screen_capture",
                        "status": "ready",
                    },
                )
                if cr.status_code >= 400:
                    raise ValueError(f"Impossible de créer l'enregistrement : {cr.text}")

        prefix = f"{match_id}/{recording_id}/analyse"
        uploaded: list[str] = []
        for rel_name, content in payloads.items():
            ctype = "application/json"
            obj_path = f"{prefix}/{rel_name.removeprefix('analyse/')}"
            up = self._request(
                "POST",
                f"/storage/v1/object/proxies/{obj_path}",
                headers={"Content-Type": ctype, "x-upsert": "true"},
                content=content,
            )
            if up.status_code >= 400:
                raise ValueError(f"Échec dépôt {rel_name} : {up.status_code}")
            uploaded.append(obj_path)

        # Marque le match prêt et enregistre un score d'état minimal si brouillon.
        self._request(
            "PATCH",
            f"/rest/v1/recordings?id=eq.{recording_id}",
            headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
            json={"status": "ready"},
        )
        self._request(
            "PATCH",
            f"/rest/v1/matches?id=eq.{match_id}&status=in.(draft,recording,uploaded,processing)",
            headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
            json={"status": "ready"},
        )
        self.notify_user(
            "Analyse Studio synchronisée",
            "Les statistiques, la vue 2D et les séquences du match sont disponibles dans la PWA.",
            match_id=match_id,
            kind="analysis_done",
        )
        return {"match_id": match_id, "recording_id": recording_id, "files": uploaded}
