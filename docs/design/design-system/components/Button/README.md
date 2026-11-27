# Button

Labelled action buttons: primary (chalk), secondary, ghost and destructive.

- **primary**: the one main forward action of a screen: Complete set, Start workout, Done. Never two on one screen. Height `tap-primary` (56px); `size: 'lg'` (72px) for Complete set on the open screen; `size: 'cover'` (72px) on the cover.
- **secondary**: everything else a lifter taps often (Skip, Cancel in a dialog, Accept on a proposal).
- **ghost**: lower-weight alternatives beside a secondary (Skip warm-ups, Keep on a proposal).
- **destructive**: only for deleting data (Delete session). Red outline at rest, red fill while pressed. Always behind a confirm dialog or followed by an undo toast.

Props: `label`, `variant`, `icon` (an `EZ.icon` name), `size`, `block` (full width), `disabled`. The app attaches the click handler.
