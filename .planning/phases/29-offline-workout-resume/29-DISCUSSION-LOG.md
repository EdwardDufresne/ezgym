# Phase 29: Offline Workout Resume — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-30
**Phase:** 29-offline-workout-resume
**Areas discussed:** Post-queue UX, Draft recovery, Post-flush behavior, Draft state marker

---

## Post-queue UX

| Option | Description | Selected |
|--------|-------------|----------|
| Navigate home | After queuing, call showView('home') + renderHome(). Draft kept. | ✓ |
| Stay + lock UI | Keep user on workout screen, disable Complete button permanently as 'Syncing...' | |
| Stay (current) | Keep current behavior: toast + re-enable button. Fix other areas only. | |

**User's choice:** Navigate home

**Follow-up — what does user see after navigating home?**

| Option | Description | Selected |
|--------|-------------|----------|
| Offline banner only | Existing banner-offline shows '1 write queued'. No extra toast. | ✓ |
| Toast + offline banner | 'Workout saved — will sync on reconnect' toast AND offline banner. | |
| You decide | Claude picks least-friction option. | |

**User's choice:** Offline banner only

**Notes:** Clean exit from the workout flow. Banner is the established signal for pending writes.

---

## Draft recovery

| Option | Description | Selected |
|--------|-------------|----------|
| Different modal: 'Pending sync' | Detect draft.status='queued', show modal with 'Dismiss' only — no Resume. | ✓ |
| No modal — offline banner only | Skip recovery modal entirely for queued drafts. | |
| Same modal, different button | Keep current modal but change 'Resume' to 'Got it'. | |

**User's choice:** Different modal: 'Pending sync'

**Follow-up — modal description text?**

| Option | Description | Selected |
|--------|-------------|----------|
| Day + lift only | '[Day] · [Lift] — saved Nh ago'. Same format as resume modal. | ✓ |
| Explicit queued count | '[Day] · [Lift] — 1 write queued, waiting for connection.' | |
| You decide | Claude picks clearest minimal phrasing. | |

**User's choice:** Day + lift only

**Notes:** Minimal — same format as existing resume modal, just different title and button.

---

## Post-flush behavior

| Option | Description | Selected |
|--------|-------------|----------|
| Clear draft + toast | clearDraft() then 'Workout synced' toast (success style). No navigation. | ✓ |
| Clear draft only | clearDraft() silently. Offline banner clearing is the only signal. | |
| Clear draft + navigate home | clearDraft() then navigate home + renderHome(). Disruptive if user moved on. | |

**User's choice:** Clear draft + toast

**Follow-up — how does flushPendingWrites() detect a workout was flushed?**

| Option | Description | Selected |
|--------|-------------|----------|
| Check draft.status after flush | After each successful write, check if draft.status === 'queued'. If yes: clearDraft() + toast. | ✓ |
| Tag queue entries with type | Add type:'workout' to queue entries in enqueueWrite(). Flush reads type to decide action. | |
| You decide | Claude picks approach touching fewest call sites. | |

**User's choice:** Check draft.status after flush

**Notes:** Draft is the signal — avoids changes to enqueueWrite() call sites.

---

## Draft state marker

| Option | Description | Selected |
|--------|-------------|----------|
| draft.status = 'queued' flag | Set status field on draft after enqueuing, saveDraft() persists it. | ✓ |
| Separate localStorage key | New QUEUED_WORKOUT_KEY entry. No draft structure change. | |
| Infer from write queue length | If PENDING_WRITES_KEY has entries AND draft exists, assume queued. Fragile. | |

**User's choice:** draft.status = 'queued' flag

**Follow-up — should 'Workout synced' toast include workout name?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — 'Workout synced: [Day] · [Lift]' | Read draft.dayLabel + draft.liftName before clearDraft(). | ✓ |
| No — 'Workout synced' only | Simpler. No draft field read before clearing. | |
| You decide | Claude picks based on available draft fields. | |

**User's choice:** Yes — include workout name in toast

**Notes:** Read dayLabel + liftName from draft before calling clearDraft().

---

## Claude's Discretion

- HTML structure for "Pending sync" modal: reuse `modal-draft-recovery` with swapped content vs. new `modal-pending-sync` element — planner decides (reuse preferred)
- Toast wording exact format: "Workout synced: [dayLabel] · [liftName]" — use cleaner of the two draft fields

## Deferred Ideas

- **PR result recovery** — when a queued workout flushes, new_alltime_prs / new_block_prs from server response is lost. Future phase if this gap is noticed.
- **Multiple queued write edge cases** — draft.status check in flush fires on any successful flush, not specifically on the workout write. Fine for single-user now; queue-entry `type` tag rejected in discussion but noted for future tightening.
