/* Settings (brief 5.8): plate inventory, rest targets, weight increments, default accessory per slot. All steppers, no keyboard.
   Plates step by 1 (the inventory is "plates in total", as in the mockup; the plate engine pairs them itself).
   Values live in app.settings, so every other screen sees them; rest targets reach the ring when a workout starts. */
Screens.register('settings', {
  tab: null,
  init: function () { return { sheet: null }; },
  reduce: function (st, app, a) {
    var S = app.settings;
    switch (a.type) {
      case 'plate': {
        var p = S.plates.filter(function (x) { return String(x[0]) === a.w; })[0];
        if (p) p[1] = Math.max(0, Math.min(12, p[1] + a.dir));
        break;
      }
      case 'rest': {
        var o = a.f ? S.rest[a.k] : S.rest, key = a.f || a.k;
        o[key] = Math.max(30, Math.min(600, o[key] + 15 * a.dir));
        break;
      }
      case 'inc': {
        var opts = [1.25, 2.5, 5, 10], i = opts.indexOf(S.inc[a.k]);
        S.inc[a.k] = opts[Math.max(0, Math.min(opts.length - 1, (i < 0 ? 1 : i) + a.dir))];
        break;
      }
      case 'openSlot': st.sheet = a.slot; break;
      case 'pick': S.defaults[st.sheet] = a.name; st.sheet = null; break;
      case 'closeSheet': st.sheet = null; break;
    }
  },
  back: function (st) { return st.sheet ? { type: 'closeSheet' } : null; },
  render: function (st, app, cover, ctx) {
    var EZ = ctx.EZ, S = app.settings, mm = ctx.mmss;
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); };
    var NAMES = [['squat', 'Squat'], ['bench', 'Bench'], ['deadlift', 'Deadlift'], ['press', 'Press']];
    var sz = cover ? 'cover' : 'compact';
    var lbl = function (t) { return '<span class="caps" style="color:var(--ink-3);display:block;margin:' + (cover ? '12px 0 6px' : '14px 0 8px') + '">' + t + '</span>'; };
    var step = function (attrs, value, label, unit) {
      return '<div ' + attrs + '>' + EZ.Stepper({ kind: 'reps', size: sz, value: value, label: label, unit: cover ? unit : null }) + '</div>';
    };
    var row = function (name, ctl) { return '<div class="srow"><span class="label">' + name + '</span><div class="sctl">' + ctl + '</div></div>'; };
    var h = '';
    h += lbl('Plate inventory · plates in total');
    S.plates.forEach(function (p) {
      h += '<div class="srow"><div class="sswatch">' + EZ.PlateList({ plates: [p[0]], size: cover ? 'lg' : null }) + '</div><div class="sctl">' +
        step('data-s="plate" data-w="' + p[0] + '"', p[1], p[0] + ' lb plates', 'plates') + '</div></div>';
    });
    h += lbl('Rest targets · work and FSL');
    NAMES.forEach(function (n) {
      var r = S.rest[n[0]];
      h += row(n[1] + ' work', step('data-s="rest" data-k="' + n[0] + '" data-f="work"', mm(r.work), n[1] + ' work rest', 'min:sec'));
      h += row(n[1] + ' FSL', step('data-s="rest" data-k="' + n[0] + '" data-f="fsl"', mm(r.fsl), n[1] + ' FSL rest', 'min:sec'));
    });
    h += lbl('Rest targets · all lifts');
    h += row('Warm-up', step('data-s="rest" data-k="warmup"', mm(S.rest.warmup), 'Warm-up rest', 'min:sec'));
    h += row('Accessory', step('data-s="rest" data-k="accessory"', mm(S.rest.accessory), 'Accessory rest', 'min:sec'));
    h += lbl('Weight increments');
    h += row('Squat, deadlift', step('data-s="inc" data-k="lower"', S.inc.lower + ' lb', 'Lower-body increment', 'per tap'));
    h += row(cover ? 'Bench, press, acc.' : 'Bench, press, accessories', step('data-s="inc" data-k="upper"', S.inc.upper + ' lb', 'Upper-body increment', 'per tap'));
    h += lbl('Default accessory per slot');
    h += '<div class="ez-group">' + Object.keys(S.defaults).map(function (slot) {
      return '<div data-s="openSlot" data-slot="' + esc(slot) + '">' + EZ.ListRow({ title: slot, meta: S.defaults[slot], size: cover ? 'cover' : null }) + '</div>';
    }).join('') + '</div>';

    var top = cover ? 88 : 76, bottom = cover ? 'height:' + (405 - top) + 'px' : 'bottom:0';
    var out = '<style>.srow{display:flex;align-items:center;gap:12px;padding:4px 0;min-height:' + (cover ? 80 : 56) + 'px}' +
      '.srow>.label{flex:1;min-width:0}.srow .sctl{flex:0 0 ' + (cover ? 300 : 190) + 'px}.srow .sswatch{flex:1;display:flex;align-items:center}' +
      '.srow2{display:grid;grid-template-columns:78px 1fr 1fr;gap:8px}.srow2 .sctl{flex:none;display:flex;flex-direction:column;gap:2px;align-items:center}.srow2 .sctl>div{width:100%}' +
      '.sscroll{box-sizing:border-box;overflow-y:auto;overflow-x:hidden;padding:0 ' + (cover ? 12 : 16) + 'px ' + (cover ? 24 : 32) + 'px}.sheetwrap .ez-sheet__body{overflow-y:auto;max-height:' + (cover ? 230 : 560) + 'px}</style>';
    out += '<header class="abs" style="left:' + (cover ? 12 : 16) + 'px;right:' + (cover ? 12 : 16) + 'px;top:' + (cover ? 4 : 12) + 'px;display:flex;align-items:center;gap:12px">' +
      '<div data-a="pop">' + EZ.Button({ label: 'Today', icon: 'back', variant: 'secondary', size: cover ? 'cover' : null }) + '</div>' +
      '<h1 class="' + (cover ? 'heading' : 'title') + '" style="margin:0">Settings</h1></header>';
    out += '<div class="abs sscroll" data-keep-scroll style="left:0;right:0;top:' + top + 'px;' + bottom + '">' + h + '</div>';
    if (st.sheet) {
      var cur = S.defaults[st.sheet];
      var body = (app.accessories[st.sheet] || []).map(function (o) {
        return '<div data-s="pick" data-name="' + esc(o[0]) + '">' + EZ.Option({ title: o[0], meta: o[1], icon: o[0] === cur ? 'check' : 'next' }) + '</div>';
      }).join('');
      var sh = EZ.BottomSheet({ title: st.sheet + ' default', meta: 'Used when this slot comes up', body: body })
        .replace('<div class="ez-scrim"></div>', '<div class="ez-scrim" data-s="closeSheet"></div>')
        .replace('<button type="button" class="ez-ibtn', '<button type="button" data-s="closeSheet" class="ez-ibtn');
      out += '<div class="abs sheetwrap" style="inset:0;z-index:30' + (cover ? ';bottom:156px' : '') + '">' + sh + '</div>';
    }
    return out;
  }
});

Screens.walk('Settings: change a default', 'Open Settings from the gear, add a 25 lb plate, then pick a different default Pull accessory.', [
  ['Open Settings', function (api) { api.act({ type: 'go', to: 'settings' }); }],
  ['One more 25 lb plate', function (api) { api.act({ type: 'scr', a: { type: 'plate', w: '25', dir: 1 } }); }],
  ['Open the Pull slot', function (api) { api.act({ type: 'scr', a: { type: 'openSlot', slot: 'Pull' } }); }],
  ['Pick Chin-up', function (api) { api.act({ type: 'scr', a: { type: 'pick', name: 'Chin-up' } }); }]
]);
Screens.walk('Settings: longer squat rest', 'Raise squat work rest by 15 s; the next workout start uses it.', [
  ['Open Settings', function (api) { api.act({ type: 'go', to: 'settings' }); }],
  ['Squat work +0:15', function (api) { api.act({ type: 'scr', a: { type: 'rest', k: 'squat', f: 'work', dir: 1 } }); }],
  ['Back to Today', function (api) { api.act({ type: 'pop' }); }]
]);
