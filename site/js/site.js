// rushes.day: motion and toys. The law is docs/site/spec.md (sections 5, 7 and 8). No libraries, no scroll or resize
// listeners (observers only), no style attributes (CSSOM and el.animate() only), no innerHTML.
import { toNine, hms } from './day.mjs';

// ---------- 1. setup ----------
const DOT_TRAVEL = true;            // false turns the dot-drop and the Post flight into colour swaps
const html = document.documentElement;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const still = () => REDUCED.matches;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const later = (ms, f) => setTimeout(f, ms);
const io = (f, o) => new IntersectionObserver(f, o);
const nowQ = new URLSearchParams(location.search).get('now');      // ?now=<ISO time> for testing the time states
const OFFSET = nowQ && !Number.isNaN(Date.parse(nowQ)) ? Date.parse(nowQ) - Date.now() : 0;
const now = () => Date.now() + OFFSET;
const css = getComputedStyle(html);
const tok = (n) => css.getPropertyValue(n).trim() || 'ease-out';  // the CSS's own easings (linear() or its fallback)
const EASE = tok('--ease'), SNAP = tok('--spring-snap'), OBJ = tok('--spring-object'), SPRING = tok('--spring-ready');
const ACCENT = '#FF6A13';
const fade = (el, ms = 240, y = 8, delay = 0) => still() || el.animate({ transform: [`translateY(${y}px)`, 'none'], opacity: [0, 1] }, { duration: ms, delay, easing: EASE, fill: 'backwards' });
const swap = (el, t) => {             // a short roll for numbers and words that change
  if (el.textContent === t) return;
  el.textContent = t;
  still() || el.animate({ transform: ['translateY(-45%)', 'none'], opacity: [0, 1] }, { duration: 120, easing: EASE });
};
const blink = (w) => w && !still() && w.animate({ transform: ['scaleY(1)', 'scaleY(.15)', 'scaleY(1)'] }, { duration: 180, easing: EASE });
const mkStop = () => {
  const s = document.createElement('span'), r = document.createElement('span');
  s.className = 'stop always'; r.className = 'sr'; r.textContent = '.'; s.append(r);
  return s;
};

// The orange dot of a stop is drawn by ::before, so find it with a zero-size probe on the baseline (spec 3.1).
function dotAt(stop) {
  const p = document.createElement('i');
  p.style.display = 'inline-block';
  stop.append(p);
  const r = p.getBoundingClientRect(), em = parseFloat(getComputedStyle(stop).fontSize);
  p.remove();
  return { x: r.left - 0.1365 * em, y: r.top - 0.0915 * em, d: 0.195 * em };
}

// A dot that flies in an arc from a to b (centres, in parent coordinates), d0 to d1 across: 12 keyframes on --ease-fly.
const flyEase = (x) => {               // cubic-bezier(.45, 0, .2, 1)
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (3 * t * (1 - t) * ((1 - t) * 0.45 + t * 0.2) + t ** 3 < x) lo = t; else hi = t; }
  return 3 * t * t * (1 - t) + t ** 3;
};
function flight(parent, a, b, d0, d1, lift, ms, done, fadeOut = 0) {
  const el = document.createElement('span');
  el.className = 'flyer';
  el.setAttribute('aria-hidden', 'true');
  el.style.width = el.style.height = `${d0}px`;
  parent.append(el);
  const frames = [];
  for (let i = 0; i < 12; i++) {
    const e = flyEase(i / 11);
    const x = a.x + (b.x - a.x) * e - d0 / 2, y = a.y + (b.y - a.y) * e - 4 * lift * e * (1 - e) - d0 / 2;
    frames.push({ transform: `translate(${x}px, ${y}px) scale(${1 + (d1 / d0 - 1) * e})` });
  }
  el.animate(frames, { duration: ms, fill: 'forwards' }).onfinish = () => {
    done();
    if (!fadeOut) return el.remove();
    el.animate({ opacity: [1, 0] }, { duration: fadeOut, easing: EASE, fill: 'forwards' }).onfinish = () => el.remove();
  };
}

