# ezgym — Claude Design brief

Paste this whole document into Claude Design (in the Claude app: a chat with Output > Design, or the Artifacts tab > Design). It gives the requirements; the look is yours to shape there.

## 1. What this is

ezgym is a personal strength-training app for one lifter (Edward). It runs Jim Wendler's 5/3/1 "Training with a Newborn" program in a home garage gym. It is an offline-first web app (PWA), installed fullscreen on a **Moto Razr+ 2024** flip phone. It is used on two screens: the big inner screen when open, and the small outer cover screen when closed.

**Conditions of use:**
- Cold, dim garage. Chalky or cold hands.
- The phone is propped up about 1 m away. It is read at a glance between sets and tapped with one finger.
- A newborn at home, so sessions get interrupted and resumed.
- About 25 sets are logged per session. Logging must take one tap in the normal case.
- No keyboard anywhere, except one optional note at the end of a workout (open screen only).

## 2. Design language

**Goal:** a strong, uniform design language that is Edward's own. It should be clean, confident and consistent, and must not look like generic AI output.

**Quality bar:**
- Boostcamp, Strong and Hevy are the reference for how mature workout apps feel. Do not copy any of them.

**Theme:**
- Dark theme only, with true-black backgrounds (an OLED screen in a dim garage).
- High contrast for reading at 1 m.

**Colour:**
- One primary accent for the main action (complete set).
- One distinct accent reserved for AMRAP sets.
- Red only for destructive actions and "missed".
- Green only for "add plates" and success.
- Plate colours are their own fixed palette (see 2a). The UI accents must not clash with them.

**Type:**
- Numerals are the hero: weights, reps and timers must be readable at 1 m.
- Use tabular figures so numbers don't jump.
- Use one type family with a clear scale.

**Shape and icons:**
- One corner-radius scale, one icon set (outline or filled, not mixed) and one elevation model.
- Every control looks like what it does. Nothing relies on hidden gestures. Swipe is only used to move between lift cards, and those cards also show arrows or dots.

**Motion:**
- Short and purposeful: a set completing, a card sliding in, the ring progressing.
- No decorative animation.

**Deliverable 1, a design system** (create it in a chat; it is saved as a design-system artifact):
- Colour, type, spacing, radius and elevation tokens.
- Components with preview cards: buttons (primary, secondary, destructive, icon), stepper, set dots and ring, lift card, tab bar, list row, bottom sheet, dialog, toast, chip, proposal card, timeline, timer display, plate and half-bar graphic.

### 2a. Plates

Plate colours will match Edward's real plates; he will send a photo. Until then, use the standard pound colour coding: 55 red, 45 blue, 35 yellow, 25 green, 10 white. Use steel grey for the change plates 5, 2.5 and 1.25.

**Plate inventory** (total plates; loading uses pairs):

| Plate | 45 | 35 | 25 | 10 | 5 | 2.5 | 1.25 |
|---|---|---|---|---|---|---|---|
| Count | 6 | 2 | 4 | 4 | 4 | 4 | 2 |

The bar is 45 lb.

**The half-bar graphic:**
- High-quality vector (SVG) showing one sleeve of the bar with its plates.
- Heaviest plates innermost.
- Plate diameter and thickness are proportional:
  - 10–45 lb are full-diameter bumpers of varying thickness.
  - 5, 2.5 and 1.25 are smaller-diameter steel plates.
- Each plate shows its weight.
- **Plate changes:** plates to add are highlighted, and plates to remove are shown ghosted or struck. Order matters: Edward removes from the outside in, then adds heaviest first.
- **Pulley:** the same graphic in a variant for the plate-loaded pulley. It has two loading sides like a barbell, but no bar weight, so it starts at 0 lb.

## 3. Devices and hard geometry

| | Open (inner) screen | Closed (cover) screen |
|---|---|---|
| Viewport (CSS px, fullscreen) | 411 × 964 | 480 × 565 |
| Pixel ratio | 2.625 | 2.25 |
| Safe area | full | top 480 × 409 |
| Smallest tap target | 56 px primary, 48 px secondary | 72 px |

**Cover camera band:**
- The cover's bottom 156 px (y 409–565) holds two camera lenses and a flash, measured on the device.
- **Lenses:** circles of 104 px diameter with top-left corners at (265, 431) and (368, 431).
- **Flash:** a circle of 34 px diameter at (222, 465).
- The only usable part of the band is the bottom-left, x 12–206 and y 409–565, about 194 × 140 px. It holds at most two buttons: ✓ and ‹ Back on the ring screen.
- Nothing else may sit in the band.

**Both screens:** every screen below needs a version for each screen size. The cover is the primary surface during a workout: closing the phone mid-workout shows the ring screen.

## 4. Data the screens show

