"""Build a self-contained, local-corrections-only beta from the current checkout."""
import gzip
import json
from pathlib import Path
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
out = root / "_beta"
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
for name in ("build_stash_index", "pack_index"):
    subprocess.run([sys.executable, f"scripts/{name}.py", "--extended"], cwd=root, check=True)

out.mkdir()
shutil.copytree(root / "js", out / "js")
shutil.copy2(root / "app.css", out)
data = out / "data"
data.mkdir()
for name in ["img", "historical", "wiki"]:
    if (root / "data" / name).exists():
        shutil.copytree(root / "data" / name, data / name)
for path in (root / "data").glob("*.json"):
    if path.name not in {"state.json", "stash-index.json", "stash-full.json"}:
        shutil.copy2(path, data)
shutil.copy2(root / "data/stash-v2.bin", data)
shutil.copy2(root / "data/stash-full.json", data / "stash-index.json")
packed = json.loads(gzip.decompress((data / "stash-v2.bin").read_bytes()))
combat = json.loads((data / "combat.json").read_bytes())["records"]
assert len(packed["entries"]) >= 5323 and len(combat) >= 1268
for name, url, *_ in packed["entries"]:
    assert url.startswith("data/") and (out / url).is_file(), name

html = (root / "index.html").read_text("utf8")
# Drop the production SDK and inline configuration together, before writing any file.
html = html[:html.index("<script")] + html[html.index('<script src="js/catalog.js">'):]
badge = (f'<div style="background:#172531;color:#fff;padding:9px;text-align:center;'
         f'font:600 15px system-ui"><strong style="color:#ffcb57">BETA</strong> · '
         f'Tibia Loot Analyzer · <code>{sha[:8]}</code> · korekty tylko na tym urządzeniu</div>')
html = html.replace("<body>", "<body>" + badge)
html = html[:html.index("<title>")] + f"<title>BETA {sha[:8]} · Tibia Loot Analyzer" + html[html.index("</title>"):]
(out / "index.html").write_text(html, encoding="utf8")
app = out / "js/app.js"
js = app.read_text("utf8")
js = js[:js.index("  function initStashCloud()")] + """
  function initStashCloud(){
    stashCloudStatus('BETA · Korekty są zapisywane lokalnie, bez wysyłania do produkcji.');
    const refresh=document.getElementById('stashCloudRefresh');
    if(refresh)refresh.hidden=true;
    return false;
  }
""" + js[js.index("  async function loadRemoteStashTemplates"):]
app.write_text(js, encoding="utf8")
for file in [out / "index.html", *out.glob("js/*.js")]:
    text = file.read_text("utf8").lower()
    assert not any(key in text for key in ["supabase.co", "sb_publishable_", "createclient(", "tibia_supabase_config"])
(out / "version.json").write_text(json.dumps(dict(commit=sha, variants=len(packed["entries"]), creatures=len(combat))))
print((out / "version.json").read_text())
