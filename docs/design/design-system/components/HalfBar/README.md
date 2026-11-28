# HalfBar

The vector half-bar: one sleeve of the bar with its plates, heaviest innermost, sized in proportion. The SVG is drawn 1:1 in px, so text keeps its real size (labels 15 px, step numbers 14 px) at any width.

## Props

- `plates` – the load, inner to outer, per side.
- `add` – the new plates among `plates` (outlined in `green`, numbered).
- `remove` – plates coming off, inner to outer as they sat. Drawn past the sleeve tip, ghosted and dashed, labels struck. Each gets its own slot wide enough for its step number.
- `width` – px width to fill (min 200). Designed for 220 to 379.
- `fitTo` – the heaviest per-side load of the lift. Plate thickness is scaled so that load fills the sleeve, so the scale stays put from set to set.
- `height` – optional px budget for the whole SVG (step row + plates + label rows). Plates take what the rows leave. If that falls under 56 px the rows are cut back first (4 attempts: 2 step rows and 3 label rows, then 2/2, 1/2, 1/1), items sliding sideways instead, before the plates shrink further (floor 36 px). Without `height` the plates are `min(150, 0.36 × width)` tall.
- `variant: 'pulley'` draws the pulley carriage instead of the bar and starts at 0 lb.
- `steps: false` hides the numbers; `caption: false` drops the figcaption (total lb). `labels: false` drops the weight under each plate and the space it takes, for when a PlateList sits beside the graphic.

## Rows

- Labels sit in a row under the plates (one line, more if neighbours would touch, with a thin leader line back to the plate).
- Step numbers sit in a row above: removes 1..n outermost first, then adds heaviest first. Close neighbours stack onto a second line.
- Green marks only plates being added. Colours come from the `plate-*` tokens.