// ---------- 3. section stops and dot-drop (spec 5.3, 7.1) ----------
const h1Stop = $('h1 .stop[data-dot]');
const hold = h1Stop && document.getAnimations?.().find((a) => a.animationName === 'hold-ink');
let dropped = !hold;                   // reduced motion (no hold-ink) or JS came late: no flight

// Each section's stops: its own [data-dot], or on text pages the "On this page" links to its h2.
const stopsOf = new Map();
for (const s of $$('main section')) {
  const own = $('[data-dot]', s), id = s.id || $('h2[id]', s)?.id;
  stopsOf.set(s, own ? [own] : id ? $$(`a[href="#${id}"] .stop`) : []);
}
const managed = [...stopsOf.values()].flat();
const ready = (st) => st !== h1Stop || dropped;
let nowSec;                            // undefined until the band observer first speaks
const h1Now = () => !managed.includes(h1Stop) || stopsOf.get(nowSec)?.includes(h1Stop);
function paint() {
  for (const [sec, stops] of stopsOf) for (const st of stops) {
    const on = sec === nowSec && ready(st);
    st.classList.toggle('is-now', on);
    if (!on) st.classList.remove('land');
  }
}
const land = (st) => { if (!still() && st.hasAttribute('data-dot')) st.classList.add('land'); };
function setNow(sec) {
  if (sec === nowSec) return;
  nowSec = sec;
  paint();
  for (const st of stopsOf.get(sec) || []) if (ready(st)) land(st);
}
function drop() {
  dropped = true;
  if (!managed.includes(h1Stop)) h1Stop.classList.add('is-now'); else paint();
  if (h1Now()) land(h1Stop);
}

// Before .js goes on, the no-JS rule keeps every section stop orange; keep them so until the band has spoken.
for (const st of $$('.stop[data-dot]')) if (ready(st)) st.classList.add('is-now');
html.classList.add('js');

if (stopsOf.size) {
  const band = io((es) => {
    let hit = null;
    for (const e of es) if (e.isIntersecting) hit = e.target;
    if (hit || nowSec === undefined) setNow(hit);
  }, { rootMargin: '-35% 0px -64% 0px' });
  for (const s of stopsOf.keys()) band.observe(s);
}

if (hold) {
  const t = hold.currentTime ?? 940;
  const logoDot = $('header .logo-dot');
  if (DOT_TRAVEL && !still() && logoDot && t <= 420) {
    later(420 - t, () => {
      const a = logoDot.getBoundingClientRect(), b = dotAt(h1Stop);
      const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      if (b.y < 0 || b.y > innerHeight || a.bottom < 0) return later(Math.max(0, 940 - (hold.currentTime ?? 940)), drop);
      // Orange now, under hold-ink: the stop is orange the frame hold-ink ends, with no ink-to-orange fade as it lands.
      if (h1Now()) h1Stop.classList.add('is-now');
      flight(document.body, { x: ax + scrollX, y: ay + scrollY }, { x: b.x + scrollX, y: b.y + scrollY }, a.width, b.d,
        Math.min(80, 0.25 * Math.hypot(b.x - ax, b.y - ay)), 520, drop);
    });
  } else later(Math.max(0, 940 - t), drop);
}

