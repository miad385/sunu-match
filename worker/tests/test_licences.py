"""Test de licence (D-18) : les modèles interdits ne doivent jamais réapparaître.

Échoue si une dépendance ou un fichier du worker fait apparaître une
bibliothèque sous licence incompatible avec le SaaS propriétaire :
- la variante « plus » de RF-DETR (licence PML 1.0) ;
- la bibliothèque de détection AGPL-3.0 d'Ultralytics.

Les chaînes interdites sont reconstruites caractère par caractère pour que ce
fichier de test ne se détecte pas lui-même.
"""
from __future__ import annotations

import importlib.metadata
from pathlib import Path

WORKER_ROOT = Path(__file__).resolve().parent.parent

# Chaînes interdites, reconstruites pour éviter l'auto-détection.
FORBIDDEN = [
    "rfdetr" + "_" + "plus",   # PML 1.0 (D-18)
    "ultra" + "lytics",        # AGPL-3.0 (interdit absolu, AGENTS.md)
]

# Extensions analysées dans le worker (code, config, documentation).
SCANNED_SUFFIXES = {".py", ".toml", ".txt", ".cfg", ".ini", ".md"}


def _contenu_fichiers() -> dict[str, str]:
    """Lit les fichiers de code et de dépendances du worker."""
    contenus: dict[str, str] = {}
    for path in WORKER_ROOT.rglob("*"):
        if not path.is_file() or path.suffix not in SCANNED_SUFFIXES:
            continue
        rel = path.relative_to(WORKER_ROOT).as_posix()
        if any(part in {".venv", "__pycache__", ".pytest_cache"} for part in path.parts):
            continue
        if path.samefile(Path(__file__)):
            continue  # ce fichier ne se scanne pas lui-même
        contenus[rel] = path.read_text(encoding="utf-8", errors="replace").lower()
    return contenus


def test_aucun_import_interdit_dans_le_code() -> None:
    """Aucun module Python du worker n'importe une bibliothèque interdite."""
    violations = []
    for rel, contenu in _contenu_fichiers().items():
        if not rel.endswith(".py"):
            continue
        for ligne in contenu.splitlines():
            code = ligne.split("#", 1)[0]  # les commentaires documentent l'interdit
            for interdit in FORBIDDEN:
                if f"import {interdit}" in code or f"from {interdit}" in code:
                    violations.append(f"{rel} importe {interdit!r}")
    assert not violations, "Import interdit détecté : " + "; ".join(violations)


def test_aucune_dependance_interdite_declaree() -> None:
    """pyproject.toml ne déclare aucune dépendance interdite."""
    pyproject = (WORKER_ROOT / "pyproject.toml").read_text(encoding="utf-8").lower()
    for ligne in pyproject.splitlines():
        code = ligne.split("#", 1)[0]
        for interdit in FORBIDDEN:
            assert interdit not in code, (
                f"Dépendance interdite déclarée dans pyproject.toml : {interdit!r} (D-18)"
            )


def test_aucun_paquet_interdit_installe() -> None:
    """Aucun paquet installé dans l'environnement n'est interdit (D-18)."""
    installes = {d.metadata["Name"].lower().replace("-", "_") for d in importlib.metadata.distributions()}
    for interdit in FORBIDDEN:
        assert interdit not in installes, (
            f"Paquet interdit installé : {interdit!r} (licence incompatible, D-18)"
        )


def test_opencv_variante_unique() -> None:
    """opencv-python (graphique) et opencv-python-headless ne doivent jamais
    cohabiter : deux distributions qui écrivent le même module cv2, dans un
    ordre non garanti (E-035, point de contrôle de Claude)."""
    installes = {d.metadata["Name"].lower() for d in importlib.metadata.distributions()}
    assert not ({"opencv-python", "opencv-python-headless"} <= installes), (
        "opencv-python et opencv-python-headless sont installés ensemble : "
        "réinstalle trackers avec --no-deps (docs/worker/LANCER-LE-WORKER.md)"
    )