**Program:** 5/3/1 in blocks. Leader 1 → Leader 2 (5's PRO + 5×5 FSL) → 7th-week deload → Anchor (5/3/1 with AMRAP "+" sets at 2 RIR, then FSL) → TM test. Sessions alternate:
- **A** = Squat + Bench
- **B** = Deadlift + Press

**Training max (TM):** each main lift has one, and percentages come from it. TM changes are proposed by the app and accepted or held by Edward.

**A lift in a session:**
- Empty bar, then warm-ups (usually 3), then 3 work sets. The last work set may be AMRAP, e.g. "205 × 5+", with a target "beat 8" from last time.
- Then 5 FSL sets ("First Set Last", lighter volume).
- During FSL, an accessory superset partner alternates with each FSL set: FSL 1 → Face pull 1 → FSL 2 …
- Every set has a weight, reps and the plates per side.

**Accessories:** for example Face pull 5 × 12–15 (pulley), One-arm PowerBlock row 5 × 10–12, Lateral raise 3 × 15–20. Rep ranges use double progression.

**Sample session to use in mockups** (Session A, Leader 1, week 1; TMs squat 240, bench 180):

| Squat set | Weight × reps | Plates per side |
|---|---|---|
| Bar | 45 × 5 | — |
| Warm-up 1 | 95 × 5 | 25 |
| Warm-up 2 | 115 × 5 | 25 · 10 |
| Warm-up 3 | 145 × 3 | 45 · 5 |
| Work 1 | 155 × 5 | 45 · 10 |
| Work 2 | 180 × 5 | 45 · 10 · 10 · 2.5 |
| Work 3 | 205 × 5+ (AMRAP, beat 8) | 45 · 35 |
| FSL 1–5 | 155 × 5 | 45 · 10 |

Each FSL set is followed by a Face pull set of 12–15.

| Bench set | Weight × reps |
|---|---|
| Warm-ups | 70 × 5, 95 × 5, 105 × 3 |
| Work | 117.5 × 5, 135 × 5, 152.5 × 5+ (AMRAP) |
| FSL 1–5 | 117.5 × 5 |

Each bench FSL set is followed by a One-arm row set of 10–12. The session ends with Lateral raise 3 × 15–20.

## 5. Screens

### 5.1 Home: Today tab

The home screen has a bottom tab bar: **Today · History · Program**. The tab bar hides during a workout.

**Today shows:**
- **Start card:** the next workout ("Session A · Squat + Bench · Leader 1, week 1"). If a workout is in progress, the card resumes it.
- **Proposal cards, when pending.** Each has Accept / Keep:
  - TM bumps: "Squat TM 240 → 250"
  - rest-target suggestions: "Squat work: you average 4:10 → 4:00?"
  - accessory weight bumps: "Face pull: hit 15 on all sets → 40 lb?"
- **A gear** that opens Settings.

### 5.2 Home: History tab

- **List of past sessions:** date, session, and the main AMRAP results.
- **Session detail:** opens with all sets. Any weight or reps can be corrected with the same steppers used during a workout.
- **Delete session:** needs a confirm dialog.

### 5.3 Home: Program tab

- **Timeline of blocks** with "you are here".
- **Tapping a block** shows its sessions: past ones with results, future ones with their prescribed weights. It also shows the TM used.
- **Per-lift TM history**, e.g. squat 240 → 250 → 260.

### 5.4 Cards screen (the workout's lifts)

**Layout:**
- One card per lift in the day's workout, swipeable left and right (Tinder-like deck), with position dots or arrows.
- Tapping a card opens its ring screen.

**Each card shows:**
- The lift name.
- A **visual of the set structure, not text.** Warm-ups look lighter than work sets, the AMRAP set has its accent and ★, and FSL plus its superset partner is visibly paired.
- The top set (e.g. 205 × 5+), the last result, and progress so far.

**States:**
- A finished card keeps a ✓ and the results, and stays swipeable.
- The deck ends with a **"+ Add accessory"** card that opens the accessory picker (5.7).

**Header:** **End workout**, with a confirm dialog. Ending goes to Workout complete.

### 5.5 Ring screen (one lift's sets)

The main workout surface.

**The ring:**
- The lift's sets drawn as dots around a ring with a clear start and end:
  - warm-ups: small hollow dots
  - work sets: full dots
  - AMRAP: ★ in the AMRAP accent
  - FSL and the superset partner: visibly paired and labelled
  - AUX sets: their own marker
- The current set is highlighted.

**Centre, lifting state:**
- **Weight** with −/+. The step is 5 lb on squat and deadlift, and 2.5 lb on everything else including accessories.
- **Reps** with −/+, step 1.
- The plates for this set: half-bar graphic plus the per-side list.

**Centre, rest state:** after ✓, the centre becomes a **count-up rest timer** with the target (e.g. "1:10 / 3:30"). The only control is **⏸ Pause**; there are no ±15 or skip-rest controls.

**Under the ring during rest:**
- The next set: weight × reps and its label.
- The plate change as a picture: what to remove (outer first), then what to add.

**Actions, all visible and labelled:**
- **✓ Complete:** the big primary. Logs the weight and reps as shown and moves to the next set. It works during rest too, so the next set is one tap.
- **‹ Back:** goes to the previous set and shows its logged values for editing. This is the main way to fix mistakes.
- **Skip:** skips the current set. The set shows as skipped (struck, grey), not blank.
- **Skip warm-ups:** one tap, shown while warm-ups remain.
- **+ Set:** adds an AUX set, copying the last set. An AUX set has ✕ to delete it, with an undo toast. Prescribed sets can't be deleted, only skipped.
- **Swap**, for accessories only. Opens the swap picker (5.7).
- **Back to cards:** a header back arrow.

**AMRAP set:**
- The reps field reads "5+" in the AMRAP accent, with "beat 8" under it. The reps stepper starts at the minimum.
- Stepping up changes it to 6, 7, 8… and the field brightens.
- Stepping below the minimum turns it red and marks it "missed".

**Pause state:** "Paused 4:12" is clearly visible. The screen stays fully usable, with no takeover screen. Tapping resume, or completing a set, resumes the timer.

**Last set of the lift:** completing or skipping it returns to the cards screen. That card is marked done and the next card is centred. After the last card comes Workout complete.

**Cover version:**
- The ring, weight × reps and plates fit in the top 480 × 409.
- ✓ (large) and ‹ Back sit in the bottom-left band zone.
- Skip, ⏸, + Set and Swap sit in the top area.
- Swiping between lifts is available here too.

### 5.6 Workout complete

**Shows:**
- Each main lift's AMRAP result against "beat N".
- Estimated 1RM, with a PR badge when it is one.
- Any proposals created.
- Skipped sets.
- The session duration (shown only here, never during a workout).

**Then:**
- An optional note: the only text field in the app, open screen only.
- **Done** goes to Today.

### 5.7 Pickers, sheets and dialogs

None of these use a keyboard.

**Swap picker:**
- Shows the **3 best alternatives** for that slot as big one-tap buttons.
- A 4th button, **More…**, opens the full list. The list has slot tabs (Pull · Upper back · Shoulders · Push · Arms · Core · Legs) and big rows, about 4 per screen on the cover, with recent choices ranked first.

**Add accessory:** the same list, opening on the slots this workout hasn't trained.

**Dialogs:**
- End workout: confirm.
- Delete history session: confirm.

**Undo toast:** about 8 s, only after deleting an AUX set, swapping an accessory or skipping a whole lift.

**Approved accessory list:**

| Slot | Options |
|---|---|
| Pull | Chin-up · Pulley pulldown · Pulley seated row · PowerBlock one-arm row · Chest-supported DB row |
| Upper back | Face pull · DB rear-delt fly |
| Shoulders | DB lateral raise · Pulley lateral raise · Seated DB press |
| Push | DB bench · DB incline press · DB chest fly · One-arm pulley fly |
| Arms | DB curl · Hammer curl · Incline DB curl · Pulley curl · Pushdown · Overhead rope extension · Overhead DB extension · DB skull crusher · Barbell skull crusher |
| Core | Hanging knee raise · Pulley crunch · DB side bend |
| Legs | Barbell RDL · Bulgarian split squat · Goblet squat · Step-up · Hip thrust |

**Equipment:** barbell + rack, adjustable bench, PowerBlocks 5–50 lb, pull-up bar, one plate-loaded pulley adjustable from 6 in to 6 ft (rope, narrow straps, narrow straight bar).

### 5.8 Settings

All values use steppers; no keyboard.

- **Plate inventory:** counts per plate.
- **Rest targets:** each main lift (squat, bench, deadlift, press) has a work-set target and an FSL target. Warm-ups share one global target, and accessories share another.
  - Defaults: warm-up 1:00, squat and deadlift work 3:30, bench and press work 3:00, FSL 2:00, accessories 1:15.
- **Weight increments.**
- **Default accessory** per slot.

## 6. What to produce in Claude Design

1. **Design system:** tokens and components, each with a preview card, as listed in section 2.
2. **Mockups of every screen in 5.1–5.8** at both 411 × 964 and 480 × 565, using the sample data in section 4. Include these states:
   - **Ring screen:** first set, mid-warm-up, work set, AMRAP, rest, FSL + partner, AUX set, skipped set, paused.
   - **Cards screen:** start of the workout, mid-workout, the Add accessory card.
3. **Cover-camera band:** the mockups show the lens and flash outlines from section 3 as a faint overlay, so it's clear the band is respected.
