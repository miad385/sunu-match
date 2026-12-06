"""Paramètres de l’écran Le match (D-31, D-32 et D-35)."""
from __future__ import annotations

from collections import defaultdict
from typing import Any

FORMATS = {
    "11x11": (105, 68, "full_11"),
    "9x9": (80, 55, "full_9"),
    "8x8": (70, 48, "full_7"),
    "7x7": (60, 40, "full_7"),
    "5x5": (40, 25, "full_5"),
    "futsal": (40, 20, "futsal"),
    "custom": (50, 30, "none"),
}
PROFILES = {
    "fixed_wide": "Une série de repères, sur une image nette.",
    "panoramic": "Vidéo panoramique ou 2–3 téléphones SUNU Sync (redresse la courbure des lignes, génère la TV 100 %).",
    "broadcast": "Pose des repères à plusieurs instants et après chaque changement de plan.",
    "overhead": "Touche les quatre coins du terrain visible.",
    "handheld": "Pose des repères toutes les 20 à 30 secondes, sur des images nettes.",
}


def options() -> dict:
    """Préréglages transmis à l’écran du match."""
    return {"formats": FORMATS, "profiles": PROFILES}


def required_landmark_count(profile: str, spot_known: bool) -> int:
    """D-31. La vue du dessus et le panoramique utilisent 4 repères sans contrainte de poste."""
    return 3 if spot_known and profile not in {"overhead", "panoramic"} else 4


def validate_configuration(body: dict[str, Any], duration_ms: int) -> list[list[dict]]:
    """Valide la carte et le nombre de séries de repères avant tout calcul."""
    profile = body.get("capture_profile")
    if profile not in PROFILES:
        raise ValueError("Choisis un profil de caméra.")
    venue = body["venue"]
    length, width = float(venue["length_m"]), float(venue["width_m"])
    if not (10 <= length <= 130 and 5 <= width <= 100):
        raise ValueError("Dimensions acceptées : 10 à 130 m de longueur, 5 à 100 m de largeur.")
    polygon = venue["pitch_polygon_m"]
    if len(polygon) < 4:
        raise ValueError("Le terrain doit avoir au moins quatre coins.")
    if profile in {"overhead", "panoramic"}:
        venue.pop("spot", None)
    if body.get("calibration_mode") == "indicative":
        body["landmarks"] = []
        return []
    groups: defaultdict[int, list[dict]] = defaultdict(list)
    for mark in body.get("landmarks", []):
        groups[int(mark["frame"])].append(mark)
    if any(len({mark["name"] for mark in series}) != len(series) for series in groups.values()):
        raise ValueError("Choisis des repères différents à chaque instant.")
    required = required_landmark_count(profile, bool(venue.get("spot")))
    if not groups or any(len(series) < required for series in groups.values()):
        raise ValueError(f"Il faut au moins {required} repères distincts à chaque instant choisi.")
    if duration_ms > 1000 and profile in {"broadcast", "handheld"} and len(groups) < 2:
        raise ValueError("Pose une deuxième série de repères à un autre instant de la vidéo.")
    if profile == "overhead":
        corners = {"corner_nw", "corner_ne", "corner_se", "corner_sw"}
        if any({mark["name"] for mark in series} != corners for series in groups.values()):
            raise ValueError("Pour la vue du dessus, choisis les quatre coins du terrain peint.")
    return list(groups.values())
