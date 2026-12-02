"""Options JSON de la commande detect : en ligne ou depuis un fichier .json.

PowerShell 5.1 supprime les guillemets du JSON passé en ligne à un programme
natif et écrit les fichiers UTF-8 avec un BOM : le fichier doit donc être lu
correctement, BOM compris.
"""

from __future__ import annotations

from pathlib import Path

from eav.cli import _json_arg

CARTE = {"length_m": 105.5, "width_m": 67.5, "marking_template": "full_11"}


def test_json_en_ligne() -> None:
    assert _json_arg('{"length_m": 105.5}') == {"length_m": 105.5}


def test_json_depuis_un_fichier_avec_bom(tmp_path: Path) -> None:
    fichier = tmp_path / "carte.json"
    fichier.write_bytes(b"\xef\xbb\xbf" + b'{"length_m": 105.5, "width_m": 67.5, '
                        b'"marking_template": "full_11"}')
    assert _json_arg(str(fichier)) == CARTE


def test_chemin_inexistant_est_lu_comme_json(tmp_path: Path) -> None:
    import json

    import pytest

    with pytest.raises(json.JSONDecodeError):
        _json_arg(str(tmp_path / "absent.json"))
