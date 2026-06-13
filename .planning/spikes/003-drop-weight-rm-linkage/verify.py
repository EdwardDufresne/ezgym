"""Spike 003 — Drop weight calculation verification. Run with: python3 verify.py"""

def round_to_5(v): return round(v / 5) * 5

TM = 285

WEEKS = {
    1:  {"find_rm": 10, "basis": "tm", "pct": 0.700, "reps": 6, "sets": 3},
    2:  {"find_rm":  8, "basis": "tm", "pct": 0.750, "reps": 5, "sets": 3},
    3:  {"find_rm":  6, "basis": "tm", "pct": 0.800, "reps": 4, "sets": 3},
    4:  {"find_rm":  4, "basis": "tm", "pct": 0.825, "reps": 3, "sets": 3},
    5:  {"find_rm":  2, "basis": "tm", "pct": 0.850, "reps": 2, "sets": 4},
    7:  {"find_rm":  6, "basis": "rm", "pct": 0.850, "reps": 3, "sets": 5},
    8:  {"find_rm":  4, "basis": "rm", "pct": 0.850, "reps": 2, "sets": 5},
    9:  {"find_rm":  2, "basis": "rm", "pct": 0.850, "reps": 1, "sets": 5},
    10: {"find_rm":  5, "basis": "rm", "pct": 0.900, "reps": 2, "sets": 3},
    11: {"find_rm":  3, "basis": "rm", "pct": 0.900, "reps": 1, "sets": 3},
}

print("Block 1 — TM-based drops:")
for w in [1, 2, 3, 4, 5]:
    cfg = WEEKS[w]
    drop = round_to_5(TM * cfg["pct"])
    print(f"  Wk {w}: {drop} lbs × {cfg['reps']} reps × {cfg['sets']} sets")

print("\nBlock 2 — RM-based drops (RM=280 lbs):")
for w in [7, 8, 9, 10, 11]:
    cfg = WEEKS[w]
    rm = 280
    drop = round_to_5(rm * cfg["pct"])
    print(f"  Wk {w}: {drop} lbs × {cfg['reps']} reps × {cfg['sets']} sets")

print("\nEdge cases:")
# Failed attempt
rm, pct = 285, 0.85
print(f"  Failed attempt — star weight={rm}, pct={pct}: drop={round_to_5(rm*pct)} lbs ✓")
# Non-round weight
rm = 282
print(f"  Non-round weight={rm}, pct=0.85: drop={round_to_5(rm*0.85)} lbs ✓")
