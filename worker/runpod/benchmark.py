"""Compare deux traitements d'une source de 90 minutes et rapproche la facture HT."""
from __future__ import annotations

import argparse
import json
import math
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from dispatch import payload_for, run_remote, storage


def read(path: Path):
    """Lit un manifeste ou un relevé JSON local."""
    return json.loads(path.read_text("utf-8-sig"))


def write(path: Path, value):
    """Sauvegarde les mesures hors dépôt."""
    path.write_text(json.dumps(value, indent=2, allow_nan=False), encoding="utf-8")


def iou(a, b):
    """Calcule l'IoU de deux boîtes xyxy."""
    overlap = math.prod(max(0, min(a[i + 2], b[i + 2]) - max(a[i], b[i])) for i in range(2))
    area = sum(math.prod(max(0, box[i + 2] - box[i]) for i in range(2)) for box in (a, b))
    return overlap / (area - overlap) if area > overlap else 0.0


def score(annotations, predictions, cls):
    """Mesure précision et rappel à IoU 0,5 avec correspondance un à un."""
    if annotations.keys() != predictions.keys():
        raise ValueError("Les annotations doivent correspondre aux vrais indices échantillonnés")
    tp = fp = fn = 0
    for frame, labels in annotations.items():
        unmatched = [label["xyxy"] for label in labels if label["cls"] == cls]
        for prediction in sorted(predictions[frame], key=lambda box: -box["conf"]):
            if prediction["cls"] != cls:
                continue
            box = [prediction[key] for key in ("x1", "y1", "x2", "y2")]
            matches = [iou(box, label) for label in unmatched]
            if matches and max(matches) >= 0.5:
                unmatched.pop(matches.index(max(matches)))
                tp += 1
            else:
                fp += 1
        fn += len(unmatched)
    if not tp + fn:
        raise ValueError(f"Annotations positives manquantes pour {cls}")
    return {"precision": tp / (tp + fp) if tp + fp else 0.0, "recall": tp / (tp + fn),
            "tp": tp, "fp": fp, "fn": fn}


def assess(report, ledger, rate):
    """Calcule le coût complet avec les écritures de facturation confirmées."""
    runs = report["runs"]
    if not rate.is_finite() or rate <= 0:
        raise ValueError("Taux USD/XOF invalide")
    per_run = {}
    for mode, run in runs.items():
        entry = ledger[run["id"]]
        if not entry.get("evidence"):
            raise ValueError("Référence Billing Explorer requise")
        usd = {key: Decimal(str(entry[key])) for key in
               ("gpu_usd_ht", "runpod_storage_usd_ht", "r2_usd_ht", "other_usd_ht")}
        seconds = Decimal(str(entry["gpu_billed_seconds"]))
        if any(not value.is_finite() or value < 0 for value in usd.values()) or not seconds.is_finite() or seconds <= 0:
            raise ValueError("Usage ou montant de facturation invalide")
        total = sum(usd.values())
        per_run[mode] = {"gpu_billed_seconds": str(seconds),
                         "usd_ht": str(total), "fcfa_ht": str(total * rate),
                         "breakdown_usd_ht": {name: str(value) for name, value in usd.items()},
                         "billing_evidence": entry["evidence"]}
    report["billing"] = per_run
    report["usd_to_xof"] = str(rate)
    report["combined_trial_usd_ht"] = str(sum(Decimal(run["usd_ht"]) for run in per_run.values()))
    report["combined_trial_fcfa_ht"] = str(Decimal(report["combined_trial_usd_ht"]) * rate)
    fp16 = Decimal(per_run["fp16"]["fcfa_ht"])
    report["thresholds"] = {
        "under_500_fcfa_ht": fp16 < 500,
        "at_target_375_fcfa_ht": fp16 <= 375,
        "precision_and_recall_within_2pp": all(
            delta >= -0.02 for by_class in report["delta_fp16_minus_fp32"].values()
            for delta in by_class.values()
        ),
    }
    return report


def run(config, path):
    """Soumet deux essais asynchrones, avec les mêmes données et réglages."""
    import os

    s3 = storage()
    bucket = os.environ["SUNU_R2_OUTPUT_BUCKET"]
    annotations = config["annotations"]
    if not annotations:
        raise ValueError("Aucune image annotée")
    options = {**config["options"], "annotated_frames": [int(frame) for frame in annotations]}
    report = {"runs": {}, "match_type": config["match_type"], "billing": None}
    for mode in ("fp32", "fp16"):
        prefix = f"benchmarks/{uuid4()}/{mode}/"
        job = run_remote(payload_for(s3, config["source_key"], prefix, {**options, "precision": mode}))
        # Conserve une trace même si le job échoue ou si une annotation ne concorde pas.
        run_data = {"id": job["id"], "status": job["status"],
                    "delay_ms": job.get("delayTime"), "execution_ms": job.get("executionTime")}
        report["runs"][mode] = run_data
        write(path, report)
        if job["status"] != "COMPLETED" or "error" in job["output"]:
            raise RuntimeError(f"Essai {mode} échoué, voir {path}")
        output = job["output"]
        inference = output["summary"]["inference"]
        if not 89 * 60 <= inference["duration_s"] <= 91 * 60:
            raise ValueError("Source attendue : entre 89 et 91 minutes")
        response = s3.get_object(Bucket=bucket, Key=prefix + "predictions.json")
        with response["Body"] as body:
            predictions = json.load(body)
        run_data.update({"infer": inference, "transfer": output["transfer"],
                         "accuracy": {cls: score(annotations, predictions, cls) for cls in ("player", "ball")}})
        write(path, report)
    first = report["runs"]["fp32"]["accuracy"]
    second = report["runs"]["fp16"]["accuracy"]
    report["delta_fp16_minus_fp32"] = {
        cls: {metric: second[cls][metric] - first[cls][metric] for metric in ("precision", "recall")}
        for cls in first
    }
    write(path, report)


def main():
    """Lance les essais ou rapproche la facture d'un rapport existant."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    trial = commands.add_parser("run")
    trial.add_argument("manifest", type=Path)
    trial.add_argument("report", type=Path)
    bill = commands.add_parser("bill")
    bill.add_argument("report", type=Path)
    bill.add_argument("ledger", type=Path)
    bill.add_argument("--usd-to-xof", required=True, type=Decimal)
    args = parser.parse_args()
    if args.command == "run":
        run(read(args.manifest), args.report)
    else:
        write(args.report, assess(read(args.report), read(args.ledger), args.usd_to_xof))


if __name__ == "__main__":
    main()
