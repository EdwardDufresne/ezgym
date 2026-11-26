import json
colors=json.load(open("colors.json"))
T=lambda n,v,u:{"name":n,"value":v,"usage":u}
st=lambda n,fs,lh,fw,u,sample,ls=None:dict({"name":n,"fontSize":fs,"lineHeight":lh,"fontWeight":fw,"usage":u,"sample":sample},**({"letterSpacing":ls} if ls else {}))
tokens={
 "name":"ezgym","version":1,
 "color":{"themes":[{"id":"dark","name":"Garage (dark)"}],"tokens":colors},
 "type":{
  "fonts":[{"family":"Archivo","file":"fonts/Archivo-Variable-latin.woff2","weight":"100 900","style":"normal","features":"\"tnum\" 1"}],
  "families":{"sans":"Archivo, \"Arial Narrow\", system-ui, sans-serif"},
  "groups":[
   {"name":"Numerals","family":"sans","styles":[
     st("num-hero","88px",0.9,800,"The set's weight in the ring centre on the open screen. Condensed (wdth 72): use the ez-num class, which adds it.","205"),
     st("num-xl","64px",0.92,800,"Weight in the ring centre on the cover; the rest timer.","152.5"),
     st("num-lg","44px",1,750,"Reps in the stepper, the TM figures on a proposal card.","5+"),
     st("num-md","28px",1.05,700,"Next set under the ring (205 × 5+), AMRAP results on Workout complete.","205 × 5+"),
     st("num-sm","18px",1.15,700,"Inline figures in rows: history results, block TMs, plate counts.","240 → 250")]},
   {"name":"Text","family":"sans","styles":[
     st("title","28px","32px",800,"Screen titles (Today, History, Program) and the lift name on a card.","Squat","-0.01em"),
     st("heading","20px","24px",700,"Sheet and dialog titles, card headers.","End workout?"),
     st("label","18px","22px",650,"Button and row labels.","Complete set"),
     st("body","16px","22px",450,"Running text: dialog bodies, proposal reasons, the session note.","You average 4:10 rest on squat work sets."),
     st("meta","14px","18px",500,"Metadata: dates, 'last time', units next to a number.","Tue 24 Nov · Session A"),
     st("caps","12px","16px",750,"Uppercase group labels (WARM-UP, WORK, FSL) and the tab bar labels.","FSL · FACE PULL","0.08em")]}]},
 "spacing":{"tokens":[
   T("space-1","4px","Inside chips; between a number and its unit."),
   T("space-2","8px","Between related controls in a row; icon-to-label gap."),
   T("space-3","12px","Inner padding of rows and chips; gap in a button stack."),
   T("space-4","16px","Screen side gutter (both screens) and card padding."),
   T("space-5","24px","Between sections on a screen."),
   T("space-6","32px","Above the primary action; around the ring."),
   T("space-7","48px","Top of a screen under the status area.")]},
 "radius":{"tokens":[
   T("radius-s","8px","Chips, plate pills, badges."),
   T("radius-m","14px","Buttons, steppers, list-row groups, the toast."),
   T("radius-l","22px","Lift cards, bottom sheets (top corners), dialogs."),
   T("radius-full","999px","Round icon buttons and set dots only.")]},
 "shadow":{"note":"Elevation on true black is carried by surface steps (surface-1 to 3), not by shadows. These two edges are the only shadows.","tokens":[
   T("edge-sheet","0 -1px 0 0 #2c2c30","Top hairline on a bottom sheet so its edge reads against the scrim."),
   T("edge-raised","0 0 0 1px #2c2c30","Hairline ring on dialogs and the toast.")]},
 "size":{"note":"Hard geometry from the Razr+ 2024 (CSS px).","tokens":[
   T("tap-primary","56px","Minimum height of a primary control on the open screen."),
   T("tap-secondary","48px","Minimum height of a secondary control on the open screen."),
   T("tap-cover","72px","Minimum size of any control on the cover screen."),
   T("tabbar-h","64px","Tab bar height, plus the bottom safe-area inset."),
   T("open-w","411px","Open (inner) screen viewport width."),
   T("open-h","964px","Open (inner) screen viewport height."),
   T("cover-w","480px","Cover screen viewport width."),
   T("cover-h","565px","Cover screen viewport height."),
   T("cover-safe-h","409px","Cover safe area height (y 0–409). Ring, numbers and top controls live here."),
   T("cover-band-x","12px","Left edge of the cover band's usable zone."),
   T("cover-band-w","194px","Width of the cover band's usable zone (x 12–206, y 409–565). Holds only ✓ and ‹ Back.")]}
}
json.dump(tokens,open("../design-system/tokens.json","w"),indent=1,ensure_ascii=False)
