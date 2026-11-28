# Button

Labelled action buttons: primary (chalk), secondary, ghost and destructive.

- **primary**: the one main forward action of a screen: Complete set, Start workout, Done. Never two on one screen. Height `tap-primary` (56px); `size: 'lg'` (72px) for Complete set on the open screen; `size: 'cover'` (72px) on the cover.
- **secondary**: everything else a lifter taps often (Skip, Cancel in a dialog, Accept on a proposal).
- **ghost**: lower-weight alternatives beside a secondary (Skip warm-ups, Keep on a proposal).
- **destructive**: only for deleting data (Delete session). Red outline at rest, red fill while pressed. Always behind a confirm dialog or followed by an undo toast.

Props: `label`, `variant`, `icon` (an `EZ.icon` name), `size`, `block` (full width), `disabled`. The app attaches the click handler.

**Header actions** (Print, Settings, End workout, Delete session, Cancel, and back buttons) are all one style on every screen at both sizes: a `secondary` pill (`destructive` for Delete session) with an icon and a label, 48 px open / 72 px cover. A back button names where it goes (`‹ Today`, `‹ History`), not "Back". Ghost is for a lower-weight alternative beside a secondary, never for a header action.
