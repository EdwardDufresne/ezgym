# IconButton

A round icon button with its label always shown underneath; the ring screen's secondary actions (Pause, + Set, Swap, Skip).

Use it where four or five actions share a row. The label is never hidden: a control must say what it does. `size: 'cover'` gives the 72px disc for the cover. `active` fills the disc in ink (Resume while paused); `tone: 'red'` for deleting an AUX set. `hideLabel` is only for the close button in a sheet header, where the sheet title already names the context.