// ---------- 2. clock (spec 4.5, 8) ----------
const R = $('#reel'), getWord = $('[data-get-word]'), getLine = $('[data-get-line]');
const reel = R && $('[data-clock]', R) && (() => {
  const q = (s) => $(s, R);
  const label = q('[data-clock-label]'), digits = q('[data-digits]'), readyEl = q('[data-ready]'), line = q('[data-clock-line]');
  const skipB = q('[data-skip]'), postB = q('[data-post]'), backB = q('[data-back]'), stamps = $$('[data-stamp]', R);
  const dgs = $$('.dg', digits);
  const LIVE = 'Ready at 9 PM New York time.', READY = 'Post it, or keep it to yourself.',
    NIGHT = 'Tonight’s reels are out. A new three at\u00a0midnight.';
  let state = 'live', seq = 0;
  const at = (ms, my, f) => later(ms, () => my === seq && f());
  const only = (b) => { for (const x of [skipB, postB, backB]) x.hidden = x !== b; };

  function roll(g, ch, delay = 0) {    // one digit box: the old digit drops out, the new one drops in
    const old = g.lastElementChild;
    if (old.textContent === ch) return;
    if (still()) { old.textContent = ch; return; }
    const nu = document.createElement('span');
    nu.textContent = ch;
    g.append(nu);
    old.className = 'out';
    old.animate({ transform: ['none', 'translateY(45%)'], opacity: [1, 0] }, { duration: 120, delay, easing: EASE, fill: 'forwards' })
      .onfinish = () => old.remove();
    nu.animate({ transform: ['translateY(-45%)', 'none'], opacity: [0, 1] }, { duration: 120, delay, easing: EASE, fill: 'backwards' });
  }
  const put = (g, ch) => { const s = document.createElement('span'); s.textContent = ch; g.replaceChildren(s); };
  const write = (t, rolls) => [...hms(t).replace(/:/g, '')].forEach((ch, i) => (rolls ? roll : put)(dgs[i], ch));

  function toLive(t) {
    seq++; state = 'live';
    for (const el of [digits, readyEl, ...stamps, postB]) { el.getAnimations().forEach((a) => a.cancel()); el.style.visibility = ''; }
    label.textContent = 'Your reel in';
    digits.hidden = false; readyEl.hidden = true;
    for (const s of stamps) s.hidden = true;
    line.textContent = LIVE;
    write(t, false);
    const f = document.activeElement === backB;
    only(skipB);
    if (f) skipB.focus();
  }
  function toReady(night, animate) {
    const my = ++seq, f = document.activeElement === skipB;
    state = 'ready';
    for (const s of stamps) s.hidden = true;
    const show = () => {
      readyEl.getAnimations().forEach((a) => a.cancel());   // after Post it was faded out
      label.textContent = 'Tonight’s reel'; digits.hidden = true; readyEl.hidden = false;
      line.textContent = night ? NIGHT : READY;
    };
    if (!animate || still()) { show(); only(postB); if (f) postB.focus(); return; }
    skipB.hidden = true;                // its cell keeps its place (.clock-btns), so nothing below moves
    dgs.slice().reverse().forEach((g, i) => roll(g, '0', i * 20));
    digits.animate({ transform: ['none', 'translateY(-12px)'], opacity: [1, 0] }, { duration: 240, delay: 280, easing: EASE, fill: 'forwards' });
    at(540, my, () => {
      show();
      readyEl.animate({ transform: ['scale(.4) translateY(30%)', 'none'] }, { duration: 800, easing: SPRING });
      readyEl.animate({ opacity: [0, 1] }, { duration: 120 });
    });
    at(740, my, () => { only(postB); fade(postB); if (f) postB.focus(); });
  }
  function post() {
    if (state !== 'ready') return;
    const my = ++seq, f = document.activeElement === postB;
    state = 'posted';
    // Both stamps show; CSS lays out the one for this width (the clock's below 1024, the phone's above) and hides
    // "ready." under the clock's, so a resize or rotation after Post swaps them with nothing lost.
    const shown = () => stamps.find((s) => s.getClientRects().length);
    let gone;                           // "ready."'s fade-out below 1024, which makes room for the dot
    const landStamp = () => {
      for (const s of stamps) s.hidden = false;
      gone?.cancel();                   // CSS hides "ready." under the clock's stamp from here, at any width
      const stamp = shown();
      only(backB);
      const sr = document.createElement('span');   // the stamp says POSTED; screen readers get it here (the stamp is aria-hidden)
      sr.className = 'sr'; sr.textContent = 'Posted. ';
      line.replaceChildren(sr, 'Your friends can see it.');
      if (f) backB.focus();
      if (still()) return;
      const base = getComputedStyle(stamp).transform;
      stamp.animate({ transform: [`${base} scale(1.35)`, base] }, { duration: 590, easing: OBJ });
      stamp.animate({ opacity: [0, 1] }, { duration: 120 });
      fade(line, 140, 0);
      fade(backB);
    };
    if (still()) return landStamp();
    for (const s of stamps) s.hidden = false;   // laid out for a moment, so its stop can be measured (no paint between)
    const stamp = shown(), r = postB.getBoundingClientRect(), s = R.getBoundingClientRect(), b = dotAt($('.stop', stamp));
    for (const x of stamps) x.hidden = true;
    postB.animate({ transform: `scaleX(${r.height / r.width})`, backgroundColor: ACCENT, color: 'transparent' }, { duration: 140, easing: EASE, fill: 'forwards' });
    at(140, my, () => {
      postB.style.visibility = 'hidden';  // the flyer takes its place
      if (readyEl.parentElement.contains(stamp)) gone = readyEl.animate({ opacity: [1, 0] }, { duration: 200, easing: EASE, fill: 'forwards' });   // the dot lands in clear space
      if (!DOT_TRAVEL) return landStamp();
      flight(R, { x: r.left + r.width / 2 - s.left, y: r.top + r.height / 2 - s.top }, { x: b.x - s.left, y: b.y - s.top },
        r.height, b.d, 40, 460, () => my === seq && landStamp(), 120);
    });
  }
  skipB.addEventListener('click', () => state === 'live' && toReady(false, true));
  postB.addEventListener('click', post);
  backB.addEventListener('click', () => {   // Back to now: the real state, live or (after 9 PM) ready
    const t = toNine(new Date(now()));
    if (t === null) { postB.getAnimations().forEach((a) => a.cancel()); postB.style.visibility = ''; toReady(true, false); } else toLive(t);
  });

  let night = null;
  return {
    // Called every whole second. 21:00 in New York flips to ready; midnight flips back to live.
    tick(t, first) {
      const n = t === null;
      if (n !== night) {
        night = n;
        if (n) { if (state === 'live') toReady(true, !first); else if (state === 'ready') line.textContent = NIGHT; }
        else if (!first) toLive(t);
      }
      if (!n && state === 'live') write(t, !first);
    },
  };
})();

