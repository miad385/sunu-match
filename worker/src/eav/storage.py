"""Stockage à trois niveaux : chaud (R2), froid (serveur maison), local.

Règle d'exploitation : si le serveur froid ne répond pas — coupure de courant,
modem éteint —, on écrit dans R2 avec un marqueur `pending_cold_move` et un
travail nocturne déplacera le fichier. L'indisponibilité de la maison ne doit
jamais bloquer l'analyse d'un match.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from .config import SETTINGS


@dataclass
class PutResult:
    uri: str
    tier: str  # hot | cold | local
    bytes: int
    pending_cold_move: bool = False


class Storage:
    def __init__(self, settings=SETTINGS) -> None:
        self.s = settings
        self._hot = None
        self._cold = None

    def _client(self, endpoint: str, key: str, secret: str):
        import boto3  # import local : les tests de géométrie n'ont pas besoin de boto3

        return boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=key,
            aws_secret_access_key=secret,
            region_name="auto",
        )

    @property
    def hot(self):
        if self._hot is None and self.s.r2_endpoint:
            self._hot = self._client(self.s.r2_endpoint, self.s.r2_key, self.s.r2_secret)
        return self._hot

    @property
    def cold(self):
        if self._cold is None and self.s.cold_endpoint:
            self._cold = self._client(self.s.cold_endpoint, self.s.cold_key, self.s.cold_secret)
        return self._cold

    def put_hot(self, local: str | Path, key: str, content_type: str | None = None) -> PutResult:
        local = Path(local)
        if self.hot is None:
            return PutResult(uri=str(local), tier="local", bytes=local.stat().st_size)
        extra = {"ContentType": content_type} if content_type else {}
        self.hot.upload_file(str(local), self.s.r2_bucket, key, ExtraArgs=extra or None)
        return PutResult(uri=f"r2://{self.s.r2_bucket}/{key}", tier="hot", bytes=local.stat().st_size)

    def put_master(self, local: str | Path, key: str) -> PutResult:
        """Le master va sur le serveur maison. S'il est injoignable, repli sur R2."""
        local = Path(local)
        if self.cold is not None:
            try:
                self.cold.upload_file(str(local), "masters", key)
                return PutResult(uri=f"cold://masters/{key}", tier="cold", bytes=local.stat().st_size)
            except Exception:  # noqa: BLE001, S110 — panne du serveur maison : repli voulu vers le chaud
                pass
        res = self.put_hot(local, f"pending-cold/{key}", "video/mp4")
        return PutResult(uri=res.uri, tier=res.tier, bytes=res.bytes, pending_cold_move=True)

    def put_dir(self, local_dir: str | Path, prefix: str) -> list[PutResult]:
        """Envoie un dossier HLS complet (playlists + segments)."""
        out: list[PutResult] = []
        base = Path(local_dir)
        for p in sorted(base.rglob("*")):
            if not p.is_file():
                continue
            rel = p.relative_to(base).as_posix()
            ctype = (
                "application/vnd.apple.mpegurl" if p.suffix == ".m3u8"
                else "video/mp2t" if p.suffix == ".ts"
                else "image/jpeg" if p.suffix in (".jpg", ".jpeg")
                else None
            )
            out.append(self.put_hot(p, f"{prefix}/{rel}", ctype))
        return out
