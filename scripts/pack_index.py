"""Generate a transport-only gzip index. Keep v1 for offline fallback and rebuilds."""

import base64
import gzip
import sys
import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"


def pack(e):
    pixels = bytearray(128)
    colors = {}
    for j, i in enumerate(e["idx"]):
        pixels[i // 8] |= 1 << (i % 8)
        colors[i] = bytes(e["rgb"][3 * j : 3 * j + 3])
    for i in sorted(colors):
        pixels.extend(colors[i])
    pixels.extend(e["quick"])
    return [e["n"], e["img"], e["f"], base64.b64encode(pixels).decode()]


if __name__ == "__main__":
    raw = (DATA / ("stash-full.json" if "--extended" in sys.argv else "stash-index.json")).read_bytes()
    index = json.loads(raw)
    # Catalog updates can add sprites between full index builds.
    if "--extended" not in sys.argv:
        items = json.loads((DATA / "items.json").read_text(encoding="utf8"))["items"]
        names = {e["n"] for e in index["entries"]}
        if any(name not in names and item.get("i") and (DATA / item["i"]).is_file()
               for name, item in items.items()):
            import subprocess
            subprocess.run([sys.executable, str(Path(__file__).with_name("build_stash_index.py"))], check=True)
            raw = (DATA / "stash-index.json").read_bytes()
            index = json.loads(raw)
    packed = dict(
        version=2, missing=index["missing"], entries=list(map(pack, index["entries"]))
    )
    data = gzip.compress(json.dumps(packed, separators=(",", ":")).encode(), mtime=0)
    (DATA / "stash-v2.bin").write_bytes(data)
    print("raw / gzip v1 / gzip v2:", len(raw), len(gzip.compress(raw)), len(data))
