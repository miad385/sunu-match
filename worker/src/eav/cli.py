"""Interface en ligne de commande du worker.

Exemple, sans GPU ni modèle, sur une vraie vidéo de match :

    python -m eav.cli ingest --input match.mp4 --out ./sortie --pitch 105x68

Produit : master recollé, proxy d'analyse, HLS, vignettes, courbe d'ambiance
sonore et une liste de temps forts candidats dans highlights_candidates.json.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .config import PitchProfile
from .pipeline import run_ingest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="eav", description="Worker d'analyse SUNU MATCH")
    sub = parser.add_subparsers(dest="command", required=True)

    ing = sub.add_parser("ingest", help="recollage, proxy, HLS, vignettes, ambiance sonore")
    ing.add_argument("--input", "-i", action="append", required=True,
                     help="fichier vidéo (répéter l'option pour plusieurs segments)")
    ing.add_argument("--out", "-o", required=True, help="dossier de sortie")
    ing.add_argument("--pitch", default="105x68", help="dimensions du terrain, ex. 105x68 ou 40x20:small")
    ing.add_argument("--no-hls", action="store_true", help="ignorer la génération HLS (plus rapide)")

    args = parser.parse_args(argv)

    if args.command == "ingest":
        missing = [p for p in args.input if not Path(p).exists()]
        if missing:
            print(f"fichier introuvable : {', '.join(missing)}", file=sys.stderr)
            return 2
        result = run_ingest(
            inputs=args.input,
            out_dir=args.out,
            pitch=PitchProfile.parse(args.pitch),
            with_hls=not args.no_hls,
        )
        print(json.dumps(result.to_dict(), ensure_ascii=False, indent=2))
        return 0 if result.status == "done" else 1

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
