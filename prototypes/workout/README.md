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
