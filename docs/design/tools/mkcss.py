import json
t=json.load(open("../design-system/tokens.json"))
o=[":root, [data-theme=\"dark\"] {"]
for c in t["color"]["tokens"]:
    v=c["value"]["dark"]; v=("var(--"+v[1:-1]+")") if v.startswith("{") else v
    o.append(f"  --{c['name']}: {v};")
for s in t["shadow"]["tokens"]: o.append(f"  --{s['name']}: {s['value']};")
o.append("}\n:root {")
for fam in ["spacing","radius","size"]:
    for s in t[fam]["tokens"]: o.append(f"  --{s['name']}: {s['value']};")
for k,v in t["type"]["families"].items(): o.append(f"  --font-{k}: {v};")
o.append("}")
for g in t["type"]["groups"]:
    for s in g["styles"]:
        ls=f" letter-spacing: {s['letterSpacing']};" if "letterSpacing" in s else ""
        o.append(f".{s['name']} {{ font-family: var(--font-sans); font-size: {s['fontSize']}; line-height: {s['lineHeight']}; font-weight: {s['fontWeight']};{ls} }}")
for f in t["type"]["fonts"]:
    o.append(f"@font-face {{ font-family: \"{f['family']}\"; src: url(\"{f['file']}\") format(\"woff2\"); font-weight: {f['weight']}; font-style: normal; font-feature-settings: {f['features']}; }}")
open("../design-system/tokens.local.css","w").write("\n".join(o))
