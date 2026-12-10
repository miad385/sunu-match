"""Résultats d'analyse publiés pour la plateforme en ligne (C12, D-38).

Le moteur est le même que celui du Studio local (`eav.studio.analysis`) :
ce module ne recalcule rien, il met `build_studio` au format du web.

- `meta.json` : tout sauf la frise (qualité, équipes, statistiques, joueurs,
  événements, possession, gabarit) ;
- `timeline-NNN.json` : la frise en tranches de 60 s, échantillonnée à 5 Hz,
  400 Ko au plus par fichier (règle de performance du sprint 5). Si une
  tranche dépasse, toute la frise est rééchantillonnée plus bas (jusqu'à
  1 Hz) et la fréquence réelle est écrite dans meta.json.

Un cache local (sur le PC du worker, hors Git) garde le résultat de la
détection pour recalculer les statistiques après une correction d'équipe
(job 'stats') sans refaire la détection.
"""

from __future__ import annotations

import json
import os
import pickle
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

WEB_SCHEMA = 1
SLICE_MS = 60_000
WEB_HZ = 5.0
MIN_HZ = 1.0
MAX_WEB_BYTES = 400_000
CACHE_VERSION = 1
META_KEYS = ("meta", "quality", "teams", "team_stats", "players", "events",
             "possession", "template_local")


def _dumps(obj: Any) -> bytes:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _r1(v: Any) -> float | None:
    return None if v is None else round(float(v), 1)


def _compact_entry(e: dict[str, Any]) -> dict[str, Any]:
    """Une image de la frise, arrondie : pixels entiers, mètres au décimètre."""
    out: dict[str, Any] = {"t": int(e["t_ms"]), "c": 1 if e.get("calibrated") else 0}
    if e.get("boxes"):
        out["b"] = [[int(b[0]), round(b[1]), round(b[2]), round(b[3]), round(b[4]), b[5]]
                    for b in e["boxes"]]
    if e.get("ball") and not e.get("ball_estimated"):
        out["o"] = [round(v) for v in e["ball"]]
    if e.get("ball_m"):
        out["om"] = [_r1(v) for v in e["ball_m"]]
    if e.get("ball_air"):
        out["oa"] = 1  # ballon en l'air : position au sol = trace reconstruite
    if e.get("xy"):
        out["p"] = {str(k): [_r1(v[0]), _r1(v[1])] for k, v in e["xy"].items()}
    if e.get("carrier") is not None:
        out["k"] = int(e["carrier"])
    return out


