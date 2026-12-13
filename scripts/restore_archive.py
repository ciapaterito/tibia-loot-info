"""Restore verified historical originals for local development and Pages."""

import base64
import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def restore():
    archive = ROOT / "archive"
    manifest = json.loads((archive / "sources.json").read_bytes())
    folder = ROOT / "data" / "historical"
    folder.mkdir(exist_ok=True)
    names = {}
    for part in sorted(archive.glob("items-*.gz")):
        for name, encoded in json.loads(gzip.decompress(part.read_bytes())).items():
            ids, same_file, digest = manifest[name]
            raw = base64.b64decode(encoded, validate=True)
            if not (ids or same_file) or hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError(name)
            (folder / (digest + ".gif")).write_bytes(raw)
            names[name] = "historical/" + digest + ".gif"
    if names.keys() != manifest.keys():
        raise ValueError("incomplete archive")
    (folder / "names.json").write_text(
        json.dumps(names, sort_keys=True), encoding="utf8"
    )
    return names


if __name__ == "__main__":
    print(len(restore()), "historical sprites")
