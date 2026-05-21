"""Spike 002 — T1_TABLE audit against user spec. Run with: python3 audit.py"""

SPEC = {
    1:  {"find_rm": 10, "basis": "tm",  "pct": 0.700, "reps": 6},
    2:  {"find_rm":  8, "basis": "tm",  "pct": 0.750, "reps": 5},
    3:  {"find_rm":  6, "basis": "tm",  "pct": 0.800, "reps": 4},
    4:  {"find_rm":  4, "basis": "tm",  "pct": 0.825, "reps": 3},
    5:  {"find_rm":  2, "basis": "tm",  "pct": 0.850, "reps": 2},
    6:  {"find_rm": None, "basis": None, "pct": None, "reps": None},  # REST — no T1
    7:  {"find_rm":  6, "basis": "rm",  "pct": 0.850, "reps": 3},
    8:  {"find_rm":  4, "basis": "rm",  "pct": 0.850, "reps": 2},
    9:  {"find_rm":  2, "basis": "rm",  "pct": 0.850, "reps": 1},
    10: {"find_rm":  5, "basis": "rm",  "pct": 0.900, "reps": 2},
    11: {"find_rm":  3, "basis": "rm",  "pct": 0.900, "reps": 1},
    12: {"find_rm":  1, "basis": None, "pct": None, "reps": None},   # 1RM test, no drops
}

CURRENT = {
    1:  {"find_rm": 10, "drop_set_basis": "tm",  "drop_set_pct": 0.70,  "reps_per_set": 6},
    2:  {"find_rm":  8, "drop_set_basis": "tm",  "drop_set_pct": 0.75,  "reps_per_set": 5},
    3:  {"find_rm":  6, "drop_set_basis": "tm",  "drop_set_pct": 0.80,  "reps_per_set": 4},
    4:  {"find_rm":  4, "drop_set_basis": "tm",  "drop_set_pct": 0.825, "reps_per_set": 3},
    5:  {"find_rm":  2, "drop_set_basis": "tm",  "drop_set_pct": 0.85,  "reps_per_set": 2},
    6:  {"find_rm":  1, "drop_set_basis": None,  "drop_set_pct": None,  "reps_per_set": None},
    7:  {"find_rm":  6, "drop_set_basis": "rm",  "drop_set_pct": 0.85,  "reps_per_set": 3},
    8:  {"find_rm":  4, "drop_set_basis": "rm",  "drop_set_pct": 0.85,  "reps_per_set": 2},
    9:  {"find_rm":  2, "drop_set_basis": "rm",  "drop_set_pct": 0.85,  "reps_per_set": 1},
    10: {"find_rm":  5, "drop_set_basis": "rm",  "drop_set_pct": 0.90,  "reps_per_set": 2},
    11: {"find_rm":  3, "drop_set_basis": "rm",  "drop_set_pct": 0.90,  "reps_per_set": 1},
    12: {"find_rm":  1, "drop_set_basis": None,  "drop_set_pct": None,  "reps_per_set": None},
}

issues = []
for w in range(1, 13):
    s, c = SPEC[w], CURRENT[w]
    mismatches = []
    if c["find_rm"] != s["find_rm"]:
        mismatches.append(f"find_rm: {c['find_rm']} → {s['find_rm']}")
    if c["drop_set_basis"] != s["basis"]:
        mismatches.append(f"basis: {c['drop_set_basis']} → {s['basis']}")
    if c["drop_set_pct"] != s["pct"]:
        mismatches.append(f"pct: {c['drop_set_pct']} → {s['pct']}")
    if c["reps_per_set"] != s["reps"]:
        mismatches.append(f"reps: {c['reps_per_set']} → {s['reps']}")
    status = "✓" if not mismatches else f"✗  {'; '.join(mismatches)}"
    print(f"Week {w:2d}: {status}")
    if mismatches:
        issues.append((w, mismatches))

print()
print(f"Result: {len(issues)} issue(s) found" if issues else "Result: all weeks match ✓")