def _sample(timeline: list[dict[str, Any]], hz: float) -> list[dict[str, Any]]:
    """Garde au plus une image par période de 1/hz seconde."""
    period = 1000.0 / hz
    kept, last = [], None
    for e in timeline:
        bucket = int(e["t_ms"] // period)
        if bucket != last:
            kept.append(e)
            last = bucket
    return kept


def _slices(timeline: list[dict[str, Any]], hz: float) -> dict[int, bytes]:
    groups: dict[int, list[dict[str, Any]]] = {}
    for e in _sample(timeline, hz):
        groups.setdefault(int(e["t_ms"] // SLICE_MS), []).append(_compact_entry(e))
    return {i: _dumps({"schema": WEB_SCHEMA, "slice": i, "frames": rows})
            for i, rows in sorted(groups.items())}


def web_payloads(data: dict[str, Any]) -> dict[str, bytes]:
    """Fichiers web (nom → contenu) à partir de la sortie de build_studio."""
    timeline = data.get("timeline") or []
    hz = WEB_HZ
    slices = _slices(timeline, hz)
    while slices and max(len(b) for b in slices.values()) > MAX_WEB_BYTES and hz > MIN_HZ:
        hz = max(MIN_HZ, hz / 2)
        slices = _slices(timeline, hz)

    meta: dict[str, Any] = {k: data[k] for k in META_KEYS if k in data}
    meta["schema"] = WEB_SCHEMA
    meta["timeline"] = {
        "slice_ms": SLICE_MS,
        "hz": hz,
        "files": [f"timeline-{i:03d}.json" for i in slices],
        "first_ms": int(timeline[0]["t_ms"]) if timeline else 0,
        "last_ms": int(timeline[-1]["t_ms"]) if timeline else 0,
        "keys": {"t": "t_ms", "c": "calibrated", "b": "boxes [piste,x1,y1,x2,y2,étiquette]",
                 "o": "ballon (px)", "om": "ballon (m)", "oa": "ballon en l'air", "p": "positions (m)", "k": "porteur"},
    }
    quality = dict(meta.get("quality") or {})
    notes = list(quality.get("notes") or [])
    if timeline:
        total = len(timeline)
        quality["calibrated_rate"] = round(sum(1 for r in timeline if r.get("calibrated")) / total, 4)
        quality["ball_visibility"] = round(sum(1 for r in timeline if r.get("ball") and not r.get("ball_estimated")) / total, 4)
        quality["ball_ground_rate"] = round(
            sum(1 for r in timeline if r.get("calibrated") and r.get("ball_m")) / total, 4
        )
    if hz < WEB_HZ:
        notes.append(f"Frise allégée à {hz:g} images par seconde pour le web.")
    body = _dumps(meta)
    if len(body) > MAX_WEB_BYTES and meta.get("players"):
        meta["players"] = [{k: v for k, v in p.items() if k != "heatmap"} for p in meta["players"]]
        notes.append("Cartes de chaleur par joueur retirées de la version web (taille).")
    quality["notes"] = notes
    meta["quality"] = quality
    files = {"meta.json": _dumps(meta)}
    for i, body in slices.items():
        files[f"timeline-{i:03d}.json"] = body
    return files


def publish(upload: Callable[[Path, str, str], None], prefix: str,
            files: dict[str, bytes]) -> list[str]:
    """Dépose les fichiers sous {prefix}/analyse/. La frise d'abord, meta.json
    en dernier : un lecteur qui voit meta.json trouve toujours sa frise."""
    names: list[str] = []
    ordered = sorted(n for n in files if n != "meta.json") + ["meta.json"]
    with tempfile.TemporaryDirectory(prefix="sunu-web-") as tmp:
        for name in ordered:
            if name not in files:
                continue
            path = Path(tmp) / name
            path.write_bytes(files[name])
            key = f"{prefix}/analyse/{name}"
            upload(path, key, "application/json")
            names.append(key)
    return names


# ─── Cache local du worker ─────────────────────────────────────────────────

def cache_root() -> Path:
    """Dossier du cache : EAV_CACHE_DIR, sinon ~/.sunu-match/cache (hors Git)."""
    env = os.environ.get("EAV_CACHE_DIR")
    return Path(env) if env else Path.home() / ".sunu-match" / "cache"


def save_cache(recording_id: str, payload: dict[str, Any]) -> Path:
    """Écrit le cache d'un enregistrement de façon atomique. Ce fichier n'est
    relu que par ce même worker : il n'est jamais reçu d'ailleurs."""
    directory = cache_root() / recording_id
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / "analyse.pkl"
    tmp = target.with_suffix(".tmp")
    with tmp.open("wb") as fh:
        pickle.dump({"version": CACHE_VERSION, **payload}, fh, protocol=pickle.HIGHEST_PROTOCOL)
    os.replace(tmp, target)
    return target


def load_cache(recording_id: str) -> dict[str, Any] | None:
    """Relit le cache ; None s'il manque, est illisible ou d'une autre version."""
    target = cache_root() / recording_id / "analyse.pkl"
    if not target.is_file():
        return None
    try:
        with target.open("rb") as fh:
            data = pickle.load(fh)  # fichier écrit par ce worker seulement, jamais reçu
    except (OSError, pickle.UnpicklingError, EOFError, AttributeError, ImportError):
        return None
    if not isinstance(data, dict) or data.get("version") != CACHE_VERSION:
        return None
    return data