if (reel || getWord) {
  let timer, first = true;
  const tick = () => {
    clearTimeout(timer);
    const t = toNine(new Date(now()));
    const put = (el, x) => { if (el && el.textContent !== x) el.textContent = x; };
    put(getWord, t === null ? 'tomorrow' : 'at 9');
    put(getLine, `Free, for iPhone. ${t === null ? 'A new three at\u00a0midnight.' : 'Today’s three are waiting.'}`);
    reel?.tick(t, first);
    first = false;
    timer = later(1000 - (now() % 1000), tick);  // aimed at the next whole second
  };
  tick();
  document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(timer) : tick()));
}

// ---------- 4. pill and theme-color (spec 5.2) ----------
const pill = $('[data-pill]');
if (pill) {
  const heroB = $('[data-cta="hero"]'), getB = $('[data-cta="get"]');
  let heroOn = false, getOn = false;
  const o = io((es) => {
    for (const e of es) if (e.target === heroB) heroOn = e.isIntersecting; else getOn = e.isIntersecting;
    pill.dataset.pill = heroOn || getOn ? 'out' : 'in';   // one orange button per screen
  });
  for (const b of [heroB, getB]) if (b) o.observe(b);
}
{
  const meta = $('meta[name="theme-color"][media*="light"]');
  const wide = matchMedia('(min-width: 768px)');
  const night = { top: false, bottom: false };
  const ground = () => pill?.classList.toggle('on-video', wide.matches ? night.top : night.bottom);
  const strip = (edge, margin) => {    // what ground is under one edge of the screen
    const on = new Set();
    const o = io((es) => {
      for (const e of es) if (e.isIntersecting) on.add(e.target); else on.delete(e.target);
      night[edge] = [...on].some((el) => el.dataset.ground === 'night');
      if (edge === 'top' && meta) meta.content = night.top ? '#14110F' : '#FAF8F5';
      ground();
    }, { rootMargin: margin });
    for (const el of $$('main > section, body > footer')) o.observe(el);
  };
  strip('top', '0px 0px -98% 0px');
  if (pill) { strip('bottom', '-98% 0px 0px 0px'); wide.addEventListener('change', ground); }
}

