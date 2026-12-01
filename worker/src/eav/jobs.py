"""Client de la file de travaux Postgres, via l'API REST de Supabase.

Le worker ne se connecte pas directement à la base : il appelle les fonctions
`claim_next_job`, `complete_job` et `fail_job` avec la clé service_role. Toute
la logique de concurrence vit en SQL (FOR UPDATE SKIP LOCKED).
"""
from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from typing import Any, Self

import httpx

from .config import SETTINGS

LOGGER = logging.getLogger(__name__)


@dataclass
class Job:
    id: int
    type: str
    match_id: str | None
    recording_id: str | None
    payload: dict[str, Any]
    attempts: int


class JobClient:
    def __init__(self, settings=SETTINGS) -> None:
        self.s = settings
        if not settings.supabase_url or not settings.supabase_service_key:
            raise RuntimeError("SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis")
        import httpx

        self._http = httpx.Client(
            base_url=f"{settings.supabase_url}/rest/v1",
            headers={
                "apikey": settings.supabase_service_key,
                "authorization": f"Bearer {settings.supabase_service_key}",
                "content-type": "application/json",
            },
            timeout=30.0,
        )

    def _rpc(self, name: str, params: dict[str, Any]) -> Any:
        r = self._http.post(f"/rpc/{name}", json=params)
        r.raise_for_status()
        return r.json() if r.content else None

    def claim(
        self,
        provider: str = "modal",
        lease_seconds: int = 1800,
        types: list[str] | None = None,
    ) -> Job | None:
        row = self._rpc("claim_next_job", {
            "p_provider": provider, "p_lease_seconds": lease_seconds, "p_types": types,
        })
        if not row:
            return None
        row = row[0] if isinstance(row, list) else row
        if not row or row.get("id") is None:
            return None
        return Job(
            id=int(row["id"]),
            type=str(row["type"]),
            match_id=row.get("match_id"),
            recording_id=row.get("recording_id"),
            payload=row.get("payload") or {},
            attempts=int(row.get("attempts", 0)),
        )

    def renew_lease(self, job_id: int, lease_seconds: int = 180) -> None:
        """Prolonge le bail d'un job en cours (E-031 : PC éteint détecté en 3 min)."""
        self._rpc("renew_job_lease", {"p_job_id": job_id, "p_lease_seconds": lease_seconds})

    def expire_stale(self) -> int:
        """Fait passer en échec les jobs dont le bail a expiré. Appelée à chaque tour."""
        return int(self._rpc("expire_stale_jobs", {}) or 0)

    def complete(self, job_id: int, cost_cents: float = 0.0, gpu_seconds: float = 0.0) -> None:
        self._rpc("complete_job", {"p_job_id": job_id, "p_cost_cents": cost_cents,
                                   "p_gpu_seconds": gpu_seconds})

    def fail(self, job_id: int, error: str, cost_cents: float = 0.0, gpu_seconds: float = 0.0) -> None:
        self._rpc("fail_job", {"p_job_id": job_id, "p_error": error[:2000],
                               "p_cost_cents": cost_cents, "p_gpu_seconds": gpu_seconds})

    def insert(self, table: str, rows: list[dict[str, Any]]) -> None:
        if not rows:
            return
        # Par lots : une insertion de 50 000 événements en une requête échoue.
        for i in range(0, len(rows), 500):
            r = self._http.post(f"/{table}", json=rows[i : i + 500])
            r.raise_for_status()

    def update(self, table: str, match: dict[str, Any], values: dict[str, Any]) -> None:
        params = {k: f"eq.{v}" for k, v in match.items()}
        r = self._http.patch(f"/{table}", params=params, json=values)
        r.raise_for_status()

    def select(
        self, table: str, match: dict[str, Any], fields: str, order: str | None = None
    ) -> list[dict[str, Any]]:
        """Lit uniquement les colonnes et les lignes demandées pour le job."""
        params = {k: f"eq.{v}" for k, v in match.items()}
        params["select"] = fields
        if order:
            params["order"] = order
        r = self._http.get(f"/{table}", params=params)
        r.raise_for_status()
        return r.json()

    def close(self) -> None:
        """Ferme la connexion HTTP du worker."""
        self._http.close()


class LeaseRenewer:
    """Renouvelle le bail d'un job à intervalle régulier pendant le calcul.

    E-031 : un worker mort (PC éteint, coupure réseau) cesse de renouveler ;
    le bail expire et `expire_stale_jobs` fait échouer le job, ce qui permet
    à l'utilisateur de le relancer au lieu d'attendre indéfiniment.
    """

    def __init__(self, jobs: JobClient, job_id: int, lease_seconds: int, every_seconds: float) -> None:
        self._jobs = jobs
        self._job_id = job_id
        self._lease_seconds = lease_seconds
        self._every_seconds = every_seconds
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True)

    def __enter__(self) -> Self:
        self._thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self._stop.set()
        self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.wait(self._every_seconds):
            try:
                self._jobs.renew_lease(self._job_id, self._lease_seconds)
            except (httpx.HTTPError, ValueError):  # réseau instable : nouvel essai au prochain tour
                LOGGER.warning(
                    "Bail du job %s non renouvelé ; nouvel essai dans %.0f s.",
                    self._job_id, self._every_seconds,
                )


class CostMeter:
    """Mesure du temps et du coût réels, pour alimenter les COGS."""

    def __init__(self, cost_per_second: float = SETTINGS.gpu_cost_per_second) -> None:
        self.cost_per_second = cost_per_second
        self._start = time.monotonic()

    @property
    def seconds(self) -> float:
        return time.monotonic() - self._start

    @property
    def cost_cents(self) -> float:
        return round(self.seconds * self.cost_per_second * 100.0, 4)
