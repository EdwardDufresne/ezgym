ezgym is a personal 5/3/1 logger for one lifter in a cold, dim home garage. It runs as an offline-first PWA on a Moto Razr+ 2024: the 411 × 964 inner screen when open, the 480 × 565 cover screen when closed. The phone sits propped about 1 m away. It is read at a glance between sets and tapped with one chalky finger. Every rule below serves that: **numbers first, one obvious tap, nothing hidden.**

## Principles

1. **The number is the interface.** Weight, reps and rest are the largest things on any workout screen. Labels exist to tell you which number you're looking at.
2. **One tap in the normal case.** The next action is always the chalk button. Corrections (‹ Back, steppers) are one more tap, never a menu.
3. **Iron, chalk and plates.** The UI is black and chalk-white. Plate colours are the only saturated colour field on screen, so the bar graphic reads like the real bar in the garage.
4. **Everything visible.** Every control is a labelled button. Swipe moves between lift cards and nothing else, and the cards also show dots.
5. **Interruptions are normal.** Paused and resumed states are calm and fully usable. Nothing takes over the screen.

## Voice and copy

- Speak like a training log: short, concrete, in the lifter's terms. "Complete set", "Skip warm-ups", "Squat TM 240 → 250", "beat 8".
- Sentence case for buttons and titles ("End workout", "Add accessory"). Uppercase only in the `caps` style for group labels (WARM-UP, WORK, FSL · FACE PULL).
- Numbers use the real notation: `205 × 5+`, `45 · 35` for plates per side, `3:30` for rest. Use × (not x), · between plates, → for a change, − on minus buttons.
- Questions only in confirm dialogs ("Delete this session?"). The confirm button repeats the verb ("Delete session"), the cancel names what stays ("Keep session").
- No exclamation marks, no emoji, no praise copy. A PR gets a green `PR` chip, not a sentence.

## Colour

One dark theme (**Garage**), true black ground for the OLED panel.

