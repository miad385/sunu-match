"""Vérifie les droits R2 de l’Alpha avec de petits objets de recette isolés."""
from __future__ import annotations

import argparse
from getpass import getpass
import os
import time
from uuid import uuid4

from botocore.exceptions import ClientError
import httpx

from dispatch import storage

INPUT = "sunu-match-netlify-input"
OUTPUT = "sunu-match-netlify-output"
MARKER = b"sunu-match-alpha-r2"


def check():
    """Exerce les deux buckets Alpha et vérifie l’isolement des accès signés."""
    s3 = storage()
    key = f"security-check/{uuid4()}/fixture.txt"
    objects = []

    def signed(method, bucket, *, seconds=60, object_key=key):
        return s3.generate_presigned_url(method, Params={"Bucket": bucket, "Key": object_key},
                                         ExpiresIn=seconds)

    def expect(response, accepted, assertion):
        if response.status_code not in accepted:
            raise ValueError(f"{assertion} : HTTP {response.status_code}")

    try:
        s3.put_object(Bucket=INPUT, Key=key, Body=MARKER)
        objects.append(INPUT)
        with httpx.Client(timeout=20, follow_redirects=False, trust_env=False) as http:
            get_url = signed("get_object", INPUT)
            response = http.get(get_url)
            expect(response, {200}, "Lecture signée")
            if response.content != MARKER:
                raise ValueError("Le contenu lu diffère de la preuve")
            expect(http.put(get_url, content=b"wrong"), {400, 401, 403}, "Écriture refusée sur le lien de lecture")
            other_key = get_url.replace("fixture.txt", "autre.txt", 1)
            expect(http.get(other_key), {400, 401, 403}, "Modification de clé refusée")

            put_url = signed("put_object", OUTPUT)
            expect(http.get(put_url), {400, 401, 403}, "Lecture refusée sur le lien d’écriture")
            expect(http.put(put_url, content=MARKER), {200}, "Écriture signée")
            objects.append(OUTPUT)
            if s3.head_object(Bucket=OUTPUT, Key=key)["ContentLength"] != len(MARKER):
                raise ValueError("Taille de l’objet écrit inattendue")

            expired = signed("get_object", INPUT, seconds=1)
            time.sleep(3)
            expect(http.get(expired), {400, 401, 403}, "Lien expiré refusé")
        try:
            s3.list_objects_v2(Bucket="sunu-match-videos", MaxKeys=0)
        except ClientError as error:
            if error.response.get("ResponseMetadata", {}).get("HTTPStatusCode") not in (401, 403):
                raise ValueError("Impossible de prouver l’isolement du bucket historique") from None
        else:
            raise ValueError("Le jeton peut lire le bucket historique")
    finally:
        for bucket in objects:
            s3.delete_object(Bucket=bucket, Key=key)


def main():
    """Lit les identifiants du coffre d’exécution ou de deux invites masquées."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prompt", action="store_true")
    args = parser.parse_args()
    os.environ.setdefault("SUNU_R2_HOST", "8e6c1a57c68a1084e32aee06e19a91b2.r2.cloudflarestorage.com")
    if args.prompt:
        os.environ["SUNU_R2_ACCESS_KEY_ID"] = getpass("Access Key ID R2 : ").strip()
        os.environ["SUNU_R2_SECRET_ACCESS_KEY"] = getpass("Secret Access Key R2 : ").strip()
    try:
        check()
    except (KeyError, ClientError, httpx.HTTPError) as error:
        # Les exceptions peuvent inclure une URL signée. Éviter sa restitution.
        raise SystemExit(f"Vérification R2 interrompue ({type(error).__name__})") from None
    print("R2 : lecture et écriture ciblées, autre clé, autre méthode, expiration et isolement vérifiés.")


if __name__ == "__main__":
    main()