// ---------- 5. acts and toys ----------
// The judge (4.3): "judging." hops once, swaps to 0, counts to 342, then the line rises. Once a page view.
const J = $('[data-judge]');
if (J && !still()) {
  const n = $('[data-score]', J), of = n.nextElementSibling, jl = $('[data-judge-line]', J), again = $('[data-judge-again]');
  let busy = false;
  const show = (el, on) => { el.style.opacity = on ? '' : '0'; };
  const pre = () => { n.replaceChildren('judging', mkStop()); show(of, false); show(jl, false); };
  const act = () => {
    if (busy) return;
    busy = true;
    again.setAttribute('aria-disabled', 'true');   // not hidden: it keeps its place and keyboard focus
    pre();
    n.lastChild.classList.add('hop');
    later(1500, () => {
      n.textContent = '0';
      show(of, true);
      for (const el of [n, of]) el.animate({ opacity: [0, 1] }, { duration: 140, easing: EASE });
      const t0 = performance.now() + 140;
      requestAnimationFrame(function count(t) {
        const k = Math.min(1, Math.max(0, (t - t0) / 900));
        n.textContent = String(Math.round(342 * (1 - (1 - k) ** 3)));
        if (k < 1) return requestAnimationFrame(count);
        show(jl, true);
        fade(jl);
        busy = false;
        again.hidden = false;
        again.removeAttribute('aria-disabled');
      });
    });
  };
  pre();                               // with JS the card waits in "judging." until it is on screen
  let dwell;                           // only once it stays on screen: a fast scroll past doesn't spend the act
  const o = io(([e]) => {
    clearTimeout(dwell);
    if (e.isIntersecting) dwell = later(250, () => { o.disconnect(); act(); });
  }, { threshold: 0.6 });
  o.observe(J);
  again.addEventListener('click', act);
}

