# EmptyState

What a screen shows when there is nothing to list yet, or it could not load. A `surface-1` card with a 56 px outline icon disc, a 20 px heading and one 16 px sentence. Never a bare grey paragraph on black, which reads as a missing render.

- Heading says what is empty ("No sessions yet", "History is offline"); the sentence says what happens next ("The first one shows here once it has synced.").
- `icon` is any `EZ.icon` name that matches the screen (history for History, print for Paper copy). `size: 'compact'` tightens the padding for a card inside a list or a sheet.
- A retry, when there is one, is a normal secondary Button under the card, not part of it.
