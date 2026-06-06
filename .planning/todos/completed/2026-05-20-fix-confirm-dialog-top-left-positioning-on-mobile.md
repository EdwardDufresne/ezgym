---
created: 2026-05-20T00:00:00.000Z
title: Fix confirm dialog top-left positioning on mobile
area: ui
files:
  - frontend/index.html
---

## Problem

The delete-set confirmation popup (`#modal-confirm-action`, opened via `showConfirmDialog()`) appears
in the top-left corner on mobile. On desktop it is correctly centered. The `dialog` CSS
(frontend/index.html ~line 805) has no explicit centering — it relies on browser UA defaults.
Desktop Chrome/Firefox default to centering dialogs; mobile Safari/WebKit defaults to
`position: absolute; top: 0; left: 0`, which pins the dialog to the top-left of the scroll container.

## Solution

Add explicit centering to the `dialog` rule:

```css
dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  margin: 0;  /* prevent UA margin: auto from conflicting */
  /* existing: background, border, border-radius, color, max-width, padding, width */
}
```

`position: fixed` + `transform: translate(-50%, -50%)` is the canonical cross-browser fix for
`<dialog>` centering. Adding `margin: 0` prevents UA stylesheets that apply `margin: auto` from
shifting the computed position.
