"""Synthetic fixtures, or read a directory of user screenshots without uploading."""

from pathlib import Path
from PIL import Image, ImageDraw
import json, re, sys, subprocess, tempfile, os

root = Path(__file__).resolve().parents[1]
os.chdir(root)


def generate(folder):
    glyphs = dict(
        re.findall(r"'([0-9,])':'([#.|]+)'", Path("js/app.js").read_text("utf8"))
    )
    names = [
        "Acorn",
        "Dragon Ham",
        "Steel Shield",
        "Gold Coin",
        "White Pearl",
        "Orichalcum Pearl",
        "Club",
        "Bag",
        "Backpack",
        "Magic Sword",
    ]
    items = json.loads(Path("data/items.json").read_bytes())["items"]
    paths = json.loads(Path("data/historical/names.json").read_bytes())
    img = Image.new("RGB", (202, 92), (68, 68, 68))
    labels = []
    for i, n in enumerate(names):
        x = 7 + 37 * (i % 5)
        y = 7 + 37 * (i // 5)
        draw = ImageDraw.Draw(img)
        draw.line([(x, y + 34), (x, y), (x + 34, y)], fill=(23, 23, 23))
        icon = Image.open("data/" + (paths.get(n) or items[n]["i"])).convert("RGBA")
        img.paste(icon, (x + 2, y + 2), icon)
        q = ["1", "27", "300", "99", "48", "56", "1234", "789", "10", "912"][i]
        labels.append([n, q])
        right = x + 32
        for c in reversed(q):
            rows = glyphs[c].split("|")
            right -= len(rows[0])
            for v, line in enumerate(rows):
                for u, ch in enumerate(line):
                    if ch == "#":
                        draw.point((right + u, y + 23 + v), fill=(191, 191, 191))
            right -= 1
    for scale in [75, 100, 125, 150, 175, 200]:
        for ext in ["png", "jpg"]:
            file = folder / f"{scale}.{ext}"
            img.resize(
                tuple(round(s * scale / 100) for s in img.size),
                Image.Resampling.NEAREST,
            ).save(file, quality=90)
            file.with_suffix(".json").write_text(json.dumps(labels))


with tempfile.TemporaryDirectory() as tmp:
    folder = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(tmp)
    if len(sys.argv) == 1:
        generate(folder)
    entries = []
    for p in sorted(folder.iterdir()):
        if p.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
            continue
        im = Image.open(p).convert("RGBA")
        raw = Path(tmp) / str(len(entries))
        raw.write_bytes(im.tobytes())
        lab = p.with_suffix(".json")
        entries.append(
            [
                p.name,
                str(raw),
                *im.size,
                json.loads(lab.read_bytes()) if lab.exists() else [],
            ]
        )
    if not entries:
        sys.exit("No screenshot files")
    subprocess.run(
        [os.environ.get("NODE", "node"), "tests/screens.cjs"]
        + (["--synthetic"] if len(sys.argv) == 1 else []),
        input=json.dumps(entries),
        text=True,
        check=True,
    )
