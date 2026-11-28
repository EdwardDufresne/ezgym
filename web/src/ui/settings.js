// Settings (brief 5.8): rest targets, plates, weight increments, default accessories, program, feedback toggles, sync, export.
// Every value is a stepper or a tap (no keyboard); every change goes out as a settings_changed event (main.js, logic/settings.js).
import { A, esc, coverBack } from './common.js';
import { equipmentLabel } from '../logic/catalog.js';
import { mmss } from '../logic/rest.js';
import { restRows, plateRows, incrementRows, accessoryRows, accessoryOptions, programRows } from '../logic/settings.js';
const EZ = () => window.EZ;

const fmtLb = (n) => `${Math.round(n * 100) / 100} lb`;

/** A stepper cell: `key` says what a tap changes (main.js `sstep`). */
const stepper = (key, value, label, sz, unit) => `<div data-a="sstep" data-k="${esc(key)}" class="sctl">${EZ().Stepper({ kind: 'reps', size: sz || 'compact', value, unit: unit || '', label })}</div>`;
const srow = (title, meta, ctl) => `<div class="srow"><div class="stxt"><span class="label">${title}</span>${meta ? `<span class="meta muted">${meta}</span>` : ''}</div>${ctl}</div>`;
const section = (title, note, body, id) => `<section class="panel" data-sec="${id}"><span class="caps muted">${title}</span>${note ? `<span class="meta muted2">${note}</span>` : ''}${body}</section>`;

function toggle(name, on, label, meta) {
  return `<div class="opt-row"><div style="display:flex;flex-direction:column"><span class="label">${label}</span><span class="meta muted">${meta}</span></div>${A(name, EZ().Chip({ label: on ? 'On' : 'Off', tap: true, selected: on, tone: on ? 'green' : 'muted' }))}</div>`;
}

