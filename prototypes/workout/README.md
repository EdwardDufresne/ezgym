# PROTOTYPE: ezgym workout (lift cards + ring screen)

Throwaway prototype that answers: do the lift cards and the ring screen work together in the garage?
It is not the app. The pure logic modules (`RingLogic` in `src/head.html`, `SessionLogic` in `src/body.html`)
are the parts worth lifting into real code later; the page around them is disposable.

- `src/head.html`: page shell, styles, `RingLogic` (one lift's sets: complete, back/edit, skip, + Set, AUX, rest timer, swap, steppers).
- `src/body.html`: `SessionLogic` (cards ↔ ring, Android back dialogs, Today root, end workout) and the rendering + demo drawer.
- `data/ezdata.js`: Session A sample data (plates from the ezgym plate engine with the 15 lb pair).
- `build.py` → `dist/workout-session.html` (one self-contained file: design system, font and data inlined).
- `test/*.test.js`: Playwright tap-throughs at 411×964 (open) and 480×565 (cover). Run: `node test/<file> "$PWD"` after building; each prints a log and `errors: none`.
- `deploy.sh`: copies the build to the folder https://ezgym-proto.dufresne.fun serves.

The design system it renders with is `docs/design/design-system/` (components in `components/bundle.js`, a plain-JS
`window.EZ` that returns HTML strings). Design-system tools are in `docs/design/tools/`.

## Screens (all wired into one app)

Boots on **Today**. Tabs (Today / History / Program) show only on tab roots, never during a workout (cards, ring, complete).

| Screen | File | Notes |
|---|---|---|
| Today | `src/screens/today.js` | Start / Resume / Done-for-today card, proposals (Accept / Keep; cover reviews one at a time), gear to Settings |
| History | `src/screens/history.js` | list, session detail, correct a set, delete a session |
| Program | `src/screens/program.js` | block timeline, block detail (past sessions show results), per-lift TM history |
| Settings | `src/screens/settings.js` | plates, rest targets, weight increments, default accessory per slot |
| Workout complete + pickers | `src/screens/complete.js` | results vs beat N, PR, proposals (accessory double progression; TM proposals at cycle end (+10 lower, +5 upper) and in the week-1 calibration (AMRAP @ 2 RIR, reps + 2, capped ±10%), Accept / Hold), swap/add sheets, Done |
| Swipe helper | `src/screens/_swipe.js` | `Swipe.attach(root, {name: {enabled, exclude, index, count, step, commit(dir)}})` + markup `data-swipe="name"` / `data-swipe-track data-x`; used by the card deck and the ring screen. Full API in the file's header comment (this is how Today's review cards plug in) |
| Registry | `src/screens/_core.js` | `Screens` contract, shared seed data (`app`) |

Loop: Today > Start > cards > ring > End > Complete > Done > Today (done + next + new proposals), History (new session on top),
Program (past session with results; accepted TM proposal in TM history). Android back: sheets/edits close first, sub-screens pop,
History/Program roots go to Today, Today asks "Close ezgym?", cards ask "Leave the workout?" (Today then shows Resume).

## Run

`python3 build.py`, open `dist/workout-session.html`. `?at=<screen>` boots straight into a screen: `today`, `history`, `program`,
`settings`, `cards`. The PROTOTYPE tab (top centre) opens the demo drawer with walkthroughs (e.g. "Big day (TM proposal)").
Tests: `for t in test/*.test.js; do node $t "$PWD"; done`. `test/app-flow.test.js` covers the whole loop and writes `shots/app-*.png`.
