# SetRing

One lift's sets as markers on a ring, the centre of the ring screen.

Pass `sets` (each `{kind, state, group}`; kinds bar, warmup, work, amrap, fsl, partner, aux; states todo, current, done, skipped, missed) and optional `centre` HTML (the steppers and plates while lifting, `TimerDisplay` while resting). The ring starts at 12 o'clock and runs clockwise; a gap with two ticks marks start and end. Group labels (`WARM-UP`, `WORK`, `FSL · FACE PULL`) are set along the outside of the ring. FSL sets and their superset partner are joined by a short link. The progress arc runs from the start to the current set. Pass `labels: false` for card-size rings: the group labels are dropped and the viewBox is cropped to the ring (the dots and the centre get about 15% more room). Give each ring on a page a unique `id` (it namespaces the label paths). Fills its container's width up to 380px.

Every set is a `<g class="ez-ring-set" data-i="<index>">` with a transparent hit circle, so the app can make a tap on a dot open that set (the ring screen opens it for editing, like Back).
