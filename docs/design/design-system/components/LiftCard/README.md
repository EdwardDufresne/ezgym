# LiftCard

One lift in the workout deck: name, a set-structure strip, the top set and the last result.

The strip is a skyline of the lift's sets: bar height follows the set's weight, warm-ups are darker than work sets, the AMRAP bar is violet with a ★, and each FSL bar stands beside its partner's hollow bar with a bracket underneath. A line under the strip fills as sets are done. Pass `name`, `sets` (with `weight`), `topWeight`, `top`, `topAmrap`, `last`; for a finished lift `done: true`, `result` and `resultTone: 'green'` when the AMRAP beat its target. `kind: 'add'` draws the deck's last card, "Add accessory". The deck (swipe plus position dots) is the app's; tapping a card opens its ring screen.
