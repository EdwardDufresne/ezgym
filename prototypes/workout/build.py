#!/usr/bin/env python3
"""Build the workout prototype into one self-contained HTML file: dist/workout-session.html.

Inlines the design system (tokens as CSS, the font as a data URI, bundle.css, bundle.js) and the sample lifts.
Run from anywhere: python3 prototypes/workout/build.py
"""
import base64, json, re, pathlib
HERE = pathlib.Path(__file__).resolve().parent
DS = HERE.parents[1] / "docs" / "design" / "design-system"

def tokens_css():
    t = json.loads((DS / "tokens.json").read_text())
    o = [':root, [data-theme="dark"] {']
    for c in t["color"]["tokens"]:
        v = c["value"]["dark"]; v = "var(--" + v[1:-1] + ")" if v.startswith("{") else v
        o.append(f"  --{c['name']}: {v};")
    for s in t["shadow"]["tokens"]: o.append(f"  --{s['name']}: {s['value']};")
    o.append("}\n:root {")
    for fam in ("spacing", "radius", "size"):
        for s in t[fam]["tokens"]: o.append(f"  --{s['name']}: {s['value']};")
    for k, v in t["type"]["families"].items(): o.append(f"  --font-{k}: {v};")
    o.append("}")
    for g in t["type"]["groups"]:
        for s in g["styles"]:
            ls = f" letter-spacing: {s['letterSpacing']};" if "letterSpacing" in s else ""
            o.append(f".{s['name']} {{ font-family: var(--font-sans); font-size: {s['fontSize']}; line-height: {s['lineHeight']}; font-weight: {s['fontWeight']};{ls} }}")
    for f in t["type"]["fonts"]:
        data = base64.b64encode((DS / f["file"]).read_bytes()).decode()
        o.append(f'@font-face {{ font-family: "{f["family"]}"; src: url(data:font/woff2;base64,{data}) format("woff2"); font-weight: {f["weight"]}; font-style: normal; font-feature-settings: {f["features"]}; }}')
    return "\n".join(o)

def lifts():
    ez = (HERE / "data" / "ezdata.js").read_text()
    data = json.loads(re.search(r"window\.EZDATA = (\{.*?\});\n", ez, re.S).group(1))
    L = {l["key"]: l for l in data["lifts"]}
    def repartner(lift, name, grp, w, r1, r2, plates, eq):
        n = 0
        for s in lift["sets"]:
            if s["kind"] == "fsl": s["group"] = "FSL · " + grp
            if s["kind"] == "partner":
                n += 1; s.update(label=f"{name} {n}", group="FSL · " + grp, weight=w, reps=r1, repsMax=r2, plates=plates, equipment=eq)
    # no pulley while the rack is in use: squat pairs with the PowerBlock row, bench with the face pull
    repartner(L["squat"], "One-arm row", "ROW", 50, 10, 12, None, "powerblock")
    repartner(L["bench"], "Face pull", "FACE PULL", 40, 12, 15, [10, 10], "pulley")
    sq = dict(L["squat"], top="205 × 5+", topWeight=205, amrap=True)
    be = dict(L["bench"], top="152.5 × 5+", topWeight=152.5, amrap=True)
    lr = dict(L["lateral_raise"], name="Lateral raise", accessory=True, equipment="powerblock", top="3 × 15–20", topWeight=15, amrap=False)
    for s in lr["sets"]: s["group"] = "LATERAL RAISE"
    return [sq, be, lr]

def main():
    scr = sorted((HERE / "src" / "screens").glob("*.js"))   # _core.js sorts first
    scripts = "".join("<script>/* %s */\n%s\n</script>\n" % (f.name, f.read_text()) for f in scr)
    for f in scr: assert "</script" not in f.read_text().lower(), f.name + " must not contain </script"
    t = (HERE / "src" / "head.html").read_text() + scripts + (HERE / "src" / "body.html").read_text()
    js = (DS / "components" / "bundle.js").read_text(); css = (DS / "components" / "bundle.css").read_text()
    assert "</script" not in js.lower(), "bundle.js must not contain </script"
    t = (t.replace("/*@@TOKENS@@*/", tokens_css()).replace("/*@@BUNDLECSS@@*/", css)
          .replace("/*@@BUNDLEJS@@*/", js).replace("/*@@LIFTS@@*/", json.dumps(lifts(), ensure_ascii=False)))
    out = HERE / "dist" / "workout-session.html"; out.parent.mkdir(exist_ok=True); out.write_text(t)
    print(out, len(t))

if __name__ == "__main__":
    main()