// The vote (4.4): tap or slide a star; the front card leaves, the bonus grows, three votes and you're caught up.
const V = $('[data-vote]');
if (V) {
  const cards = $$('.vote-card', V), row = $('[data-stars]', V), stars = $$('.star', row), bonus = $('[data-bonus-n]', V);
  const caught = $('[data-caught]', V), again = $('[data-vote-again]', V), live = $('[data-vote-live]', V);
  const WORDS = ['not for me', 'okay', 'nice', 'great', 'love it'], BONUS = [0, 34, 67, 100];
  let votes = 0, busy = false, slide = null, slidAt = -1e9;
  const light = (n) => stars.forEach((s, i) => s.classList.toggle('lit', i < n));
  const starAt = (e) => { const s = document.elementFromPoint(e.clientX, e.clientY)?.closest('.star'); return s && row.contains(s) ? s : null; };
  const num = (s) => stars.indexOf(s) + 1;
  const leave = (c) => {
    c.dataset.pos = 'out';
    if (still()) { c.hidden = true; return; }
    c.animate({ opacity: [1, 0] }, { duration: 140, easing: EASE, fill: 'forwards' });   // gone before the move ends: no double exposure
    c.animate({ transform: ['none', 'translate(-24px, -16px) scale(.92)'] }, { duration: 280, easing: EASE, fill: 'forwards' })
      .onfinish = () => { c.hidden = true; };
  };
  function rate(n) {
    if (busy || votes > 2) return;
    busy = true;
    votes++;
    light(n);
    if (!still()) stars.slice(0, n).forEach((s, i) => s.firstElementChild.animate({ transform: ['scale(.6)', 'none'] }, { duration: 380, delay: i * 30, easing: SNAP, fill: 'backwards' }));
    const b = `+${BONUS[votes]}`;
    live.textContent = `Rated ${WORDS[n - 1]}. Your bonus is ${b}.${votes > 2 ? ' All caught up.' : ''}`;
    later(still() ? 0 : 300, () => {
      for (const c of cards) { const p = c.dataset.pos; if (p === '0') leave(c); else if (p === '1' || p === '2') c.dataset.pos = p - 1; }
      swap(bonus, b);
      light(0);
      busy = false;
      if (votes < 3) return;
      const f = row.contains(document.activeElement);
      for (const s of stars) s.disabled = true;
      caught.hidden = false;
      fade(caught);
      if (f) again.focus();
    });
  }
  row.addEventListener('pointerdown', (e) => {
    const s = e.target.closest('.star');
    if (!s || busy || votes > 2 || e.button) return;
    if (e.target.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId);  // touch captures by default
    slide = { id: e.pointerId, from: s };
    light(num(s));
  });
  row.addEventListener('pointermove', (e) => { if (slide?.id === e.pointerId) light(num(starAt(e))); });
  row.addEventListener('pointerup', (e) => {
    if (!slide) return;
    const s = starAt(e), from = slide.from;
    slide = null;
    if (s && s !== from) { slidAt = e.timeStamp; rate(num(s)); } else if (!s) light(0);
  });
  for (const ev of ['pointercancel', 'pointerleave']) row.addEventListener(ev, () => { slide = null; if (!busy) light(0); });
  row.addEventListener('click', (e) => {   // a tap, or Enter / Space
    const s = e.target.closest('.star');
    if (s && e.timeStamp - slidAt > 600) rate(num(s));
  });
  again.addEventListener('click', () => {
    const f = document.activeElement === again;
    votes = 0;
    cards.forEach((c, i) => { c.getAnimations().forEach((a) => a.cancel()); c.hidden = false; c.dataset.pos = i; });
    caught.hidden = true;
    for (const s of stars) s.disabled = false;
    swap(bonus, '+0');
    live.textContent = '';
    if (f) stars[0].focus();
  });
}

// ---------- 6. videos (spec 7.3) ----------
const AUTO = () => !still() && !navigator.connection?.saveData;
const vids = $$('video[data-video]').map((v) => {
  const box = v.parentElement;
  return { v, sound: $('[data-sound]', box), pause: $('[data-pause]', box), big: $('[data-play]', box), seen: false, held: false, blocked: false };
});
const icon = (b, id) => b.querySelector('use').setAttribute('href', id);
function ui(o) {
  const p = o.v.paused, big = p && (!AUTO() || o.blocked);
  if (o.big) o.big.hidden = !big;
  if (o.pause) {
    o.pause.hidden = big;
    o.pause.setAttribute('aria-label', p ? 'Play preview' : 'Pause preview');
    icon(o.pause, p ? '#i-play' : '#i-pause');
  }
}
function play(o) {                     // one video plays at a time
  for (const x of vids) if (x !== o && !x.v.paused) x.v.pause();
  o.v.play().then(() => { o.blocked = false; ui(o); }, (err) => { if (err.name === 'NotAllowedError') o.blocked = true; ui(o); });
}
const vio = io((es) => {
  for (const e of es) {
    const o = vids.find((x) => x.v === e.target);
    o.seen = e.intersectionRatio >= 0.5;
    clearTimeout(o.dwell);              // play only once it stays on screen: a fast scroll past fetches nothing
    if (o.seen) o.dwell = later(250, () => { if (o.seen && AUTO() && !o.held) play(o); });
    else if (!o.v.paused) {
      o.v.pause();
      const next = vids.find((x) => x.seen && x.v.paused && !x.held && AUTO());
      if (next) play(next);
    }
  }
}, { threshold: 0.5 });
for (const o of vids) {
  const { v } = o;
  v.addEventListener('play', () => ui(o));
  v.addEventListener('pause', () => ui(o));
  o.pause?.addEventListener('click', () => { if (v.paused) { o.held = false; play(o); } else { o.held = true; v.pause(); } });
  o.big?.addEventListener('click', () => {
    const f = document.activeElement === o.big;
    o.held = false; o.blocked = false;
    o.big.hidden = true;
    if (o.pause) { o.pause.hidden = false; if (f) o.pause.focus(); }
    play(o);
  });
  o.sound?.addEventListener('click', () => {   // sound only after a tap, on this video only
    const on = v.muted;
    v.muted = !on;
    o.sound.setAttribute('aria-pressed', String(on));   // the label stays "Sound": the pressed state says on or off
    icon(o.sound, on ? '#i-sound-on' : '#i-sound-off');
  });
  ui(o);
  vio.observe(v);
}
REDUCED.addEventListener('change', () => vids.forEach((o) => { if (!AUTO()) o.v.pause(); else if (o.seen && !o.held) play(o); ui(o); }));

