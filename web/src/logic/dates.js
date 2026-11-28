// The one date formatter: "Mon 23 Nov" (dayLabel), "23 Nov" (shortDate) and "Sat 28 Nov 2026" (fullDate), in the phone's zone.
// Day before month everywhere (never "Nov 23" or "Sat, Nov 28, 2026"), so a date reads the same on every screen.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parse = (v) => { if (v == null || v === '') return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };

/** "23 Nov". */
export function shortDate(iso) { const d = parse(iso); return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : ''; }
/** "Mon 23 Nov". */
export function dayLabel(iso) { const d = parse(iso); return d ? `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}` : ''; }
/** "Sat 28 Nov 2026". */
export function fullDate(iso) { const d = parse(iso); return d ? `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : ''; }