export function renderSettings(app, cover) {
  const cache = app.cache, prog = cache && cache.program;
  const s = { ...((app.w && app.w.rx.settings) || {}), ...((cache && cache.settings) || {}) };
  const v = app.syncView, rej = (v.entries || []).filter((e) => e.status === 'rejected');
  const sz = cover ? 'cover' : 'compact';
  const ha = s.ha_hooks || {};
  const off = s.second_buzz_offset_s == null ? 180 : s.second_buzz_offset_s;
  const needData = '<p class="meta muted2" style="margin:0">These load from the server. Connect once and they stay on the phone.</p>';
  const ready = !!(cache && prog && prog.lifts);

  const syncSec = section('Sync', '', `<span class="body" data-sync-detail>${v.pending ? `${v.pending} not synced` : 'Everything is synced'}${v.lastError ? ` · ${esc(v.lastError)}` : ''}</span>` +
    A('syncNow', EZ().Button({ label: v.kind === 'auth' ? 'Sign in to sync' : 'Sync now', variant: 'secondary', size: cover ? 'cover' : null, block: true }), v.kind === 'auth' ? ' data-signin="1"' : '') +
    (rej.length ? `<span class="caps muted">Rejected (kept on this phone)</span>${rej.map((e) => `<div class="rej"><span class="meta">${esc(e.event.type)} ${esc((e.event.payload && e.event.payload.slot) || '')}</span><br><span class="meta muted2">${esc(e.lastCode || '')} ${esc(e.lastMessage || '')}</span></div>`).join('')}` + A('retryRejected', EZ().Button({ label: 'Retry rejected', variant: 'secondary', size: cover ? 'cover' : null, block: true })) : ''), 'sync');

  const feedback = section('Rest and screen', '', toggle('toggleBuzz', s.rest_buzz !== false, 'Rest buzz', 'Vibrate at the rest target and again later') +
    srow('Second buzz', 'After the target', stepper('offset', mmss(off), 'Second buzz offset', sz)) +
    toggle('toggleAwake', s.keep_awake !== false, 'Keep screen awake', 'During a workout'), 'feedback');

  let rest = '', plates = '', incs = '', accs = '', program = '';
  if (ready) {
    const rows = restRows(s, prog);
    rest = section('Rest targets', 'Time between sets, in 15 second steps. The timer counts up past the target.',
      rows.map((r) => srow(esc(r.label), '', stepper('rest:' + r.key, mmss(r.value), r.label + ' rest', sz))).join(''), 'rest');
    plates = section('Plates', 'Plates you own in total (the bar loads them in pairs). Changes apply to sessions not started yet.',
      plateRows(s).map((p) => `<div class="srow"><div class="stxt sswatch">${EZ().PlateList({ plates: [p.plate], size: cover ? 'lg' : null })}<span class="meta muted">${p.pairs} pair${p.pairs === 1 ? '' : 's'}</span></div>${stepper('plate:' + p.plate, String(p.count), fmtLb(p.plate) + ' plates', sz)}</div>`).join(''), 'plates');
    incs = section('Weight increments', 'How much the training max goes up when you accept a cycle-end proposal.',
      incrementRows(s, prog).map((r) => srow(esc(r.label), '', stepper('inc:' + r.key, fmtLb(r.value), r.label + ' increment', sz))).join(''), 'incs');
    const arows = accessoryRows(s, prog);
    accs = section('Default accessories', 'The exercise a slot starts with in new sessions. You can still swap in a workout.',
      `<div class="ez-group">` + arows.map((r) => `<div data-a="openDefault" data-key="${esc(r.key)}">${EZ().ListRow({ title: r.slot, meta: `Session ${r.session} · ${r.current}${r.isDefault ? ' · your default' : ''}`, size: cover ? 'cover' : null })}</div>`).join('') + '</div>', 'accs');
    const plist = programRows(cache.programs, (s.program || prog.id));
    program = section('Program', 'Switching keeps your training maxes and history. Past sessions keep the program they were done on.',
      `<div class="ez-group">` + plist.map((p) => `<div data-a="askProgram" data-id="${esc(p.id)}"${p.active ? ' aria-current="true"' : ''}>${EZ().Option({ title: p.name, meta: p.active ? 'In use' : (p.blocks || []).join(' · '), icon: p.active ? 'check' : 'next' })}</div>`).join('') + '</div>', 'program');
  } else {
    rest = section('Rest, plates, increments, accessories, program', '', needData, 'needs-data');
  }

  const haSec = section('Home Assistant', 'Only sent when the server has the links set up.',
    toggle('toggleHaStart', ha.start !== false, 'On start', 'Gym mode and "lifting" on the house dashboard') +
    toggle('toggleHaEnd', ha.end !== false, 'On finish', 'Turn gym mode off again') +
    toggle('toggleHaRest', ha.rest !== false, 'Rest over', 'Notify the next set and plates'), 'ha');
  // design-system buttons rendered as links, so a download is a real 48/72 px target (the DS Button markup, an <a> in place of the <button>)
  const dl = (label, href) => EZ().Button({ label, variant: 'secondary', size: cover ? 'cover' : null, block: true }).replace('<button type="button"', `<a href="${href}" target="_blank" rel="noopener" style="text-decoration:none;box-sizing:border-box"`).replace('</button>', '</a>');
  const data = section('Data', 'Everything you have logged, as a file.', dl('Download export (JSON)', 'api/v2/export') + dl('Download export (CSV)', 'api/v2/export.csv'), 'data');
  const appSec = section('App', '', `<span class="body" data-version>Version ${esc(app.version || '…')}</span>${app.updateWaiting ? '<span class="meta muted2">A newer version is ready. It applies the next time you open the app, never during a workout.</span>' : ''}`, 'app');

  return `<div class="screen in-settings${app.bannerOn ? ' has-banner' : ''}"><div class="stack">` +
    `<div class="row">${cover ? '' : A('popScreen', EZ().IconButton({ icon: 'back', label: 'Back', hideLabel: true }), '')}<h1 class="title" style="margin:0">Settings</h1></div>` +
    feedback + rest + plates + incs + accs + program + haSec + syncSec + data + appSec + '</div></div>' + (cover && !(app.sheet && app.sheet.kind === 'default') ? coverBack(app) : '') + renderDefaultSheet(app, cover, s);
}

/** The default-accessory sheet: the approved exercises of the slot, the current one first, rack-rule conflicts switched off. */
function renderDefaultSheet(app, cover, s) {
  const sh = app.sheet;
  if (!sh || sh.kind !== 'default' || !app.cache || !app.cache.program) return '';
  const row = accessoryRows(s, app.cache.program).find((r) => r.key === sh.key);
  if (!row) return '';
  const cat = (app.cache.next_session && app.cache.next_session.catalog) || [], rule = app.cache.next_session && app.cache.next_session.rack_rule;
  const opts = accessoryOptions(row, cat, rule);
  const body = '<div class="pk-list">' + opts.map((o) => {
    const meta = `${equipmentLabel(o)}${o.program ? ' · program default' : ''}${o.off ? ' · ' + o.off : ''}`;
    return o.off ? `<div class="pk-off" aria-disabled="true">${EZ().Option({ title: o.name, meta, icon: null })}</div>`
      : `<div data-a="pickDefault" data-name="${esc(o.name)}">${EZ().Option({ title: o.name, meta, icon: o.current ? 'check' : 'next' })}</div>`;
  }).join('') + '</div>';
  return `<div class="abs pk pk-more" style="inset:0;z-index:30${cover ? ';bottom:156px' : ''}">` +
    EZ().BottomSheet({ title: `${row.slot} default`, meta: 'Used when this slot comes up', body }).replace('<div class="ez-scrim"></div>', '<div class="ez-scrim" data-a="closeSheet"></div>').replace('<button type="button" class="ez-ibtn', '<button type="button" data-a="closeSheet" class="ez-ibtn') + '</div>';
}
