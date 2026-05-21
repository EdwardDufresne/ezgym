# Spike Manifest

## Idea

Redesign how T1 exercises are logged in the JT2.0 Tracker. Currently the UI has three
separate sections (T1 Warm-Up / T1 RM Attempt / T1 Drop Sets). The user wants two
sections: one free-form "work up to RM" section that captures all sets from the bar to
the RM attempt (including warm-up sets), and a second "T1 Drop/Working Sets" section
that auto-calculates weight from either the T1 TM (Block 1, weeks 1–5) or the RM weight
just logged (Block 2, weeks 7–11). Also correcting program table inaccuracies in
prescription.py T1_TABLE (week 6 should be a full T1 skip, not a 1RM test prompt).

## Requirements

- The "work up to RM" section must support an unlimited number of free-form sets.
- The peak set (the actual RM attempt) must be identifiable so that Block 2 drop sets
  can auto-calculate from it (rmWeight × drop_set_pct).
- Week 6 must suppress all T1 and T2a sections (pure T3 rest week).
- Week 12 remains a 1RM test day (work up to 1RM, no drop sets).
- Existing set_type values ('warmup', 'rm_attempt') in the DB stay valid for historical
  data — the migration path must not break existing workout logs.

## Spikes

| # | Name | Type | Validates | Verdict | Tags |
|---|------|------|-----------|---------|------|
| 001 | work-up-rm-ux | standard | Given a T1 session, when I work up from bar to RM in one merged section, then UX feels like a real lifting session and peak set drives drop weight | VALIDATED | ui, t1, ux |
| 002 | program-table-corrections | standard | Given T1_TABLE in prescription.py, when audited against user spec, then week 6 gets T1-skip flag and all other weeks match | VALIDATED | prescription, backend |
| 003 | drop-weight-rm-linkage | standard | Given merged work-up section, when peak set logged in Block 2 week 7, then drop section auto-calculates 85% of that RM | VALIDATED | t1, drop-sets, calculation |
| 007 | clear-exercise-slot | standard | Given an optional exercise slot is set, when user selects "— none —" in Edit Exercises and saves, then "" writes to DB and prescription suppresses that section from future workouts | VALIDATED | edit-exercises, t2b, t3a, t3b, prescription, frontend |