// Styles (4.6): a radiogroup; the bullet hops to the pick; surprise me. winks and picks another style.
const W = $('[data-wheel]');
if (W) {
  const btns = $$('.style-btn', W), bullet = $('[data-bullet]', W), wink = $('.wink', bullet);
  const o = vids.find((x) => x.v.hasAttribute('data-preview'));
  const picked = $('[data-picked]'), pickedName = $('[data-picked-name]'), pickedLive = $('[data-picked-live]');
  const name = (b) => $('.name', b).textContent.replace(/\.$/, '');
  let cur = btns.findIndex((b) => b.getAttribute('aria-checked') === 'true'), playing = btns[cur].dataset.style;
  bullet.style.setProperty('--i', cur);
  const show = (b) => {
    playing = b.dataset.style;
    if (!o) return;
    o.v.poster = `/video/${playing}.webp`;
    o.v.src = `/video/${playing}.mp4`;
    o.v.setAttribute('aria-label', `${b.dataset.label} style, 8-second sample.`);
    if (o.seen && AUTO() && !o.held) play(o); else ui(o);
  };
  function select(i, focus, tapped) {
    const b = btns[i], surprise = b.dataset.style === 'surprise';
    if (i === cur && !surprise) return;
    const from = bullet.offsetTop, y0 = btns.map((x) => x.getBoundingClientRect().top);
    btns.forEach((x, j) => { x.setAttribute('aria-checked', String(j === i)); x.tabIndex = j === i ? 0 : -1; });
    if (focus) b.focus();
    bullet.style.setProperty('--i', i);
    const dy = from - bullet.offsetTop;
    if (!still() && i !== cur) {
      const k = (y, lift, sx, sy) => ({ transform: `translateY(${y}px) translateY(${lift}em) scale(${sx}, ${sy})` });
      bullet.animate([k(dy, 0, 1, 1), { ...k(dy * 0.6, -0.52, 1, 1), offset: 0.4 }, { ...k(0, 0, 1.2, 0.8), offset: 0.8 }, k(0, 0, 1, 1)], { duration: 280, easing: EASE });
      btns.forEach((x, j) => {          // rows that moved (a line opened or closed above them) ease from where they were
        const d = y0[j] - x.getBoundingClientRect().top;
        if (d) x.animate({ transform: [`translateY(${d}px)`, 'none'] }, { duration: 240, easing: EASE });
      });
      fade($('.style-line', b), 140, 8, 90);   // after the rows below have slid clear of it (about 80 ms), never under them
    }
    cur = i;
    W.classList.toggle('surprise', surprise);
    picked.hidden = !surprise;
    // Short phones (320 x 568): after a tap low in the list the preview can be mostly off the top, where it can't play.
    // Taps only: a keyboard pick keeps its focused name on screen.
    if (tapped && o && !o.seen) o.v.parentElement.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
    if (!surprise) return show(b);
    const pool = btns.filter((x) => x.dataset.style !== 'surprise' && x.dataset.style !== playing);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    pickedName.textContent = name(pick);
    pickedLive.textContent = `it picked ${name(pick)}.`;
    show(pick);
    later(300, () => blink(wink));
  }
  W.addEventListener('click', (e) => { const b = e.target.closest('.style-btn'); if (b) select(btns.indexOf(b), false, e.detail > 0); });
  W.addEventListener('keydown', (e) => {
    const n = btns.length, k = e.key;
    const to = k === 'ArrowDown' || k === 'ArrowRight' ? (cur + 1) % n : k === 'ArrowUp' || k === 'ArrowLeft' ? (cur + n - 1) % n
      : k === 'Home' ? 0 : k === 'End' ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    select(to, true);
  });
}

