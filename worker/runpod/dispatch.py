"""Distribue la file Lovable au worker local ou à RunPod Serverless."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import boto3
import httpx
from botocore.config import Config

ARTIFACTS = ("summary.json", "tracks.parquet", "detections.parquet", "predictions.json", "web-results.zip")


def storage():
    """Ouvre le client R2 privé du serveur d'orchestration."""
    return boto3.client("s3", endpoint_url="https://" + os.environ["SUNU_R2_HOST"],
                        region_name="auto", config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
                        aws_access_key_id=os.environ["SUNU_R2_ACCESS_KEY_ID"],
                        aws_secret_access_key=os.environ["SUNU_R2_SECRET_ACCESS_KEY"])


def payload_for(s3, source, prefix, options):
    """Prépare des droits R2 limités aux objets d'une seule tentative."""
    def sign(method, bucket, key):
        return s3.generate_presigned_url(method, Params={"Bucket": bucket, "Key": key}, ExpiresIn=18_000)

    inputs, outputs = os.environ["SUNU_R2_INPUT_BUCKET"], os.environ["SUNU_R2_OUTPUT_BUCKET"]
    names = [*ARTIFACTS[:3]]
    if options.get("annotated_frames"):
        names.append("predictions.json")
    if options.get("web_results"):
        names.append("web-results.zip")
    return {"version": 1, "source_url": sign("get_object", inputs, source), "options": options,
            "put_urls": {name: sign("put_object", outputs, prefix + name) for name in names}}


def runpod_api():
    """Prépare le client pour un endpoint Serverless de type file."""
    endpoint = os.environ["SUNU_RUNPOD_ENDPOINT"]
    return httpx.Client(base_url=f"https://api.runpod.ai/v2/{endpoint}/", timeout=30,
                        headers={"Authorization": "Bearer " + os.environ["RUNPOD_API_KEY"]})


def run_remote(payload, *, remote_id=None, on_submitted=None):
    """Attend un job RunPod asynchrone et conserve ses mesures d'exécution."""
    with runpod_api() as api:
        job_id = remote_id
        if job_id is None:
            submission = api.post("run", json={"input": payload, "policy": {
                "executionTimeout": 14_400_000, "ttl": 18_000_000,
            }})
            submission.raise_for_status()
            job_id = submission.json()["id"]
            if on_submitted is not None:
                on_submitted(job_id)
        print(f"RunPod job {job_id}", flush=True)
        deadline = time.monotonic() + 4 * 3600
        try:
            while time.monotonic() < deadline:
                try:
                    response = api.get(f"status/{job_id}")
                    response.raise_for_status()
                except httpx.TransportError:
                    time.sleep(5)
                    continue
                job = response.json()
                if job["status"] not in ("IN_QUEUE", "IN_PROGRESS"):
                    return job
                time.sleep(5)
        except BaseException:
            if on_submitted is None and remote_id is None:
                api.post(f"cancel/{job_id}")
            raise
        api.post(f"cancel/{job_id}")
        raise TimeoutError("Délai RunPod dépassé")


def enqueue(rpc, s3, video_id, source: Path, options):
    """Publie un instantané de la vidéo et des réglages depuis un serveur autorisé."""
    from uuid import UUID

    video_id = str(UUID(video_id))
    options = {**options, "precision": "fp16"}
    options.pop("annotated_frames", None)
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    revision = hashlib.sha256((digest + json.dumps(options, sort_keys=True, allow_nan=False)).encode()).hexdigest()
    key = f"videos/{video_id}/{revision}/source"
    s3.upload_file(str(source), os.environ["SUNU_R2_INPUT_BUCKET"], key)
    return rpc("sunu_enqueue", p_video=video_id, p_revision=revision,
               p_input={"source_key": key, "options": options})


def execute(provider, s3, job):
    """Exécute le même contrat et contrôle la présence des sorties avant publication."""
    body = job["input"]
    prefix = f"jobs/{job['id']}/attempts/{job['token']}/"
    payload = payload_for(s3, body["source_key"], prefix, body["options"])
    if provider == "local":
        from handler import handler

        result = handler({"input": payload})
    else:
        remote = run_remote(payload)
        if remote["status"] != "COMPLETED":
            raise RuntimeError(f"RunPod {remote['status']}")
        result = remote["output"]
    if "error" in result or set(result["artifacts"]) != set(ARTIFACTS[:3]):
        raise RuntimeError("Analyse incomplète")
    bucket = os.environ["SUNU_R2_OUTPUT_BUCKET"]
    keys = {name: prefix + name for name in result["artifacts"]}
    for key in keys.values():
        if not s3.head_object(Bucket=bucket, Key=key)["ContentLength"]:
            raise RuntimeError("Artefact R2 vide")
    return {"artifacts": keys, "summary": result["summary"], "transfer": result["transfer"]}


def dispatch(rpc, s3, provider):
    """Renouvelle le bail jusqu'à la publication atomique de la tentative."""
    with ThreadPoolExecutor(max_workers=1) as pool:
        while True:
            try:
                job = rpc("sunu_claim", p_provider=provider)
            except httpx.HTTPError:
                time.sleep(10)
                continue
            if not job:
                time.sleep(5)
                continue
            lease = {"p_job": job["id"], "p_token": job["token"]}
            future = pool.submit(execute, provider, s3, job)
            refreshed = time.monotonic()
            retained = True
            while not future.done():
                time.sleep(2)
                if not retained or time.monotonic() - refreshed < 30:
                    continue
                try:
                    retained = rpc("sunu_lease", **lease, p_action="heartbeat")
                    refreshed = time.monotonic()
                except httpx.HTTPError:
                    time.sleep(5)
            try:
                result = future.result()
            except Exception as error:  # noqa: BLE001 - une tentative doit rendre son bail
                print(f"Job {job['id']}: {type(error).__name__}", flush=True)
                action, result = "retry", None
            else:
                action = "complete"
            if retained:
                try:
                    rpc("sunu_lease", **lease, p_action=action, p_result=result)
                except httpx.HTTPError:
                    print(f"Job {job['id']}: clôture à vérifier, reprise par expiration", flush=True)


def main():
    """Démarre un consommateur ou soumet une vidéo depuis un environnement de confiance."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    consume = commands.add_parser("consume")
    consume.add_argument("provider", choices=("local", "runpod"))
    submit = commands.add_parser("enqueue")
    submit.add_argument("video_id")
    submit.add_argument("source", type=Path)
    submit.add_argument("options", type=Path)
    args = parser.parse_args()
    base = os.environ["SUNU_SUPABASE_URL"].rstrip("/")
    key = os.environ["SUNU_SUPABASE_SERVICE_ROLE_KEY"]
    with httpx.Client(base_url=base + "/rest/v1/rpc/", timeout=20, headers={
        "apikey": key, "Authorization": "Bearer " + key,
    }) as api:
        def rpc(name, **params):
            response = api.post(name, json=params)
            response.raise_for_status()
            return response.json()

        s3 = storage()
        if args.command == "enqueue":
            print(enqueue(rpc, s3, args.video_id, args.source, json.loads(args.options.read_text("utf-8-sig"))))
        else:
            dispatch(rpc, s3, args.provider)


if __name__ == "__main__":
    main()
