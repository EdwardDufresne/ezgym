// Today's review section (the inline design): compact rows inside the Start card.
// TM proposals come from the server (`pending_proposals`): Accept applies the proposed TM, Hold keeps the current one.
// Suggestions (rest targets, accessory bumps; the server does not derive them yet) take Accept / Keep.
// Every decision is one event; the phone hides the row at once (decided ids are kept locally) and the server
// stays the only place proposals are derived.
const LIFT_NAME = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };
const REASON = { calibration: 'Week-1 calibration', cycle_end: 'End of the cycle', tm_test_fail: 'TM test' };
const r2 = (n) => Math.round(n * 100) / 100;

export function reasonText(p) {
  const d = p.detail || {};
  if (p.reason === 'calibration') {
    return d.reps != null ? `AMRAP @ 2 RIR: ${d.reps} reps at ${d.weight}${d.e1rm ? `, estimated 1RM ${Math.round(d.e1rm)}` : ''}` : REASON.calibration;
  }
  if (p.reason === 'cycle_end') return `End of the cycle: ${p.proposed_tm > p.current_tm ? '+' : ''}${r2(p.proposed_tm - p.current_tm)} lb`;
  if (p.reason === 'tm_test_fail') return d.reps != null ? `TM test: ${d.reps} reps at ${d.weight}, under ${d.min_reps}` : REASON.tm_test_fail;
  return REASON[p.reason] || '';
}

/** The rows to show: pending TM proposals and suggestions not yet decided on this phone. */
export function reviewRows({ proposals = [], suggestions = [], decided = {} }) {
  const rows = [];
  for (const p of proposals) {
    if (p.status && p.status !== 'pending') continue;
    if (decided[p.id]) continue;
    rows.push({ id: p.id, kind: 'tm', lift: p.lift, title: `${LIFT_NAME[p.lift] || p.lift} training max`, was: r2(p.current_tm), now: r2(p.proposed_tm),
      detail: reasonText(p), yes: 'Accept', no: 'Hold', proposal: p });
  }
  for (const s of suggestions) {
    if (decided[s.id]) continue;
    rows.push({ id: s.id, kind: s.kind || 'suggestion', title: s.title, was: s.was, now: s.now, detail: s.detail || '', yes: 'Accept', no: 'Keep', suggestion: s });
  }
  return rows;
}

/** The event for one decision (accept = true). */
export function decisionEvent(row, accept, programId) {
  if (row.kind === 'tm') {
    const payload = accept ? { proposal: row.id, decision: 'accept', tm: row.proposal.proposed_tm, proposed_tm: row.proposal.proposed_tm } : { proposal: row.id, decision: 'hold' };
    return { type: 'tm_proposal_decided', program_id: programId, payload };
  }
  const s = row.suggestion;
  return { type: 'suggestion_decided', program_id: programId, payload: { suggestion: row.id, kind: s.kind, decision: accept ? 'accept' : 'keep', ...(accept && s.apply ? { apply: s.apply } : {}) } };
}

export function acceptAllEvents(rows, programId) { return rows.map((r) => decisionEvent(r, true, programId)); }
