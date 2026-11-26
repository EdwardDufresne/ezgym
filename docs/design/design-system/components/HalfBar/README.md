# HalfBar

The vector half-bar: one sleeve of the bar with its plates, heaviest innermost, sized in proportion.

Pass `plates` (inner to outer, per side). For a plate change pass the target load in `plates`, the new ones again in `add`, and the plates coming off in `remove` (inner to outer as they sat): removed plates are drawn past the sleeve tip, ghosted, the added ones outlined in `green`, and numbered steps give the order (outside in, then heaviest first). `steps: false` hides the numbers. `variant: 'pulley'` draws the pulley carriage instead of the bar and starts at 0 lb. The caption shows the total; `caption: false` drops it. Scale with the `--ez-hb-scale` custom property (1 = 1 SVG unit per px).
