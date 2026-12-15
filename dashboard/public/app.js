// The stats page: asks /api/stats for the numbers (lib/stats.mjs) and draws them. No library, no inline styles (the content policy
// in vercel.json allows neither): positions are set through the element's style object.
const $ = id => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat(3).filter(k => k != null && k !== false));
  return e;
};
const svg = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const short = d => new Date(`${d}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });
const ago = t => { if (!t) return '–'; const m = (Date.now() - new Date(t)) / 6e4; return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const money = n => `$${(n ?? 0).toFixed(2)}`;
const share = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '–');
const TONES = ['t0', 't1', 't2']; // a thing, a place, a moment: the same colour everywhere
const key = tone => h('i', { class: `key ${tone}` });
const fact = (k, v, sub) => h('div', {}, h('dt', {}, k), h('dd', {}, String(v ?? '–'), sub && h('span', {}, ` ${sub}`)));

const tip = $('tip');
function showTip(ev, node) {
  tip.replaceChildren(node); tip.hidden = false;
  tip.style.left = `${Math.max(8, Math.min(ev.clientX + 14, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${Math.min(ev.clientY + 16, innerHeight - tip.offsetHeight - 8)}px`;
}
const hideTip = () => { tip.hidden = true; };
const tipFor = (day, last, rows) => h('div', {}, h('div', { class: 'tip-day' }, last ? `Today, ${short(day)}` : short(day)),
  rows.map(([tone, name, value]) => h('div', { class: 'tip-row' }, key(tone), h('span', {}, name), h('b', {}, String(value)))));

// Lines by day with a crosshair and tooltip. series: [{ name, tone, values }]. One series gets a soft fill under it.
function chart(days, series, label) {
  const n = days.length, max = Math.max(1, ...series.flatMap(s => s.values));
  const x = i => (n > 1 ? i / (n - 1) * 100 : 50), y = v => 92 - v / max * 84;
  const pic = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const s of series) {
    const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join('');
    if (series.length === 1) pic.append(svg('path', { d: `${d}L100 92L0 92Z`, class: `area ${s.tone}` }));
    pic.append(svg('path', { d, class: `line ${s.tone}` }));
  }
  const at = (e, i, v) => { e.style.left = `${x(i)}%`; e.style.top = `${y(v)}%`; return e; };
  const ends = series.map(s => at(h('span', { class: `mark ${s.tone}` }), n - 1, s.values.at(-1)));
  const cross = h('span', { class: 'cross', hidden: true }), marks = series.map(s => h('span', { class: `mark ${s.tone}`, hidden: true }));
  const plot = h('div', { class: 'plot', role: 'img', 'aria-label': `${label}. ${series.map(s => `${s.name}: ${s.values.map((v, i) => `${short(days[i])} ${v}`).join(', ')}`).join('. ')}` }, pic, ends, cross, marks);
  const move = ev => {
    const r = plot.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round((ev.clientX - r.left) / r.width * (n - 1))));
    cross.hidden = false; cross.style.left = `${x(i)}%`;
    marks.forEach((m, k) => { m.hidden = false; at(m, i, series[k].values[i]); });
    showTip(ev, tipFor(days[i], i === n - 1, series.map(s => [s.tone, s.name, s.values[i]])));
  };
  const leave = () => { cross.hidden = true; marks.forEach(m => { m.hidden = true; }); hideTip(); };
  plot.addEventListener('pointermove', move); plot.addEventListener('pointerdown', move);
  plot.addEventListener('pointerleave', leave); plot.addEventListener('pointercancel', leave);
  return h('div', { class: 'chart' }, h('div', { class: 'ymax' }, String(max)), plot, h('div', { class: 'axis' }, h('span', {}, short(days[0])), h('span', {}, 'Today')));
}

// The three shots side by side: three thin columns a day, so equal counts never hide each other.
function columns(g) {
  const max = Math.max(1, ...g.slots.flatMap(s => s.series));
  const groups = g.days.map((d, i) => {
    const bars = g.slots.map((s, k) => { const b = h('span', { class: `col ${TONES[k]}` }); b.style.height = `${s.series[i] / max * 100}%`; return b; });
    const rows = g.slots.map((s, k) => [TONES[k], `A ${s.name}`, s.series[i]]);
    return h('div', { class: 'group', onpointermove: ev => showTip(ev, tipFor(d, i === g.days.length - 1, rows)), onpointerdown: ev => showTip(ev, tipFor(d, i === g.days.length - 1, rows)), onpointerleave: hideTip },
      h('div', { class: 'bars' }, bars), h('span', { class: 'tick' }, i === g.days.length - 1 ? 'Today' : i === 0 || d.endsWith('-01') ? short(d) : String(Number(d.slice(8)))));
  });
  return [
    h('div', { class: 'legend' }, g.slots.map((s, k) => h('span', {}, key(TONES[k]), `A ${s.name}`)), h('span', { class: 'ymax' }, `People a day · top of chart ${max}`)),
    h('div', { class: 'cols', role: 'img', 'aria-label': `People who took each shot, by day. ${g.slots.map(s => `A ${s.name}: ${s.series.map((v, i) => `${short(g.days[i])} ${v}`).join(', ')}`).join('. ')}` }, groups),
  ];
}

function render(g) {
  $('dayline').textContent = `${new Date(`${g.day}T12:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })} · contest day, New York time`;

  $('head').replaceChildren(...g.head.map(t => h('div', { class: 'card tile' },
    h('p', { class: 'caps' }, t.label), h('p', { class: 'num' }, String(t.value)), h('p', { class: 'note' }, t.note),
    chart(g.days, [{ name: t.label.replace(' today', ''), tone: 'ink', values: t.series }], `${t.label}, last 14 days`))));

  $('days').replaceChildren(...columns(g));
  $('slots').replaceChildren(...g.slots.map((s, k) => {
    const no = s.refused.face + s.refused.unsafe + s.refused.not_a_photo;
    const why = [[s.refused.face, 'a face'], [s.refused.unsafe, 'unsafe'], [s.refused.not_a_photo, 'not a photo']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(', ');
    return h('div', { class: 'card slot' },
      h('p', { class: 'caps' }, key(TONES[k]), `A ${s.name}`),
      h('p', { class: 'word' }, s.word ? `“${s.word}”` : 'No prompt today'),
      h('p', { class: 'num' }, String(s.today), h('span', { class: 'unit' }, s.today === 1 ? 'person today' : 'people today')),
      h('p', { class: 'note' }, `${s.share ?? 0}% of active · ${s.yesterday} yesterday · ${s.shots} photos in all`),
      chart(g.days, [{ name: `Took a ${s.name}`, tone: TONES[k], values: s.series }], `People who took a ${s.name}, last 14 days`),
      h('dl', { class: 'facts' },
        fact('Taken', s.kept == null ? '–' : `${s.kept}%`, 'of days someone shot'),
        fact('AI score', s.ai, s.ai == null ? null : 'of 400'),
        fact('Stars', s.stars, s.stars == null ? null : 'of 5'),
        fact('Retaken', share(s.retaken, s.shots), `${s.retaken} of ${s.shots}`),
        fact('Refused now', no, why || null)));
  }));

  const f = g.funnel, low = [...g.slots].filter(s => s.kept != null).sort((a, b) => a.kept - b.kept);
  $('funnel').replaceChildren(
    ...[['Active', f.active], ['Took one', f.one], ['Took two', f.two], ['Took all three', f.three]].map(([k, v]) => {
      const bar = h('span', { class: 'bar' }); bar.style.width = `${f.active ? v / f.active * 100 : 0}%`;
      return h('div', { class: 'frow' }, h('span', { class: 'fk' }, k), h('span', { class: 'track' }, bar), h('span', { class: 'fv' }, String(v), h('span', {}, ` ${share(v, f.active)}`)));
    }),
    h('p', { class: 'note' }, !low.length ? 'No shots yet.' : low[0].kept === low.at(-1).kept ? 'No shot gets skipped more than the others.'
      : `Skipped most: a ${low[0].name} (taken on ${low[0].kept}% of the days someone shot; a ${low.at(-1).name} on ${low.at(-1).kept}%).`));

  const v = g.voting;
  $('voting').replaceChildren(
    chart(g.days, [{ name: 'Voters', tone: 'ink', values: v.voters }], 'People who voted, last 14 days'),
    h('dl', { class: 'facts' }, fact('Votes', v.weekVotes, 'in 7 days'), fact('Shot and voted', v.share == null ? '–' : `${v.share}%`, 'of people who shot'), fact('Look time', v.look == null ? '–' : `${v.look} s`, 'a photo, median')));

  const cell = (word, n, tone, of) => { const bar = h('span', { class: `meter ${tone}` }); bar.style.width = `${of ? Math.max(n ? 6 : 0, n / of * 100) : 0}%`; return h('td', {}, h('span', { class: 'pw' }, word ?? '–'), h('span', { class: 'pn' }, h('b', {}, String(n)), h('span', { class: 'mtrack' }, bar))); };
  $('prompts').replaceChildren(
    h('thead', {}, h('tr', {}, h('th', {}, 'Day'), g.slots.map((s, k) => h('th', {}, key(TONES[k]), `A ${s.name}`)), h('th', { class: 'r' }, 'Shot'), h('th', { class: 'r' }, 'Active'))),
    h('tbody', {}, g.prompts.length ? g.prompts.map(p => h('tr', {}, h('td', { class: 'day' }, p.day === g.day ? 'Today' : short(p.day)),
      p.words.map((w, k) => cell(w, p.counts[k], TONES[k], Math.max(1, p.active))), h('td', { class: 'r' }, String(p.people)), h('td', { class: 'r' }, String(p.active))))
      : h('tr', {}, h('td', { colspan: 6, class: 'note' }, 'No shots yet.'))));

  const inv = g.invites;
  $('invites').replaceChildren(
    h('p', { class: 'num' }, String(inv.used), h('span', { class: 'unit' }, inv.used === 1 ? 'code used' : 'codes used')),
    inv.top.length ? h('ol', { class: 'rows' }, inv.top.map(p => h('li', {}, h('span', {}, p.name ?? '–'), h('b', {}, `${p.n} joined`)))) : h('p', { class: 'note' }, 'Nobody has brought a friend in yet.'));

  const r = g.reels;
  $('reels').replaceChildren(
    h('p', { class: 'num' }, String(r.total), h('span', { class: 'unit' }, `made · ${r.today} today · ${r.week} this week`)),
    h('dl', { class: 'facts' }, fact('Finished', r.finished == null ? '–' : `${r.finished}%`, `${r.failed} failed`), fact('Spend', money(r.usdTotal), `${money(r.usdWeek)} this week · ${money(r.usdToday)} today`),
      fact('A reel costs', r.total ? money(r.usdTotal / r.total) : '–'), fact('A make takes', r.seconds == null ? '–' : r.seconds < 90 ? `${r.seconds} s` : `${(r.seconds / 60).toFixed(1)} min`, 'median')));

  $('people').replaceChildren(
    h('thead', {}, h('tr', {}, ['Username', 'Last active', 'Shots', 'Day streak', 'Votes', 'Reels', 'Joined', 'Signed in with'].map((t, i) => h('th', { class: i > 1 && i < 6 ? 'r' : null }, t)))),
    h('tbody', {}, g.people.map(p => h('tr', {}, h('td', { class: 'day' }, p.name ?? h('span', { class: 'note' }, 'not finished')), h('td', {}, ago(p.lastSeen)),
      h('td', { class: 'r' }, String(p.shots)), h('td', { class: 'r' }, String(p.streak)), h('td', { class: 'r' }, String(p.votes)), h('td', { class: 'r' }, String(p.reels)),
      h('td', {}, short(p.joined.slice(0, 10))), h('td', {}, p.via ?? '–')))));

  $('foot').textContent = `Left out of every number: ${g.left.house} house players and ${g.left.tests} test accounts. Active means the database saw the person do something that day: open the app, sign in, shoot, vote, make a reel, post, comment, nudge or add a friend. “Refused now” counts photos still waiting for a retake. Shots and votes go back 60 days. Refreshes every minute.${g.errors?.length ? ` Could not read: ${g.errors.join('; ')}.` : ''}`;
  $('when').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

// The Shots tab: the coming days' three, to change (api/shots.js). Today's are live and locked. A save changes that card only, so
// words being typed on another day stay.
const SLOTS = ['thing', 'place', 'moment'];
function dayCard(r, date, i) {
  const when = date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const inputs = SLOTS.map(k => h('input', { maxlength: 40, value: r[k] ?? '', disabled: !i, autocomplete: 'off', 'aria-label': `A ${k}, ${when}` }));
  const save = h('button', { class: 'main', hidden: true }, 'Save'), msg = h('span', { class: 'note', 'aria-live': 'polite' });
  const said = () => inputs.map(e => e.value.replace(/\s+/g, ' ').trim());
  const el = h('form', { class: `card shot-day${i ? '' : ' live'}` },
    h('p', { class: 'when' }, when, h('span', { class: 'note' }, i ? i === 1 && 'Tomorrow' : 'Live today · locked')),
    SLOTS.map((k, j) => h('label', {}, key(TONES[j]), `A ${k}`, inputs[j])),
    h('div', { class: 'shot-foot' }, save, msg));
  inputs.forEach(e => e.addEventListener('input', () => { save.hidden = !said().some((w, j) => w !== r[SLOTS[j]]); msg.textContent = ''; }));
  el.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (save.hidden) return;
    const now = said(); let res, b;
    save.disabled = true; msg.textContent = 'Saving…';
    try { res = await fetch('/api/shots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ n: r.n, ...Object.fromEntries(SLOTS.map((k, j) => [k, now[j]])) }) }); b = await res.json(); } catch { /* offline: said below */ }
    save.disabled = false;
    if (res?.status === 401) return show('gate');
    if (!res?.ok) { msg.textContent = b?.error ?? 'Not saved. Try again.'; return; }
    now.forEach((w, j) => { r[SLOTS[j]] = w; inputs[j].value = w; });
    save.hidden = true; msg.textContent = 'Saved';
  });
  return el;
}
async function loadShots() {
  if (document.querySelector('#shot-days button.main:not([hidden])')) return; // something typed and not saved: keep it
  let res, b;
  try { res = await fetch('/api/shots'); b = await res.json(); } catch { $('shots-note').textContent = 'Offline. Open the tab again to retry.'; return; }
  if (res.status === 401) return show('gate');
  if (!res.ok || !b.rows?.length) { $('shots-note').textContent = `Could not read the list: ${b?.error ?? 'it is empty'}.`; return; }
  $('shots-note').textContent = '';
  const start = b.rows.findIndex(r => r.n === b.today), n = b.rows.length; // in the order they come up, today first
  const cards = b.rows.map((_, i) => { const d = new Date(`${b.day}T12:00`); d.setDate(d.getDate() + i); return dayCard(b.rows[(start + i) % n], d, i); });
  $('shot-days').replaceChildren(...[['The next seven days', 0, 8], ['The week after', 8, 15], ['Later', 15, n]].flatMap(([t, a, z]) => (a < n ? [h('h3', { class: 'caps' }, t), h('div', { class: 'day-grid' }, cards.slice(a, z))] : [])));
}
function showTab() {
  const t = location.hash === '#shots' ? 'shots' : 'stats';
  $('stats-page').hidden = t !== 'stats'; $('shots-page').hidden = t !== 'shots';
  for (const a of document.querySelectorAll('.tabs a')) a.hash === `#${t}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  if (t === 'shots' && !$('app').hidden) loadShots();
}
addEventListener('hashchange', showTab);

const show = which => { $('gate').hidden = which !== 'gate'; $('app').hidden = which !== 'app'; };

async function load() {
  let res, g;
  try { res = await fetch('/api/stats'); g = await res.json(); } catch { $('when').textContent = 'Offline. Trying again in a minute.'; return; }
  if (res.status === 401) return show('gate');
  show('app'); showTab();
  if (!res.ok) { $('when').textContent = `Could not load: ${g?.error ?? res.status}`; return; }
  render(g);
}

// Sign in: the address, then the link in the email, which comes back here with Supabase's token after the # (api/auth.js).
const post = body => fetch('/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
$('signin').addEventListener('submit', async ev => {
  ev.preventDefault();
  const note = $('gate-note'), email = $('email').value.trim();
  if (!email) return;
  note.textContent = 'Sending…';
  try {
    const r = await post({ action: 'send', email });
    // 502: Supabase refused. Its free mailer sends only a couple of emails an hour, and one a minute to the same person.
    note.textContent = r.ok ? 'If that is the right address, a sign-in link is on its way. Open it on this device.' : 'Too many links were sent in the last hour. Try again later.';
  } catch { note.textContent = 'Offline. Try again.'; }
});
async function fromLink() {
  const got = new URLSearchParams(location.hash.slice(1));
  if (!got.has('access_token') && !got.has('error')) return;
  history.replaceState(null, '', location.pathname);
  if (got.has('access_token') && (await post({ action: 'token', token: got.get('access_token') }).catch(() => null))?.ok) return;
  $('gate-note').textContent = got.has('error') ? 'That link has expired or was used already. Send a new one.' : 'That link is not for this page.';
}
$('out').addEventListener('click', async () => { await post({ action: 'out' }).catch(() => {}); show('gate'); });

fromLink().then(load);
setInterval(() => { if (!$('app').hidden && !document.hidden) load(); }, 60000);
