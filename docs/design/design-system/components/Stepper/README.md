# Stepper

− value + for weight and reps; the only way to enter a number anywhere in ezgym.

- `kind: 'weight'`: value in `num-hero`, unit `lb`. The step is 5 lb on squat and deadlift and 2.5 lb on everything else; the app passes `step` for the button labels.
- `kind: 'reps'`: value in `num-lg`, step 1.
- `kind: 'amrap'`: pass `min` and `target`. At the minimum it reads `5+` in `amrap` with "beat 8" under it; above the minimum the number brightens; below it turns `red` and reads "missed · min 5".
- Buttons are `tap-primary` square; `size: 'cover'` makes them `tap-cover`. Used unchanged in History to correct a logged set.
- `size: 'compact'`: one 56px row with the value in `num-md` beside its unit or target; the ring screen's controls under the ring, where the ring centre already shows the big number.
