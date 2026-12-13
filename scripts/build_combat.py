"""Rebuild local combat data from TibiaWiki and TibiaData. Run from repository root."""

import json, urllib.parse, urllib.request, time, concurrent.futures


def query(**kw):
    url = "https://tibia.fandom.com/api.php?" + urllib.parse.urlencode(
        dict(action="query", format="json", **kw)
    )
    for i in range(4):
        try:
            with urllib.request.urlopen(
                urllib.request.Request(
                    url,
                    headers={
                        "User-Agent": "TibiaLootInfo/1.0 (github.com/ciapaterito/tibia-loot-info)"
                    },
                ),
                timeout=25,
            ) as r:
                return json.load(r)["query"]
        except Exception as e:
            print(e, flush=True)
            time.sleep(2**i)
    raise RuntimeError()


def batch(ns):
    return query(
        prop="revisions", rvprop="content|ids", redirects=1, titles="|".join(ns)
    )


from pathlib import Path
import tempfile

with tempfile.TemporaryDirectory() as work:
    cache = Path(work)
    ns = [
        x["n"] for x in json.load(open("data/creatures.json", encoding="utf8"))["list"]
    ] + ["Monk of the Order"]
    for category in ("Bestiary Creatures", "Bosses"):
        params = {}
        while True:
            url = "https://tibia.fandom.com/api.php?" + urllib.parse.urlencode(
                dict(
                    action="query",
                    format="json",
                    list="categorymembers",
                    cmtype="page",
                    cmlimit=500,
                    cmtitle="Category:" + category,
                    **params,
                )
            )
            d = json.load(
                urllib.request.urlopen(
                    urllib.request.Request(
                        url,
                        headers={
                            "User-Agent": "TibiaLootInfo/1.0 (github.com/ciapaterito/tibia-loot-info)"
                        },
                    ),
                    timeout=30,
                )
            )
            ns.extend(e["title"] for e in d["query"]["categorymembers"])
            if "continue" not in d:
                break
            params = d["continue"]
    ns = list(dict.fromkeys(ns))
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for i, q in enumerate(
            pool.map(batch, [ns[i : i + 35] for i in range(0, len(ns), 35)])
        ):
            (cache / f"m{i}.json").write_text(json.dumps(q))

    def api(x):
        try:
            with urllib.request.urlopen(
                "https://api.tibiadata.com/v5/creature/" + x["r"], timeout=12
            ) as r:
                c = json.load(r)["creature"]
            return x["n"].lower(), {
                k: v
                for k, v in c.items()
                if k
                in "race be_summoned summoned_mana be_convinced convinced_mana be_paralysed see_invisible is_lootable immune strong weakness healed hitpoints experience_points".split()
            }
        except Exception:
            return x["n"].lower(), {}

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        d = dict(
            pool.map(
                api, json.load(open("data/creatures.json", encoding="utf8"))["list"]
            )
        )
        api = d
    from pathlib import Path
    import re

    existing = (
        json.loads(Path("data/combat.json").read_bytes())["records"]
        if Path("data/combat.json").exists()
        else {}
    )
    db = {}
    levels = dict(
        zip(
            "Harmless Trivial Easy Medium Hard Challenging".split(),
            [(25, 1), (250, 5), (500, 15), (1000, 25), (2500, 50), (5000, 100)],
        )
    )
    aliases = {}
    for file in sorted(cache.glob("m*.json")):
        d = json.load(open(file))
        for r in d.get("redirects", []):
            aliases[r["from"].lower()] = r["to"].lower()
        for p in d["pages"].values():
            if not p.get("revisions"):
                continue
            rev = p["revisions"][0]
            s = rev["*"]
            if "{{infobox creature" not in s.lower():
                continue
            fields = {
                k.lower(): v.strip()
                for k, v in re.findall(r"^\|\s*(\w+)\s*= *([^\n]*)", s, re.M)
            }

            def num(k):
                v = fields.get(k, "").rstrip("%")
                if re.fullmatch(r"-?\d+(\.\d+)?", v):
                    return float(v) if "." in v else int(v)

            if num("hp") is None or (
                p["title"].lower() not in existing
                and not fields.get("bestiarylevel")
                and fields.get("isboss", "").lower() != "yes"
            ):
                continue
            s = re.sub(r"\[\[(?:[^|\]]+\|)?([^\]]+)\]\]", r"\1", s)
            abilities = re.search(
                r"(?ims)^\| *abilities *= *(.*?)(?=^\| *\w+ *=|\Z)", s
            )
            ability_text = abilities.group(1) if abilities else ""
            a = []
            for t, args in re.findall(
                r"\{\{(Ability|Melee|Healing|Summon)\|([^{}]*)(?:\{|})",
                ability_text,
                re.I,
            ):
                parts = [
                    x.strip() for x in args.split("|") if "=" not in x and x.strip()
                ]
                kw = dict(x.strip().split("=", 1) for x in args.split("|") if "=" in x)
                title = parts.pop(0) if t.lower() == "ability" and parts else t
                if t.lower() == "summon" and parts:
                    title = (
                        "Summon "
                        + parts[0]
                        + (
                            " × " + parts[1]
                            if len(parts) > 1 and parts[1].isdigit()
                            else ""
                        )
                    )
                    parts = []
                if (
                    t.lower() == "healing"
                    and parts
                    and re.search("[a-zA-Z]", parts[0])
                    and not re.search("[0-9]", parts[0])
                ):
                    title = parts.pop(0)
                damage = kw.get("range") or next(iter(parts), None)
                if damage in ("?", "--", ""):
                    damage = None
                element = kw.get("element") or (parts[1] if len(parts) > 1 else None)
                if t.lower() == "healing":
                    element = "healing"
                if element in ("?", "--", "None"):
                    element = None
                a.append(
                    dict(
                        ability=title,
                        damage=damage,
                        element=element,
                        area=kw.get("area"),
                        condition=kw.get("condition"),
                    )
                )
            res = []
            for (
                e
            ) in "physical earth fire death energy holy ice drown hpdrain heal".split():
                v = num(e + ("mod" if e == "heal" else "dmgmod"))
                if v is not None:
                    res.append(
                        dict(
                            element={"hpdrain": "life drain", "heal": "healing"}.get(
                                e, e
                            ),
                            damageTaken=v,
                        )
                    )
            level = fields.get("bestiarylevel", "").title()
            occ = fields.get("occurrence", "").title()
            f = {k: num(k) for k in ["armor", "mitigation", "speed"]}
            if level in levels and occ in ("Common", "Uncommon", "Rare", "Very Rare"):
                kills, charm = levels[level]
                f.update(
                    level=level,
                    occurrence=occ,
                    kills=5 if occ == "Very Rare" else kills,
                    charm=(5 if level == "Harmless" else charm * 2)
                    if occ == "Very Rare"
                    else charm,
                )
            for key in [
                "bestiaryclass",
                "bosstiaryclass",
                "attacktype",
                "walksthrough",
                "walksaround",
                "paraimmune",
                "senseinvis",
                "pushable",
                "pushobjects",
                "illusionable",
                "isboss",
            ]:
                value = fields.get(key)
                if (
                    value
                    and value not in ("?", "--", "-")
                    and not any(c in value for c in "{}[]<>")
                ):
                    f[key] = value
            if num("runsat") is not None:
                f["runsat"] = num("runsat")
            name = p["title"]
            drops = []
            for text in re.findall(r"\{\{Loot Item\|([^{}]+)\}\}", s, re.I):
                values = [v.strip() for v in text.split("|")]
                amount = (
                    values.pop(0)
                    if len(values) > 1
                    and re.fullmatch(r"[\d,]+(?:[-–][\d,]+)?\??", values[0])
                    else None
                )
                item = values.pop(0)
                if (
                    not item
                    or item in ("?", "--", "Nothing")
                    or re.match(r"^\d+[-?]", item)
                ):
                    continue
                chance = next(
                    (
                        v
                        for v in values
                        if v.lower()
                        in (
                            "always",
                            "common",
                            "uncommon",
                            "semi-rare",
                            "rare",
                            "very rare",
                            "very common",
                        )
                        or re.fullmatch(r"\d+(?:\.\d+)?%", v)
                    ),
                    None,
                )
                drops.append([item, amount, chance])
            loot = list(dict.fromkeys(d[0] for d in drops))
            db[name.lower()] = dict(
                name=name,
                hitpoints=num("hp"),
                experience_points=num("exp"),
                fields=f,
                resistances=res,
                attacks=a,
                loot=loot,
                drops=drops,
                source=rev["revid"],
            )
            if fields.get("plural") and fields.get("isboss", "").lower() != "yes":
                aliases[fields["plural"].lower()] = name.lower()
    m = json.load(open("data/creatures.json", encoding="utf8"))["list"]
    aliases.update(
        {
            "butterflies": "butterfly (purple)",
            "nomad": "nomad (basic)",
            "monk": "monk (creature)",
            "northern pike": "northern pike (creature)",
            "sabreteeth": "sabretooth (creature)",
        }
    )
    for x in m:
        k = x["n"].lower()
        for v in [
            k.removesuffix("s"),
            k.replace("cyclopes ", "cyclops "),
            k.replace("priestesses", "priestess"),
            k.replace("sons of", "son of"),
        ]:
            if v in db:
                aliases[k] = v
    missing = []
    for x in m:
        k = x["n"].lower()
        if k not in db and aliases.get(k) not in db:
            missing.append(k)
    aliases = {k: v for k, v in aliases.items() if k not in db and v in db}
    print(
        len(db),
        len(missing),
        missing[:30],
        sum("charm" in x["fields"] for x in db.values()),
    )

    for key, entry in api.items():
        record = db.get(aliases.get(key, key))
        if record:
            if record["experience_points"] is not None and record[
                "experience_points"
            ] != entry.get("experience_points"):
                record["apiExp"] = entry.get("experience_points")
            for field, value in entry.items():
                if record.get(field) is None:
                    record[field] = value
    previous = Path("data/combat.json")
    if (
        missing
        or not all(api.values())
        or (
            previous.exists()
            and json.loads(previous.read_bytes())["records"].keys() - db.keys()
        )
    ):
        raise SystemExit("Incomplete refresh, keeping old files")
    Path("data/combat-catalog.json").write_text(
        json.dumps(
            [[v["name"], "wiki:" + k] for k, v in db.items() if not v.get("race")]
        )
    )
    Path("data/combat.json").write_text(
        json.dumps(dict(records=db, aliases=aliases), separators=(",", ":")),
        encoding="utf8",
    )
