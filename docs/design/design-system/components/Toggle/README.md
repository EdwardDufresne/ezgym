# Toggle

The one on/off switch, used for every setting that is simply on or off (Rest buzz, Keep screen awake, the house-dashboard notifications).

- **On**: `surface-3` with ink "On" and a green dot. **Off**: transparent with a `line-strong` outline and "Off" in `ink-2`. Never chalk: chalk is the one primary button of a screen, and a column of chalk "On" pills dilutes it.
- 48 px tall on the open screen, 72 px on the cover (`size: 'cover'`). It is a real `<button role="switch">`; the app attaches the click handler and flips `on`.
- Props: `on`, `label` (accessible name), `size`.
- Write the setting's label and one line of meta beside it in the row; describe what happens when it is on ("Vibrate when rest reaches the target"), not the toggle itself.
