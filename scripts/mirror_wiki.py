"""Cache square Wiki sprites, retaining the last good copy on CDN errors."""

import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image, ImageSequence

DATA = Path(__file__).resolve().parents[1] / "data"
stop = Event()


def mirror(pair):
    name, url = pair
    if stop.is_set() or not url.startswith(
        "https://static.wikia.nocookie.net/tibia/images/"
    ):
        return "skipped"
    target = DATA / "wiki" / (hashlib.sha256(name.encode()).hexdigest() + ".gif")
    try:
        req = Request(
            url,
            headers={
                "User-Agent": "TibiaLootInfo/1.0 (github.com/ciapaterito/tibia-loot-info)"
            },
        )
        with urlopen(req, timeout=15) as response:
            raw = response.read(8_000_001)
        if len(raw) > 8_000_000:
            return "oversize"
        with Image.open(io.BytesIO(raw)) as im:
            if im.size != (32, 32) or im.format not in ("GIF", "PNG"):
                return "invalid"
            for frame in ImageSequence.Iterator(im):
                frame.load()
            if im.format == "PNG":
                # Store single-frame PNGs losslessly under their correct MIME type.
                target = target.with_suffix(".png")
        if target.exists() and target.read_bytes() == raw:
            return "unchanged"
        tmp = target.with_suffix(".tmp")
        tmp.write_bytes(raw)
        tmp.replace(target)
        return "updated"
    except HTTPError as exc:
        if exc.code in (403, 429):
            stop.set()
        return str(exc.code)
    except (OSError, ValueError):
        return "unavailable"


if __name__ == "__main__":
    from collections import Counter

    (DATA / "wiki").mkdir(exist_ok=True)
    items = json.loads((DATA / "wiki-items.json").read_text(encoding="utf8"))
    with ThreadPoolExecutor(4) as pool:
        counts = Counter(pool.map(mirror, items.items()))
    print(counts)
    if stop.is_set():
        print("::warning::Wiki CDN denied access. Keeping cached sprites.")
