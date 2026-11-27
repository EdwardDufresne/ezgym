# Design-system tools

Run from this folder. Sources live in `../design-system/` (the Claude Design System artifact's `project/` files).

- `python3 gen_tokens.py && python3 gen_tokens2.py`: colour tokens (with a WCAG contrast printout) → `../design-system/tokens.json`. Edit colours in `gen_tokens.py`.
- `python3 gen_previews.py`: writes every `components/<Comp>/preview.html` (except Cover and PowerBlock, which are hand-written).
- `python3 mkcss.py && node shoot.js ../design-system [Comp,Comp]`: renders previews to `shots/` with the local `tokens.local.css` (not committed). Delete `tokens.local.css` afterwards.

Publishing to the artifact (https://claude.ai/artifact/2aHUh8WiRDv4rZW7cqpRxt) is done by Claude with the Artifact tool, not from here.
