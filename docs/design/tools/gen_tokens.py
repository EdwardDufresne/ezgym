import json
def c(name, val, usage): return {"name":name,"value":{"dark":val},"usage":usage}
colors = [
 c("bg","#000000","Page ground on every screen. True black: OLED pixels off, so the screen does not light the garage."),
 c("surface-1","#111113","Level 1: lift cards, list-row groups, the tab bar."),
 c("surface-2","#1c1c1f","Level 2: bottom sheets, dialogs, stepper and secondary buttons at rest."),
 c("surface-3","#2a2a2e","Level 3: pressed controls, the toast, selected chips."),
 c("line","#2c2c30","Hairline dividers between rows and around cards. Decorative only, never the sole boundary of a control."),
 c("line-strong","#6e6e76","Borders that carry meaning (ghost buttons, unselected chips, hollow warm-up dots, the ring track's end ticks). At least 3:1 on bg, surface-1 and surface-2."),
 c("ink","#f4f2ec","Primary text and numerals, on bg and every surface. Also completed set markers on the ring."),
 c("ink-2","#b9b6ae","Secondary text: set labels, units, the per-side plate list. On bg and every surface."),
 c("ink-3","#8b8982","Tertiary text and metadata (dates, 'last time'), todo set markers. On bg, surface-1 and surface-2; not on surface-3."),
 c("chalk","#ece8dd","THE primary action fill: Complete set, Start workout, Done. One per screen. Also the current-set halo and the ring's progress arc."),
 c("chalk-press","#c9c4b6","Pressed state of a chalk fill."),
 c("on-chalk","#000000","Text and icons on a chalk fill."),
 c("amrap","#b48cff","Reserved for AMRAP ('+') sets: the star marker, the '5+' reps field, the 'beat 8' target. As text on bg and surface-1/2/3. Never used for anything else."),
 c("amrap-dim","#6c579a","AMRAP marker before the set is reached (todo state) on the ring and set strip. Marks only, never text."),
 c("amrap-soft","#1f1630","Tinted ground behind AMRAP text (the AMRAP chip, the reps field while it is the AMRAP set)."),
 c("on-amrap","#000000","Text on an amrap fill."),
 c("red","#ff6359","Destructive actions (Delete session, delete AUX set) and 'missed' (AMRAP below its minimum). As text on bg and surfaces; as a fill with on-red text."),
 c("red-soft","#2e0f0d","Tinted ground behind red text: the missed reps field, the destructive button at rest."),
 c("on-red","#000000","Text on a red fill."),
 c("green","#45d483","'Add plates' highlight in the half-bar graphic and success (PR badge, saved). As text on bg and surfaces; as a fill with on-green text."),
 c("green-soft","#0d2618","Tinted ground behind green text (PR chip, 'add' badge)."),
 c("on-green","#000000","Text on a green fill."),
 c("scrim","rgba(0, 0, 0, 0.72)","Behind bottom sheets and dialogs. The workout under it stays faintly visible."),
 c("focus","{ink}","Keyboard/D-pad focus ring: 2px solid, offset 2px, on every surface."),
 c("plate-45","#3a9bf0","45 lb bumper (blue). Plate graphics only, never UI. Label in plate-ink-light."),
 c("plate-35","#f2c230","35 lb bumper (yellow). Plate graphics only. Label in plate-ink-dark."),
 c("plate-25","#34c25a","25 lb bumper (green). Plate graphics only. Label in plate-ink-light."),
 c("plate-15","#f07a22","15 lb bumper (orange; one pair). Plate graphics only. Label in plate-ink-dark."),
 c("plate-10","#ecece8","10 lb bumper (white). Plate graphics only. Label in plate-ink-dark."),
 c("plate-5","#c9cdd2","5 lb steel change plate (light grey). Plate graphics only. Label in plate-ink-dark."),
 c("plate-2-5","#8f969f","2.5 lb steel change plate (mid grey). Plate graphics only. Label in plate-ink-dark."),
 c("plate-1-25","#5f666f","1.25 lb steel change plate (dark grey). Plate graphics only. Label in plate-ink-light."),
 c("pb-black","#2b2b2e","PowerBlock 15–20 and 85–90 lb (black label). PowerBlock graphic only; drawn with a line-strong edge so it shows on black."),
 c("pb-white","#efefeb","PowerBlock 25–30 lb (white label). PowerBlock graphic only."),
 c("pb-purple","#9a52d6","PowerBlock 35–40 lb (purple label). PowerBlock graphic only; it sits near the amrap violet, which never appears in the same graphic."),
 c("pb-green","#3daa58","PowerBlock 45–50 lb (green label). PowerBlock graphic only."),
 c("pb-yellow","#f2d335","PowerBlock 55–60 lb (yellow label). PowerBlock graphic only."),
 c("pb-blue","#2f6fd6","PowerBlock 65–70 lb (blue label). PowerBlock graphic only."),
 c("pb-red","#e5483f","PowerBlock 75–80 lb (red label). PowerBlock graphic only."),
 c("plate-sleeve","#5d6168","Bar shaft, collar, sleeve and the pulley pin in the half-bar graphic."),
 c("plate-ink-light","#ffffff","Weight label on plate-45, plate-25 and plate-1-25."),
 c("plate-ink-dark","#000000","Weight label on plate-35, plate-15, plate-10, plate-5 and plate-2-5."),
]
def hx(s):
    s=s.lstrip('#'); return [int(s[i:i+2],16)/255 for i in (0,2,4)]
def lum(s):
    r=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in hx(s)]
    return 0.2126*r[0]+0.7152*r[1]+0.0722*r[2]
def cr(a,b):
    la,lb=lum(a),lum(b); return (max(la,lb)+0.05)/(min(la,lb)+0.05)
V={t["name"]:t["value"]["dark"] for t in colors}
grounds=["bg","surface-1","surface-2","surface-3"]
for fg in ["ink","ink-2","ink-3","amrap","red","green","line-strong","chalk"]:
    print(fg, " ".join(f"{g}:{cr(V[fg],V[g]):.2f}" for g in grounds))
for f,b in [("on-chalk","chalk"),("on-amrap","amrap"),("on-red","red"),("on-green","green"),("amrap","amrap-soft"),("red","red-soft"),("green","green-soft"),
            ("plate-ink-light","plate-1-25"),("plate-ink-dark","plate-15"),("plate-ink-dark","plate-5"),("plate-ink-dark","plate-2-5"),("plate-1-25","bg"),("plate-2-5","bg"),("plate-ink-light","plate-45"),("plate-ink-light","plate-25"),("plate-ink-dark","plate-35"),("plate-ink-dark","plate-10"),
            ("amrap-dim","bg"),("plate-45","bg"),("plate-25","bg"),("plate-sleeve","bg"),("ink-3","bg")]:
    print(f"{f} on {b}: {cr(V[f],V[b]):.2f}")
json.dump(colors, open("colors.json","w"))
