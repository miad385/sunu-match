"""Configuration du worker, lue depuis l'environnement."""
from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class PitchProfile:
    """Géométrie réelle du terrain. C'est l'échelle de toutes les mesures."""

    length_m: float = 105.0
    width_m: float = 68.0
    marking: str = "full"  # full | half | small | none
    surface: str = "grass"
    is_estimated: bool = False

    @classmethod
    def parse(cls, spec: str) -> "PitchProfile":
        """Accepte « 105x68 » ou « 40x20:small »."""
        geom, _, marking = spec.partition(":")
        length_s, _, width_s = geom.lower().partition("x")
        return cls(
            length_m=float(length_s),
            width_m=float(width_s),
            marking=marking or "full",
        )


@dataclass(frozen=True)
class Settings:
    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_service_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    r2_endpoint: str = os.getenv("CF_R2_ENDPOINT", "")
    r2_bucket: str = os.getenv("CF_R2_BUCKET", "eav-media")
    r2_key: str = os.getenv("CF_R2_ACCESS_KEY_ID", "")
    r2_secret: str = os.getenv("CF_R2_SECRET_ACCESS_KEY", "")
    cold_endpoint: str = os.getenv("SSK_S3_ENDPOINT", "")
    cold_key: str = os.getenv("SSK_S3_ACCESS_KEY", "")
    cold_secret: str = os.getenv("SSK_S3_SECRET_KEY", "")
    # Cadences d'analyse : réglables par profil de pipeline.
    detect_fps: float = float(os.getenv("EAV_DETECT_FPS", "5"))
    calib_fps: float = float(os.getenv("EAV_CALIB_FPS", "2"))
    proxy_height: int = int(os.getenv("EAV_PROXY_HEIGHT", "720"))
    # Coût GPU par seconde, pour renseigner jobs.cost_cents (L4 ≈ 0,80 $/h HT).
    gpu_cost_per_second: float = float(os.getenv("EAV_GPU_COST_PER_SEC", "0.000222"))


SETTINGS = Settings()