- Ground and elevation: `bg` (#000) → `surface-1` (cards, rows, tab bar) → `surface-2` (sheets, dialogs, stepper buttons) → `surface-3` (pressed, toast, selected). Elevation is these steps, never a drop shadow. `edge-sheet` and `edge-raised` add a hairline edge where a surface meets the scrim.
- Text: `ink` for numbers and primary text, `ink-2` for secondary, `ink-3` for metadata. All three pass 4.5:1 on `bg`, `surface-1` and `surface-2`; keep `ink-3` off `surface-3`.
- **`chalk` is the one primary action** (Complete set, Start workout, Done), with `on-chalk` text. Use it for exactly one control per screen. The current-set halo on the ring is also chalk. Everything else is a dark pill: header actions are `secondary` buttons with an icon and a label, and on/off settings are Toggles (surface-3 with a green dot), never chalk.
- **`amrap` belongs to AMRAP sets only**: the ★ marker, the `5+` reps field, "beat 8". `amrap-dim` is the marker before the set is reached; `amrap-soft` is the ground behind AMRAP text.
- **`red` means destructive or missed**, nothing else: Delete session, delete AUX set, an AMRAP below its minimum.
- **`green` means add plates or success**: the add highlight in the half-bar, the PR chip, a finished card's ✓ Done.
- Plate colours (`plate-45` … `plate-1-25`) appear only in plate graphics and plate pills. They are Edward's real plates: 45 blue, 35 yellow, 25 green, 15 orange, 10 white, 5 light grey; the change plates get darker as they get lighter (2.5 mid grey, 1.25 dark grey), so the small steel plates tell apart by shade as well as size. The UI accents sit away from the plate hues on purpose: chalk is neutral and amrap is violet, a hue no plate uses.
- Focus: a 2px solid `focus` ring (= `ink`) offset 2px, on every surface.

## Type

One family: **Archivo** (variable, OFL), self-hosted from `fonts/` so the app works offline. Tabular figures are on for the whole face (`"tnum" 1`), so numbers never jump.

- **Numerals** are condensed: add the `ez-num` class, which sets the width axis to 72 and tabular figures. Use `num-hero` (88px) for the weight in the ring centre on the open screen, `num-xl` (64px) for the cover's weight and the rest timer, `num-lg` (44px) for reps and TM figures, `num-md` (28px) for the next set and results, `num-sm` (18px) inline in rows.
- **Text** stays at normal width: `title` (28px) for screen titles and lift names, `heading` (20px) for sheets and dialogs, `label` (18px) for buttons and rows, `body` (16px) for running text, `meta` (14px) for dates and units, `caps` (12px, uppercase, 0.08em) for group labels and the tab bar.
- Nothing a lifter must read at 1 m during a set is smaller than `num-md`.

## Spacing, size and shape

- Spacing steps: `space-1` 4 · `space-2` 8 · `space-3` 12 · `space-4` 16 · `space-5` 24 · `space-6` 32 · `space-7` 48. `space-4` is the side gutter on both screens.
- Tap targets: `tap-primary` 56px and `tap-secondary` 48px on the open screen, `tap-cover` 72px for everything on the cover.
- Radius scale: `radius-s` 8 (chips, plate pills) · `radius-m` 14 (buttons, steppers, row groups, toast) · `radius-l` 22 (cards, sheets, dialogs) · `radius-full` (round icon buttons and set dots only).
- Cover geometry: everything lives in the top `cover-safe-h` (409px). The band below holds the two cameras and the flash; only the bottom-left zone (`cover-band-x` 12, `cover-band-w` 194) may hold controls, and only ✓ and ‹ Back on the ring screen. Mockups show the band with the `CoverBand` overlay.

## Iconography

One outline set drawn for ezgym: 24px grid, 2px stroke, round caps and joins, `currentColor`. It lives in the bundle as `EZ.icon(name)` and as files in the Icons group. Never mix in filled icons. Data markers are different: set dots, the AMRAP ★ on the ring and plate shapes are filled because they encode state, and they are drawn by the components, not taken from the icon set.

## Set markers

The same marker language is used on the ring, the lift card's set strip and anywhere else a set appears:

| Set | Marker |
|---|---|
| Empty bar | small hollow dot |
| Warm-up | hollow dot |
| Work | full dot |
| AMRAP | ★ in `amrap` |
| FSL | full dot, slightly smaller, linked to its partner |
| Superset partner (Face pull, row…) | rounded square, linked to its FSL |
| AUX (added) | diamond |

States: todo is `ink-3` (AMRAP: `amrap-dim`), done is `ink`, current gets the chalk halo, skipped is `surface-3` and struck through, missed is `red`. The ring runs clockwise from 12 o'clock with a visible gap and two ticks marking start and end.

## Plates

- The half-bar graphic (`HalfBar`) shows one sleeve with the heaviest plate innermost. Bumpers (45, 35, 25, 15, 10) are full diameter; 5, 2.5 and 1.25 are smaller steel plates. Thickness is proportional to the real plate. Every plate shows its weight.
- A plate change slides the removed plates off past the sleeve tip, ghosted and dashed, and outlines the added plates in `green`. Numbered steps give the order: remove from the outside in, then add heaviest first.
- The pulley variant replaces the bar shaft with the carriage and starts at 0 lb.
- `PowerBlock` draws a PowerBlock dumbbell set to a weight per hand in the colour code printed on the handle (15–20 black, 25–30 white, 35–40 purple, 45–50 green, and on up), with the 2.5 lb adder rods shown in the handle-base tubes. The `pb-*` colours appear only in that graphic.
- `PlateList` is the compact text version (`45 · 10 · 10 · 2.5`) in plate-coloured pills. Show it beside the graphic so the per-side load is readable even when the graphic is small.
- Inventory: 45 ×6, 35 ×2, 25 ×4, 15 ×2, 10 ×4, 5 ×4, 2.5 ×4, 1.25 ×2, bar 45. Loading uses pairs.

## Motion

Three durations: 120ms for press feedback, 220ms for a set completing and the ring progressing, 320ms for a card sliding in or a sheet opening; one ease-out curve. The toast's 8-second undo window shrinks as a bar. Nothing loops or decorates, and everything drops to instant under `prefers-reduced-motion`.

## Using the components

`components/bundle.js` defines `window.EZ`: plain functions that return HTML strings (no framework, matching ezgym's no-build ES-module front end). Load `tokens.css`, `components/bundle.css`, then the bundle; mount with `el.innerHTML = EZ.Button({ label: 'Complete set', variant: 'primary', icon: 'check', block: true })`. The components draw; the app owns state and events (attach listeners to the returned buttons). Hosts that mount components by global name (the Claude Design canvas) use the React adapters `EZ.X.<Component>`, which render the same HTML. `EZ.sample.squat(n)` returns the brief's sample squat sets with set `n` current, for mockups.