// Friends (4.7): a nudge shakes the ring; a 2-of-3 friend finishes 1.4 s later. Invite shares or copies the link.
const F = $('[data-friends]');
if (F) {
  const live = $('[data-friends-live]', F), doneN = $('[data-done-n]', F);
  const shake = [...Array(9)].map((_, i) => ({ transform: `translateX(${i % 2 ? -3 : 3}px)`, easing: 'step-end' })).concat({ transform: 'none' });
  for (const li of $$('[data-friend]', F)) {
    const b = $('[data-nudge]', li), who = li.dataset.friend, ring = $('.ring', li);
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-disabled')) return;
      b.setAttribute('aria-disabled', 'true');   // not disabled: the chip keeps keyboard focus
      b.setAttribute('aria-label', `Nudged ${who}`);
      b.textContent = 'Nudged';
      live.textContent = `Nudged ${who}.`;
      if (!still()) ring.animate(shake, { duration: 540 });
      if (li.dataset.lit !== '2') return;
      later(1400, () => {
        li.dataset.lit = '3';
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');   // the third arc, drawn from its start
        for (const [k, v] of [['cx', 24], ['cy', 24], ['r', 22.5], ['class', 'lit'], ['transform', 'rotate(252.58 24 24)']]) c.setAttribute(k, v);
        c.style.strokeDasharray = '37.22 141.37';
        c.style.strokeDashoffset = '0';
        $('g', ring).append(c);
        if (!still()) c.animate({ strokeDashoffset: [37.22, 0] }, { duration: 240, easing: EASE });
        $('[data-friend-line]', li).textContent = 'all three today';
        swap(doneN, String(+doneN.textContent + 1));
        live.textContent = `${who} got all three.`;
      });
    });
  }
}
const invite = $('[data-invite]');
if (invite) {
  const data = { title: 'RUSHES', text: 'Three shots. Every day.', url: 'https://rushes.day' };
  const copy = async () => {
    try { await navigator.clipboard.writeText(data.url); } catch { return; }
    const live = $('[data-friends-live]');
    invite.textContent = 'Link copied';
    if (live) live.textContent = 'Link copied.';
    later(2000, () => { invite.textContent = 'Invite friends'; if (live?.textContent === 'Link copied.') live.textContent = ''; });
  };
  if (!navigator.share && !navigator.clipboard?.writeText) invite.hidden = true;
  invite.addEventListener('click', async () => {
    if (!navigator.share) return copy();
    try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') copy(); }
  });
}

// Blinks: the nav logo on hover or focus, the footer mark once when the footer is half on screen.
const logo = $('[data-logo]');
if (logo) {
  const w = $('.wink', logo);
  logo.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && blink(w));
  logo.addEventListener('focus', () => blink(w));
}
const foot = $('[data-foot-mark]');
if (foot) {
  const o = io(([e]) => { if (e.isIntersecting) { o.disconnect(); blink($('.wink', foot)); } }, { threshold: 0.5 });
  o.observe(foot.closest('footer') || foot);
}
