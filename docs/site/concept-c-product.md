# rushes.day, concept C: the product is the show

Written 2026-12-10. One of three competing concepts for the landing page in `site/` (plain HTML/CSS/vanilla JS, no
build step, Vercel, `cleanUrls`). Read with `mobile/DESIGN.md` (law), `docs/site/research-app.md` (facts, tokens,
what must not be claimed), `research-seo.md` (head, JSON-LD, `/get`, CSP) and `research-inspiration.md`.

---

## 0. The idea

**One line:** rushes.day is a RUSHES day you can play in the browser: swipe your three, shoot the empty one and watch
the judge score it, vote and climb the Board, pick a style and hear it, skip to 9 PM and post your reel, nudge a
friend. Every toy is a real app screen rebuilt in HTML at the app's own sizes (1 iOS pt = 1 CSS px), with the app's
words, springs and curve.

**The loop a visitor plays, top to bottom.** The page remembers what you did, like the app would:

1. **Home.** Your three cards: two shot and scored, the third ("a small win") empty with a Shoot button.
2. **The judge.** Shoot it. "judging." hops, the score counts to 342 out of 400, the judge says one line. Your deck
   card and your Board row update.
3. **The Board.** Vote on three photos (hold and slide up through five stars). Your voting bonus lands on each of
   your photos and you climb, from #8 to the podium at #2 if you shot and voted.
4. **Styles** (the page turns ink, like the app's style screen). Tap a style name; its real 8-second preview plays.
5. **9 PM.** The real countdown to 9 PM New York time. "Skip to 9 PM" rolls it to zero, "ready." lands, you press
   Post, the button becomes the dot, flies, and lands as the full stop of a POSTED stamp.
6. **Friends.** Nudge someone on 2 of 3; their ring buzzes, then fills. "2 of 6 done" becomes "3 of 6 done".
7. **Where it's made.** Pick our server, words only or your phone and watch what leaves the phone.
8. **Questions**, then **see you at 9.** and the giant winking wordmark.

On a phone, the first screen **is** the app's Home: no phone frame, the page's header is the app's header, the deck is
the app's deck at 1:1, and the orange button sits where "Make it early" sits. On a desktop the same screens sit in a
phone frame beside the words, plus a QR code.

---

## 1. Rules this concept keeps (so nobody has to ask)

- **Two colours.** Ink and orange and their greys. Orange fills: the main button, what is selected, the dot. Orange
  words in light mode use `--accent-text` `#B8430A`; button labels are ink on orange, never white.
- **One orange button per screen.** The floating glass pill (section 3.8) hides whenever a section's own orange button
  is on screen. Second actions are grey pills, third are quiet orange words.
- **The dot means something.** Logo, the full stop on headings (as on the approved App Store slides), the "now" pip,
  the hop on "judging.", the Post flight. Never a bullet, never in a pill.
- **No word "TikTok" anywhere:** copy, alt, file names, JSON-LD. The style is "robot voice"; its files are
  `robot.mp4` / `robot.webp`.
- **No invented claims.** No user counts, ratings, quotes, press, "best". Scores, names and ranks inside the toys are
  sample UI states, said once in the footer: "The photos and names on this page are samples. The photos were made by AI."
- **CSP from research-seo §12:** one `style.css`, one deferred `site.js`, no inline `<style>` or `style=""`. JS sets
  `el.style.transform` / `el.style.setProperty('--x', …)` only (CSSOM is allowed).
- **Nothing a tap starts runs longer than 300 ms**, except where the app itself takes longer and the numbers below come
  from the app (judging hop, score count, Post flight, "ready." spring).
- **No library.** Pointer Events, IntersectionObserver, `requestAnimationFrame`, View Transitions (progressive),
  `<details>`. No smooth-scroll hijack, no scroll-linked animation, no fade-in on scroll.
- **Before building:** answer `docs/licensing/README.md` for the site and add its row to `docs/licensing/assets.md`
  (draft in research-app §9; add "icons drawn for the site, ours" and "two crops of `screens/board.png`").

---

## 2. Tokens (`style.css`, top)

Everything comes from `mobile/src/theme.ts`; the site adds section-scale spacing (48 / 64 / 96 / 128) and the phone
frame colours from the approved `docs/app-store/screenshots/screenshots.html`.

```css
:root {
  color-scheme: light dark;
  /* theme.ts light */
  --bg: #FAF8F5; --surface: #FFFFFF; --fill: #EFECE7; --text: #14110F; --text-muted: #6B635A;
  --line: rgba(20,17,15,.10); --accent: #FF6A13; --on-accent: #14110F; --accent-text: #B8430A; --red: #C62828;
  --band: #F6EFE4;                               /* the warm cream band (App Store slides' cream) */
  --shadow: 0 8px 32px rgba(20,17,15,.08);       /* the one shadow; 32 px reads like iOS radius 24 */
  --focus: #B8430A;
  /* fixed in both modes */
  --ink: #14110F; --cream: #F6EFE4; --orange: #FF6A13; --on-photo-line: rgba(246,239,228,.8);
  --bezel: #0B0908; --bezel-ring: #CFC7BC;       /* screenshots.html */
  --veil: rgba(20,17,15,.45);                    /* Shots.tsx veil while sending/judging */

  /* faces */
  --font-display: "Nunito", "Nunito Fallback", ui-rounded, sans-serif;           /* weight 900 only */
  --font-title: "Plus Jakarta Sans", "Jakarta Fallback", system-ui, sans-serif;  /* 600 / 700 / 800 */
  --font-body: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;

  /* space: the app's steps, then the site's section steps */
  --s-xs: 4px; --s-s: 8px; --s-m: 12px; --s-l: 16px; --s-xl: 24px; --s-xxl: 32px;
  --s-3: 48px; --s-4: 64px; --s-5: 96px; --s-6: 128px;
  --side: 20px;                 /* page margin: 20 phone, 32 at >=768, auto (wrap centred) at >=1264 */
  --wrap: 1200px;               /* content width; at 1440 the edges sit at 120 px */
  --sec-pad: 64px;              /* section top/bottom: 64 phone, 96 at >=1024 */

  /* shape and controls */
  --r-tile: 12px; --r-card: 24px; --r-pill: 999px; --r-stamp: 8px;
  --h-main: 56px; --h-pill: 48px; --h-chip: 36px; --hit: 44px;

  /* motion (research-app §2.5, sampled from the app's springs) */
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-fly: cubic-bezier(0.45, 0, 0.2, 1);
  --dur-press: 80ms; --dur-swap: 140ms; --dur-screen: 240ms;
  --spring-snap: linear(0, .048, .155, .278, .414, .54, .651, .739, .815, .874, .918, .949, .972, .988, .998, 1.004,
    1.007, 1.008, 1.008, 1.008, 1.007, 1.005, 1.004, 1.003, 1);                       /* use with 380ms */
  --spring-object: linear(0, .071, .225, .419, .603, .769, .895, .987, 1.043, 1.073, 1.082, 1.077, 1.064, 1.049,
    1.034, 1.02, 1.009, 1.002, .997, .994, .993, .994, .995, .996, 1);                /* use with 590ms */
  --spring-ready: linear(0, .123, .405, .71, .973, 1.139, 1.212, 1.209, 1.161, 1.095, 1.03, .984, .959, .952, .959,
    .973, .987, .999, 1.007, 1.01, 1.01, 1.007, 1.004, 1.001, 1);                     /* use with 800ms */
}
@supports not (transition-timing-function: linear(0, 1)) {
  :root { --spring-snap: var(--ease); --spring-object: cubic-bezier(.34, 1.56, .64, 1); --spring-ready: cubic-bezier(.34, 1.56, .64, 1); }
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #14110F; --surface: #211C19; --fill: #2C2622; --text: #F6EFE4; --text-muted: #A69E94;
    --line: rgba(246,239,228,.14); --accent-text: #FF6A13; --red: #FF3B30; --band: #211C19; --shadow: none;
    --focus: #FF6A13; --bezel-ring: #3A332E; }
}
/* Always dark: the styles and 9 PM band, every phone screen showing video, everything over a photo. */
.night, .on-video { --bg: #14110F; --surface: #211C19; --fill: #2C2622; --text: #F6EFE4; --text-muted: #A69E94;
  --line: rgba(246,239,228,.14); --accent-text: #FF6A13; --shadow: none; --focus: #FF6A13; --bezel-ring: #3A332E;
  background: var(--bg); color: var(--text); }
@media (min-width: 768px)  { :root { --side: 32px; } }
@media (min-width: 1024px) { :root { --sec-pad: 96px; } }
```

**Type** (font files and `@font-face` incl. the two size-matched fallbacks: research-seo §10.4, copy as written).

| Name | Face | Size / line | Tracking | Used for |
|---|---|---|---|---|
| `.h1` | PJS 800 | `clamp(44px, 7.2vw, 104px)` / 1.04 | -0.035em | the one H1, `text-wrap: balance` |
| `.h2` | PJS 800 | `clamp(34px, 4.4vw, 64px)` / 1.06 | -0.03em | every section title, ends in `<span class="stop">.</span>` |
| `.big` | Nunito 900 | `clamp(72px, 15vw, 216px)` / 1 | -0.0156em | the 9 PM countdown, "ready.", "see you at 9." |
| `.display-m` | Nunito 900 | 48 / 1 | -0.0156em | style names on desktop, "all caught up." |
| `.display-s` | Nunito 900 | 34 / 1 | -0.0156em | scores, style names on phone, "judging." |
| `.hero-t` | PJS 800 | 34 / 40 | -0.8px | an empty card's shot words (app `type.hero`) |
| `.heading` | PJS 800 | 28 / 34 | -0.5px | "Today's Three" |
| `.title` | PJS 700 | 22 / 28 | -0.3px | card names, panel titles |
| `.button` | PJS 700 | 17 / 22 | 0 | every button, sentence case |
| `.label` | PJS 600 | 13 / 18 | 1px, CAPS | THING, PLACE, MOMENT, PTS, OF 400, HOUSE |
| `.lede` | system 400 | `clamp(17px, 1.35vw, 19px)` / 1.47 | 0 | the line under each H2, `--text-muted`, max 34ch |
| `.body` | system 400 | 17 / 26 | 0 | answers, legal text, max 62ch |
| `.subhead` | system 400 | 15 / 20 | 0 | judge lines, row sub-lines |
| `.caption` | system 400 | 13 / 18 | 0 | footer small print, microcopy under buttons |

`.stop { color: var(--orange); }` (the dot is punctuation-as-logo; WCAG treats it as decoration). Digits in Nunito are
all 0.6 em wide; also set `font-variant-numeric: tabular-nums` on every number.

---

## 3. Shared pieces

### 3.1 Buttons (DESIGN rule 8)

| Class | Look | Size |
|---|---|---|
| `.btn-main` | `--accent` fill, `--on-accent` label, `.button` type | 56 tall, padding 0 24 (0 32 at >=1024), `--r-pill`; full width on phones |
| `.btn-grey` | `--fill` fill, `--text` label | 48 tall, padding 0 20 |
| `.btn-quiet` | `--accent-text` words, no fill | 44 tall, padding 0 12 |
| `.btn-ink` | `--text` fill, `--surface` label, camera icon 20 before the word | 48 tall, padding 0 16, gap 8 (the empty card's Shoot) |
| `.chip` | `--fill`, ink words, PJS 700 15/20; selected: `--accent` fill, ink words | 36 tall, padding 0 14; `::after { inset: -4px }` makes the hit 44 |
| `.glass-btn` | `rgba(20,17,15,.45)` + `backdrop-filter: blur(20px) saturate(1.6)`, cream icon 20 | 44 round, only over video |

States on every button and tappable card: `m-press` (section 6). Hover (`@media (hover: hover)`): translateY(-1px) and,
in light mode only, `--shadow`; 140 ms `--ease`. Focus: `outline: 3px solid var(--focus); outline-offset: 3px`.

### 3.2 Icons (drawn for the site, ours; SF Symbols may not be used outside apps)

Inline SVG, `viewBox="0 0 24 24"`, `fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round;
stroke-linejoin: round`, `aria-hidden="true"`, shown at 20 or 24. One weight on the whole site. Rendered and checked on
2026-12-10.

| Name | Paths |
|---|---|
| camera | `<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>` |
| pencil | `<path d="M5 19l1-4L15.5 5.5a2.1 2.1 0 0 1 3 3L9 18z"/><path d="M13.5 7.5l3 3"/>` |
| sound | `<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5a3.5 3.5 0 0 1 0 5"/><path d="M18.5 7a7 7 0 0 1 0 10"/>` |
| muted | `<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 10l4 4M20 10l-4 4"/>` |
| pause | `<path d="M9 6v12M15 6v12"/>` |
| play | `<path d="M8 5.5v13l10-6.5z"/>` |
| heart | `<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>` (liked: `fill` and `stroke` `--orange`) |
| share | `<path d="M12 14V3.5"/><path d="M8 7.5l4-4 4 4"/><path d="M7 11H5.5v9.5h13V11H17"/>` |
| star | `<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>` (lit: filled `--orange`) |
| home | `<path d="M4 10.5L12 4l8 6.5V20h-5v-5.5H9V20H4z"/>` |
| board | `<path d="M3 20.5h18M4 20.5v-8h5.5v8M9.5 20.5V6h5v14.5M14.5 20.5v-5.5H20v5.5"/>` |
| friends | `<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.2A5 5 0 0 1 21.5 19"/>` |
| plus | `<path d="M12 5v14M5 12h14"/>` |

### 3.3 The phone frame (`.phone`), >=768 only

The screen is built at the app's size, **390 x 844 CSS px** (the iPhone 17e the screenshots come from), and the whole
frame is scaled with CSS `zoom` so it lays out at its zoomed size (Chrome, Safari, Firefox 126+).

```css
.phone { width: 402px; height: 856px; padding: 6px; border-radius: 61px; background: var(--bezel);
  box-shadow: 0 0 0 3px var(--bezel-ring), 0 40px 90px rgba(20,17,15,.16); zoom: .86; flex: none; }
.night .phone { box-shadow: 0 0 0 3px var(--bezel-ring); }                      /* no drop shadow on ink */
@media (prefers-color-scheme: dark) { .phone { box-shadow: 0 0 0 3px var(--bezel-ring); } }
.screen { width: 390px; height: 844px; border-radius: 55px; overflow: hidden; position: relative;
  background: var(--bg); color: var(--text); }
@media (min-width: 1024px) and (max-height: 879px) { .phone { zoom: .74; } }
@media (min-width: 768px) and (max-width: 1023px)  { .phone { zoom: .8; } }
```

Status bar inside every screen: 54 tall, "9:41" at left 40 / top 18 in system 600 17, and on the right three drawn
shapes in `currentColor` (4 bars 3x[5,7,9,11] gap 2; a 3-arc wifi; a battery 25x12 radius 4 with a 2x5 cap). On video
screens they are cream.

**Below 768 there is no frame.** The hero's Home and the style screen become the page itself (sections 4.1, 4.4).

### 3.4 The shot card (`.shot`, the app's `Shots.tsx` card)

Width 62% of the 390 screen = **242 x 375** (ratio 1.55). Radius 24, `overflow: hidden`, `--surface` behind.

- **Scored:** photo `object-fit: cover`. Two shades over it (theme `Shade`): top 28% high
  `linear-gradient(#14110FE6, #14110FA6 55%, #14110F00)`; bottom 60% high `linear-gradient(#14110F00, #14110FA6 45%,
  #14110FE6)`. These are legibility shades on a photo, the app's own. Top row at 16/16/16: caps `.label` THING / PLACE /
  MOMENT in `--on-photo-line`, under it the shot words in `.title` cream; on the right (MOMENT only, once shot) a 36
  round `rgba(20,17,15,.65)` disc with the pencil, `aria-label="Swap"`. Bottom block at 16/16/16, gap 4: score row
  (`.display-s` cream number, then `.label` "PTS" in `--on-photo-line` with margin-left -4 and margin-top 8, then the
  rank pill: padding 3 10, `--r-pill`, 1.5px solid `--orange`, PJS 800 13 orange, tracking .5), then the judge line in
  `.subhead` `--on-photo-line`, two lines max.
- **Empty ("wanted"):** `--surface` card, padding 16, column, space-between. Behind it the ghost: the same photo that
  will land, `filter: blur(40px)`, opacity .28. Top: caps `.label` muted "MOMENT", the words in `.hero-t` ("a small
  win"). Bottom, gap 12: `.subhead` muted "2 friends are in.", then `.btn-ink` "Shoot", full card width.
- **Judging:** photo shown, `--veil` over it, bottom block replaced by `.display-s` "judging" plus the hopping dot as
  its full stop (`m-hop`).

### 3.5 The Home deck (`.deck`)

Three `.shot` cards in a row that hold their own positions (no scroll container). Front card centred; neighbours at
scale .84, cards two away at .756 tucked behind; centre-to-centre step `card * (1 + .84) / 2 + 8` = **230.6 px**
(at card 242). Under it three 8 px pips, gap 8, `min-height: 44`, front one `--accent`, others `--text-muted` at .35.

- Drag with a pointer anywhere on the deck (`touch-action: pan-y`, so vertical page scroll still works): cards follow
  the finger 1:1; on release go one step if the flick is faster than .3 px/ms in its direction, else to the nearest;
  `m-deck`. Click or tap a side card: it comes to the front. `←` / `→` when the deck has focus.
- ARIA: `role="group" aria-roledescription="carousel" aria-label="Today's three"`; each card `role="group"
  aria-roledescription="shot" aria-label="Place: a place to sit, 742 points, number 2"`; a visually hidden
  `aria-live="polite"` line says the new front card.
- Starts with PLACE in front (as the app's screenshot does).

### 3.6 The rank ring (`.ring`)

A three-part ring round a face (app `Ringed`): SVG circle, stroke `max(3, size/16)`, gap between parts 2.3 x stroke,
round caps, from 12 o'clock (`rotate(-90deg)`). Lit parts `--orange`, unlit `--text-muted` at .35. Faces are 40 round
`--fill` circles with the ink initial in PJS 800 17 (no per-person colours on the site). "You" is a `y`.

### 3.7 Nav (every page)

- **Desktop (>=1024):** 72 tall, not sticky, inside the hero's top. Left: the wordmark (`wordmark.svg` inline, fill
  `--orange`, **30 px tall**, 144.7 wide) + 8 gap + the logo (inline, 30 tall, 69 wide: dot `--orange`, wink
  `--text`), one link to `/`, `aria-label="RUSHES, home"`. Right: three `.btn-quiet`-sized text links in `--text`,
  PJS 600 15: "Styles" `#styles`, "Board" `#board`, "Questions" `#faq`, gap 8; underline draws on hover. No button
  (the hero's phone holds the orange one).
- **Phone (<1024):** 56 tall (app header: padding 8 top, 20 sides, min-height 44), wordmark 27.4 tall (132 wide) +
  logo 27.5 tall, gap 8. Right: one quiet link "Questions". Nothing else.
- Skip link first in `<body>`: "Skip to content", visible on focus, top 8 left 8, `.btn-grey` look, z above all.

### 3.8 The floating pill (`.pill`, the app's glass pill that drops in after page 1)

Fixed, top `12px + env(safe-area-inset-top)`, centred, 56 tall, padding 6 6 6 16, `--r-pill`, always dark glass:
`background: rgba(20,17,15,.62); backdrop-filter: blur(20px) saturate(1.6); border: 1px solid rgba(246,239,228,.14)`
(solid `#211C19` where `backdrop-filter` is unsupported). Content: the logo (dot orange, wink cream) 22 tall, linking
to the top; gap 12; an orange button "Join the beta", 44 tall, padding 0 16, PJS 700 15.

Shows (`m-pill`) when the hero's CTA has left the viewport **and** no element with `[data-main]` (each section's own
orange button, the close CTA) is at least partly on screen. One IntersectionObserver on all of them.

### 3.9 Footer (every page)

Inside the closing ink band on the home page; on its own ink band (`.night`, padding 64/96) on the other pages.

1. The giant mark: wordmark + 3% gap + logo as one inline SVG row, width 100% of `--wrap` (at 1200 wide it is 160
   tall; at 350 wide, 47). Wordmark orange, wink cream. The wink blinks once when the row first comes into view (`m-wink`).
2. 32 below: link row, PJS 600 15, cream, gap 24, wraps on phones: Privacy `/privacy`, Terms `/terms`, Support
   `/support`, Credits `/credits`, `konrad@konradfischer.com` (mailto).
3. 24 below, `.caption` `--text-muted`, one line each, max 72ch:
   - "Rushes are a film's dailies: the raw footage of one day's shoot."
   - "The photos and names on this page are samples. The photos were made by AI."
   - "Music in the style previews: Kevin MacLeod (incompetech.com), CC BY 4.0, and Grieg, public domain. Full credits." ("Full credits" links `/credits`.)
   - "RUSHES is for people 13 and older. Apple, iPhone, App Store and TestFlight are trademarks of Apple Inc."
   - "© 2026 Konrad Fischer"

---

## 4. The home page, section by section

Every section is `main > section` with one `.wrap` (max-width `--wrap`, margin-inline auto, padding-inline `--side`),
its `h2` first, `padding-block: var(--sec-pad)`, `min-height: 100svh` at >=1024 (content top-aligned). Grid at
>=1024: 12 columns, gutter 24 (column 78 px at 1200). Grounds top to bottom:

| # | id | Ground (light) | One idea | Main control |
|---|---|---|---|---|
| 1 | `top` | `--bg` | Three shots, every day | Join the beta (in the phone) / QR |
| 2 | `judge` | `--bg` | An AI judge scores each one | Shoot (ink) |
| 3 | `board` | `--band` | Vote, and climb | the five stars |
| 4 | `styles` | `.night` | Pick how your reel sounds | Go with … (orange) |
| 5 | `nine` | `.night` | At 9 it's ready; post it | Skip to 9 PM (grey), then Post (orange) |
| 6 | `friends` | `--bg` | See your friends' days | Invite friends (orange) |
| 7 | `where` | `--band` | You choose where your reel is made | the three-way track |
| 8 | `faq` | `--bg` | Questions | `<details>` |
| 9 | `close` | `.night` | see you at 9. | Join the beta (orange) |

The ink band (4, 5) is a hard cut, no fade: "content cuts, objects spring", and the app's style pick, making screen
and reels are always dark. In dark mode the bands simply read as `--bg` / `--surface`.

### 4.1 Hero, `#top`

**Copy**

- H1: **Three shots<span class=stop>.</span> Every day<span class=stop>.</span>** (both stops orange, as slide 1)
- Lede: **A daily photo challenge for you and your friends: a thing, a place and a moment. At 9 tonight, RUSHES cuts
  your day into a reel.**
- CTA: **Join the beta** (`<a class="btn-main" href="/get" data-cta>`)
- Under it, `.caption` muted, centred on phones: **Free. iPhone only. Opens Apple's TestFlight first.**
- Desktop QR card: title **Scan to join the beta** (PJS 700 17), line **Opens Apple's TestFlight on your iPhone.
  Free.** (`.subhead` muted), link **rushes.day/get** (`.btn-quiet`, to `/get`).
- Inside the phone (desktop): "Your reel in" + live countdown; ring names "You", "paper.boat", "night.owl",
  "blue.kettle"; tab labels "Home", "Camera", "Board", "Friends".

**Desktop, 1440 x 900**

- Nav on top (72). The rest is a 12-column grid, vertically centred in `100svh - 72`.
- Columns 1-6: H1 (104 px, two lines, 216 tall), 24 gap, lede (19/28, three lines at 34ch), 40 gap, QR card:
  `--surface`, radius 24, padding 16, `--shadow`, width 400, row: QR tile 112 x 112 (`--cream` square radius 12,
  ink modules, the orange dot 22 across in its middle) + 16 gap + the three text lines stacked, gap 4.
- Columns 8-12: the phone (402 x 856 at zoom .86 = 346 x 736), centred in its columns, showing **Home**, laid out at the
  app's pt positions (measured from `screens/home.png`):
  - status bar 0-54; app header row centred at y 77: wordmark 132 wide at x 20, logo beside it, gap 8; on the right
    at x 326 a 44 round avatar: `--fill` circle 36 with ink "y", inside a 44 ring with 2 of 3 parts lit (3 of 3 once
    you shoot in `#judge`).
  - deck top 115, cards 242 x 375 (bottom 490).
  - pips centred at y 533 (no grid button: the camera roll is not on the site).
  - countdown block at x 20: "Your reel in" `.subhead` muted at y 512, the digits `07:09:28` in Nunito 900 28 at y 530
    (`m-roll` each second).
  - rings row top 579: four faces at 56 (ring 56, face 48), columns 90 wide from x 20, names `.caption` under them
    (You, paper.boat, night.owl, blue.kettle), lit parts 2/3, 3/3, 3/3, 1/3.
  - main button at y 689-745, x 20-370: `.btn-main` **Join the beta** (`href="/get"`, `data-cta`). This is the
    hero's one orange button.
  - tab bar at y 761-823, x 20-370: glass `rgba(250,248,245,.72)` + blur (light) / `rgba(33,28,25,.72)` (dark),
    radius pill, four items each icon 24 + `.caption` label, Home shown selected (a `--fill` pill behind it). Each item
    is a link: Home `#top`, Camera `#judge`, Board `#board`, Friends `#friends`.
- Hero entrance `m-enter`, then `m-deal`, then `m-count` on the front card.

**Phone, 390 x 844 (no frame; the page is Home)**

One column, `min-height: 100svh`, everything inside 20 px sides:

| Piece | Spacing / size |
|---|---|
| nav (app header) | 56 |
| H1 | margin-top 12, 44/46, two lines (92) |
| lede | margin-top 8, 17/22 muted, three lines (66) |
| deck | margin-top 20; card **52% of the width = 203 x 315**, step = 203 x .92 + 8 = 194.8; neighbours peek past the 20 px margins (the deck is full-bleed: `margin-inline: -20px`) |
| pips | min-height 44 (holds the 8 px dots) |
| countdown row | "Your reel in" 15/20 muted, digits Nunito 28, left aligned; 46 tall |
| CTA | margin-top 16, `.btn-main` full width 56 |
| microcopy | margin-top 8, `.caption` muted, centred |

Sum ~ 750. At `max-height: 760px` the card is 46% (179 x 278). No rings row, no tab bar, no QR on phones.

**Building one DOM for both:** the phone's children are real elements in the hero grid. At <768, `.phone` and
`.screen` are `display: contents`, the status bar, the app header, the rings row and the tab bar are `hidden` by a
class, and the hero grid orders `h1, lede, deck, pips, countdown, cta, micro` with `order`. At >=768 they live inside
the frame. Only the deck card size changes (`--card: 242px` in the frame, `52vw`/`46vw` on phones).

**The deck's content** (day 21 of `mobile/src/lib/shots-list.ts`: "something fast / a place to sit / a small win")

| Card | Photo | State | Score / rank | Judge's line |
|---|---|---|---|---|
| THING, "something fast" | `shot-train` (story poster) | scored | 655 + bonus, rank from the "1" board | "the train didn't wait. you got it anyway." |
| PLACE, "a place to sit" | `shot-dog` (nature poster) | scored, front | 742 + bonus, rank from the "2" board | "a dog, a sofa, no plans." |
| MOMENT, "a small win" | `shot-icecream` (one line poster) | **empty** until shot | after: 342 + bonus | "a cone, the sea, a race against the sun." |

Shooting MOMENT here runs the same `shoot()` as `#judge` (one state, section 5).

### 4.2 The judge, `#judge`

**Copy**

- H2: **An AI judge scores every shot<span class=stop>.</span>**
- Lede: **Out of 400, with one line about it. Then everyone votes for up to 500 more, and voting fair adds up to 100.**
- Rows (plain rows, hairline `--line` between, each 56 tall; left `.title` at 19/26, right PJS 800 19 tabular):
  **The judge** — **up to 400** · **Everyone's votes** — **up to 500** · **Voting fair** — **up to 100**, then a last
  row without hairline in `--text`: **One shot** — **up to 1,000**.
- Under the rows, 24 gap, `.subhead` muted: **No faces, please. Hands, backs, shadows and pets are fine.**
- In the card: "MOMENT", "a small win", "2 friends are in.", **Shoot**; then "judging"; then "342" + "OF 400"; then the
  judge's line in a small cream-on-ink card under the score: **a cone, the sea, a race against the sun.**

**Desktop:** card left, words right. Columns 1-5: the shot card at **1.5x the app** (`zoom: 1.5` on a 242 x 375
`.shot` = 363 x 563), top-aligned with the H2's cap height. Columns 7-12: H2 (64, two lines), 24, lede, 40, rows
(max-width 440), 24, the no-faces line.

**Phone:** H2, lede, then the card centred at zoom 1.2 (290 x 450), then rows full width, then the line. ~1.5 screens.

**Behaviour:** `shoot()` (section 5, `m-shoot`). After the judge's line lands, a `.btn-quiet` **Shoot it again**
appears under the card (and the pencil on the card does the same): both put MOMENT back to empty, minus its points.
Keyboard: the Shoot button is a `<button>`; state changes are announced by an `aria-live="polite"` line: "Judging.",
then "342 out of 400. a cone, the sea, a race against the sun."

### 4.3 The Board, `#board`

**Copy**

- H2: **Vote on today's photos<span class=stop>.</span>** (approved slide 4)
- Lede: **You see the shot's words, never whose photo it is. Hold, slide up through five stars, let go.**
- Second line, `.caption` muted, 8 below the lede: **Points are just for fun: no prizes, no money value. The board is
  final at 9 PM New York time.**
- Star labels (beside the lit star while choosing, and each star's `aria-label`): **not for me**, **okay**, **nice**,
  **great**, **love it**.
- When the three are done: **all caught up.** (`.display-m` desktop / `.display-s` phone, orange stop) and
  `.btn-quiet` **Vote again**.
- Board header: track **Overall · 1 · 2 · 3**, and at its right the live time left: **6h** (PJS 800 20) over
  **left** (`.caption` muted); after 9 PM NY: **Final**.
- Rows: names, judge's lines and points from the data in section 5; house players carry a `.label` muted **HOUSE**
  after the name.

**Desktop:** columns 1-5: H2 (two lines), lede, small line, 32 gap, the **vote stack**: card 300 x 420 (radius 24,
photo cover, top shade 28%, caps `.label` THING/PLACE/MOMENT in `--on-photo-line` and the shot words in `.title` cream
at 16/16), and 12 to its right the **star column**: five 44 x 44 star buttons stacked bottom-up from "not for me" to
"love it", 8 apart (column 252 tall, bottom-aligned with the card); the label of the star under the pointer shows to
the right of the column in `.subhead`. Columns 7-12: **the Board**, frameless, built at the app's pt sizes inside a
390-wide box at `zoom: 1.2` (468 x ~640):

| Part | App size (pt) |
|---|---|
| track | `--fill` pill 40 tall, padding 4; segments Overall (flex 3), 1, 2, 3 (flex 1); selected = orange pill 32 tall, ink PJS 700 15; others `--text-muted` PJS 700 15; time-left block 48 wide to its right |
| podium | margin-top 16; three cards bottom-aligned, gap 12: second and third 104 x 155, first 113 x 173; radius 18 (the app's look at this size); photo cover, bottom shade 60%; rank in Nunito 900 34 cream at 10/12; name PJS 700 17 cream and "1,931 pts" `.subhead` `--on-photo-line` at bottom 10/12; **your card has a 3px `--orange` ring** (inset box-shadow) |
| rows | margin-top 16; five rows (ranks 4-8) 66 tall, hairline between; rank `.subhead` muted 24 wide; face 32; gap 12; name PJS 700 17 + judge's line `.subhead` muted, one line, ellipsis; points PJS 700 17 "1,895 pts" right-aligned; thumb 40 x 50 radius 8, 12 from the points |
| your row | `background: rgba(255,106,19,.10)` (light) / `.14` (dark), radius 12, the same 66 tall |

**Phone:** H2, lede, line; the vote card 270 x 380 with the star column (44 wide) 12 to its right, centred as a pair
(326 wide); 32 gap; the Board at zoom 1 (350 wide). ~1.8 screens.

**Behaviour** (`m-vote`, `m-climb`, `m-track`)

- The queue: kickflip ("something fast", THING), lunch tray ("a place to sit", PLACE), night court ("a small win",
  MOMENT). Each vote raises your voting bonus by a third of 100 (34, 33, 33) on **each** of your entered photos (the
  app: "Up to 100 points on each of your photos today. It grows as you vote"). Your deck scores count on (500 ms), your
  points on the Board count on, and the Board re-sorts.
- Climb: start #8 (1,397). Shoot in `#judge`: #7. Shoot and one vote: #5. Shoot and two or three votes: **#2, on the
  podium**, with the orange ring and your best photo (the dog). Votes without shooting: still #8 (1,597), so the page
  nudges you back up: under "all caught up." a `.btn-quiet` **Shoot your third** scrolls to `#judge` if MOMENT is
  empty.
- The track: tapping 1, 2 or 3 shows that shot's board from the same data (each player's per-shot points; you show
  only where you have a photo in). Overall sums the three.
- Input: pointer hold on the card for 140 ms arms the column (`m-vote`); or click a star; or keys `1`-`5` while the
  card has focus. Touch: the card listens to `touchmove` with `{ passive: false }` and calls `preventDefault()` only
  after the 140 ms hold has armed, so a quick swipe on the card still scrolls the page.
- `aria`: the card is a `<figure>` with `alt` on its photo; the stars are `<button aria-label="okay, 2 of 5 stars">`;
  after a vote a live line: "Sent. You're number 5 overall."

### 4.4 Styles, `#styles` (`.night`)

**Copy**

- H2: **Pick your style<span class=stop>.</span>** (approved slide 3)
- Lede: **Each style has its own words, music and pace. Tap one to hear it.**
- The wheel (names in Nunito 900 lowercase, each ending in a full stop; the selected one's line under it):

| Name | Line (the app's) | Preview |
|---|---|---|
| surprise me. | nothing picked: RUSHES chooses from your day. | a random one of the six |
| nature documentary. | an old british narrator follows your day like it is rare wildlife. | `nature` |
| roast. | a friend roasts your day to its face, with love. | `roast` |
| robot voice. | the flat robot voice reads out the best bits of your day. | `robot` |
| recap. | your day cut to music, with a few small captions. | `recap` |
| storytime. | a friend tells your day out loud, like a story they could not wait to tell. | `story` |
| one line. | one line up top, then your day plays to music. | `oneline` |

- Main button (orange, `data-main`): **Go with Nature documentary** (the name follows the selection, Title Case of
  the first word only, as the app: "Go with Roast", "Go with Robot voice"; for surprise me: **Surprise me**). It
  restarts the preview from 0 **with sound** (the click is the gesture browsers need).
- Over the video: `.glass-btn` sound toggle (`aria-pressed`, label "Sound"), `.glass-btn` pause/play (label "Pause"
  / "Play"; required because the preview loops past 5 s).
- **Default selection: nature documentary.** Not roast: the roast preview's stand-in voice should not be the
  featured one (research-app §8), and nature's music is public domain.

**Desktop:** columns 1-6: H2 (one line at 64), 24, lede, 32, the wheel: a `role="radiogroup"` of seven
`role="radio"` buttons, names in `.display-m` (48/1), 8 gap, unselected cream at .35 (hover .6), selected cream 1 with
an orange full stop; the selected one's line opens under it (`.lede` size, cream .8, max 40ch). One 14 px orange dot,
absolutely placed, rides the selected name 20 px to its left at its x-height middle (the app's bullet; `m-wheel`).
24 under the wheel, the main button. Columns 8-12: the phone, centred, showing the **reel player** (always dark,
`.on-video`): the `<video>` full-bleed, `object-fit: cover`; the status bar in cream; the pause button top-left at
16/62 and the sound button top-right at 16/62; a right rail at x 342, from y 560: heart 28 + count `.caption` cream
("4"; a click or a double-click on the video likes it: heart fills orange with a 1 → 1.25 → 1 pop on
`--spring-object`, count 5), share 28 (Web Share API with `{ title: 'RUSHES', url: 'https://rushes.day' }`, else copy
the URL and show a "link copied." toast); bottom-left at 16 / bottom 40: a 32 face "y", "you" PJS 700 15 cream, the
style tag (orange pill 24 tall, ink PJS 700 13, padding 0 10, the selected style's name) and "tonight" `.caption`
cream .8.

**Phone:** the section is the app's style screen, exactly one screen (`min-height: 100svh`): the same `<video>` fills
the section (`position: absolute; inset: 0; object-fit: cover`) under an ink veil `rgba(20,17,15,.55)`; pause and
sound glass buttons top-right of the section at 12/16 (gap 8); H2 at 34/40 cream; lede; the wheel in `.display-s`
(34/1, 10 gap, seven rows = 304); the selected line (15/20); the main button full width at the bottom (24 from the
section's end). No rail, no tag on phones. (One DOM: at <768 the `.phone` around the player becomes the section's
background layer: `position: absolute; inset: 0; zoom: 1; padding: 0; border-radius: 0; background: none;
box-shadow: none`, rail and tag hidden.)

**Video rules** (research-seo §10.3): one `<video muted playsinline loop preload="none" width="540" height="960">`
whose `src` and `poster` change with the selection; plays when at least half on screen, pauses off screen (IO,
threshold .5); never autoplays under reduced motion or `navigator.connection.saveData` (poster + the play button
instead); a rejected `play()` (Low Power Mode) shows the play state on the pause button. Changing style: set `src`,
`load()`, `play()`; keep the old frame until `playing`, then cross-fade (`m-wheel`). Sound stays as the visitor set it.

**"surprise me."** picks one of the six at random (not the current one) and plays it, and the logo forms: the wink
(cream arc, the logo's proportions) appears 8 px to the right of the bullet dot, and winks (`m-wink`) at 0.6 s, 5.1 s
and 9.6 s, then rests.

### 4.5 Nine, `#nine` (`.night`)

**Copy**

- H2: **Your day, cut into a reel<span class=stop>.</span>** (approved slide 2)
- Label over the digits, `.subhead` cream .8: **Your reel in**
- The digits: live `HH:MM:SS` to the next 9 PM New York time (section 5, `nyCountdown()`).
- Line under, `.lede` cream .8: **Ready at 9 tonight, New York time. About 20 seconds, built around your three.**
- Grey pill: **Skip to 9 PM**
- After it: big **ready.** (`.big`, orange stop), the line becomes **Tonight's reel is ready.**, and the orange
  `data-main` button **Post** appears.
- After Post: the stamp **POSTED** with the dot as its full stop, the line becomes **posted. your friends can see it.**
  and a `.btn-quiet` **Back to now** returns to the live countdown.
- Between 9 PM and midnight New York time the section opens on **ready.** with the line **Tonight's reels are out. A
  new three at midnight.** and the Post button (no Skip).

**Desktop:** everything centred in the `.wrap`. H2 (one line, 64) at the top; then, centred in the remaining height:
label, 8, digits in `.big` (216 px: 6 digits x .6 em + 2 colons x .28 em = 4.16 em = **899 px** wide), 24, line,
32, button. "ready." takes the digits' place (same line box, so nothing jumps). The stamp sits to the right of "ready."
overlapping its last 10%, top-aligned with its x-height: PJS 800 64 caps, tracking .02em, `--orange` words, 3px solid
`--orange` border, radius `--r-stamp`, padding 6 18, `transform: rotate(-8deg)` (the app's stamp angle; the only
rotated thing on the site).

**Phone:** the same, centred, digits at `clamp` minimum 72 (300 px wide); stamp 40 px caps, under "ready." and
overlapping it by 12 px. One screen.

### 4.6 Friends, `#friends`

**Copy**

- H2: **See your friends' days<span class=stop>.</span>** (approved slide 5)
- Lede: **Who got all three today, and who needs a nudge. When a friend posts, their reel plays on your Home.**
- Main button (orange, `data-main`): **Invite friends** (Web Share API: `{ title: 'RUSHES', text: 'Three shots.
  Every day.', url: 'https://rushes.day' }`; without it, copy the URL and show "link copied.").
- The list header: **Today's Three** (`.heading`) and, in `--text-muted` at the same size, **2 of 6 done**.
- Rows (face + ring, name PJS 700 17, sub-line `.subhead` muted, chip):

| Name | Lit parts | Sub-line | Chip |
|---|---|---|---|
| paper.boat | 3 | all three today | none |
| night.owl | 3 | all three today | none |
| blue.kettle | 2 | 2 of 3 today | Nudge |
| tiny.cactus | 2 | 2 of 3 today | Nudge |
| sunny.side | 1 | 1 of 3 today | Nudge |
| marbles | 0 | none yet today | Nudge |

**Desktop:** columns 1-5: H2 (two lines), 24, lede, 40, the button (auto width). Columns 7-12: the list at the app's
sizes in a 390 box at `zoom: 1.15` (449 wide): header row 50, then rows 68 tall with a hairline between: ring 48 (face
40), 12 gap, name over sub-line, chip right. No card behind it (DESIGN rule 6: lists are plain rows).

**Phone:** H2, lede, list (zoom 1, 350 wide), the button full width at the end. ~1.3 screens.

**Behaviour** (`m-buzz`): **Nudge** pressed: that row's ring buzzes, the chip becomes **Nudged** (disabled, `--text-muted`).
For someone on 2 of 3, 1.4 s later their third part lights, the sub-line swaps to **all three today**, and the header
count rolls on by one ("3 of 6 done", then "4 of 6 done"). Others stay nudged. Live line: "Nudged blue.kettle." then
"blue.kettle got all three." (the app's notification words).

### 4.7 Where it's made, `#where`

**Copy**

- H2: **You choose where your reel is made<span class=stop>.</span>**
- Lede: **The photos you enter for the three always go up: they're on the Board, and the AI judge scores them. Your
  reel can be made three ways.**
- Track (same as the Board's): **Our server · Words only · Your phone**
- Panels (title `.title`, then `.body`, then `.subhead` muted):

| Way | Body (matches `docs/legal/privacy.md`) | Muted line | What travels in the drawing |
|---|---|---|---|
| Our server | The photos and videos in your reel go to our server, become your reel there with the help of a few AI services, and are deleted once it's made. | The full look. A few minutes. | "photos and videos" |
| Words only | Your photos and videos stay on your phone. It writes a few words about each one, and only those words go up to write the story. Your phone makes the reel. | A lighter look. About a minute. On iOS 26, recap and roast. | "a few words" |
| Your phone | Your phone makes the whole reel. Only the words your reel says leave it, to be voiced. | The plain look. Half a minute. On iOS 26, recap and roast. | "the words it says" |

- Three facts under it, plain, PJS 800 28/34 each with an orange stop, in a row with 48 gaps (stacked on phones,
  hairline between): **No ads.** **No tracking.** **Never sold.** Then `.btn-quiet` **Read the privacy policy** (`/privacy`).

**Desktop:** columns 1-7: H2 (two lines), 24, lede. 40 gap. Track, 480 wide. 32 gap. Columns 1-5: the panel text;
columns 7-12: the drawing, an inline SVG 520 x 200 in `--text` strokes (2 px): a phone (rounded rect 64 x 120, radius
14) at left, a server (rounded rect 120 x 88, radius 12, three hairlines) at right, a 2 px dashed line between at
mid-height, and a `--fill` pill with the travelling words in `.caption` ink. 48 gap. The three facts and the link.

**Phone:** stacked, the drawing at 100% width (viewBox keeps proportions). ~1.4 screens.

**Behaviour** (`m-where`): changing the way swaps the panel (140 ms) and sends the pill along the line. For "Your
phone" the orange dot hops twice inside the phone first (the reel being made there), then the small pill travels.

### 4.8 Questions, `#faq`

H2: **Questions<span class=stop>.</span>** Desktop: H2 in columns 1-4, `position: sticky; top: 96px`, with a
`.btn-quiet` **More help** (`/support`) under it; the list in columns 6-12. Phone: stacked. Each item a `<details>`:
`<summary>` PJS 700 19/26 (17/24 phone), min-height 64, padding 20 0, plus icon right (rotates 45° to a cross);
hairline between items; answer `.body` in `--text`, padding-bottom 20, max 62ch. The same words go in the `FAQPage`
JSON-LD (research-seo §5).

1. **What is RUSHES?** An iPhone app. Every day everyone gets the same three shots to take: a thing, a place and a
   moment. An AI judge scores each photo and everyone votes on the Board. At 9 PM New York time, RUSHES cuts your
   day's photos and clips into a reel of about 20 seconds, in a style you pick.
2. **When do the three shots change?** At midnight, New York time. You can swap a photo up to three times a day; its
   votes start over. At 9 PM New York time the Board is final.
3. **How is my photo scored?** The AI judge scores it out of 400 and says one line about it. Votes add up to 500, and
   voting fair adds up to 100. Nobody sees whose photo they're voting on.
4. **Who can see my photos?** A photo you enter for the day's three is shown to everyone signed in to RUSHES. Photos
   with faces can't be entered. Your reel is yours until you post it; then your friends can watch it.
5. **Do my photos and videos leave my phone?** The photos you enter always go up. For your reel you choose: our server
   makes it and deletes your photos and videos once it's made; words only sends a few words about each one; your phone
   makes it and sends only the words it says, to be voiced.
6. **What can my reel sound like?** Nature documentary, roast, robot voice, recap, storytime or one line, or let RUSHES
   pick. Each style has its own words, music and pace.
7. **Who are the house players?** House players enter every day, so the board is never empty. Their photos are made
   by AI, and they're marked on the Board.
8. **Is there a prize?** No. Points are just for fun and have no money value. Apple is not a sponsor.
9. **Is RUSHES free?** Yes. No ads and no tracking.
10. **Is there an Android version?** Not yet. RUSHES is for iPhone, on iOS 16.4 or later.
11. **How do I get it?** Join the beta on TestFlight: open rushes.day/get on your iPhone. It installs Apple's
    TestFlight app first, then RUSHES.
12. **How do I delete my account?** In the app, go to Profile, then Delete account. It asks twice, then removes
    everything. You can also email konrad@konradfischer.com.
13. *(Konrad's call, research-seo §15.2)* **Is it like BeReal or 1 Second Everyday?** A bit of both. Like BeReal,
    your friends post on the same day. Like 1 Second Everyday, your days add up. In RUSHES everyone gets the same
    three shots, photos go up against each other on a board, and every night you get your day back as a reel.

### 4.9 Close, `#close` (`.night`) and the footer

**Copy**

- Big words: **see you at 9<span class=stop>.</span>** (`.big` at `clamp(72px, 12vw, 176px)`, lowercase, cream). It
  is an `h2`.
- Line, `.lede` cream .8: **Three shots today. A reel tonight.**
- `.btn-main` **Join the beta** (`data-main`, `data-cta`), and on desktop the QR tile (96 x 96) 24 to its right with
  **Scan with your iPhone** `.caption` under it.
- Microcopy under the button: **Free. iPhone only. Opens Apple's TestFlight first.**

**Desktop:** centred; big words, 24, line, 40, the button + QR row. 96 below it, the footer (3.9) in the same band.
**Phone:** the same, button full width, no QR.

---

## 5. State and data (`site/day.mjs`, imported by `site/site.js`)

`site.js` loads as `<script type="module" src="/site.js">` (modules defer on their own; CSP `'self'` covers it) and
imports `day.mjs`, which holds the data and the pure math below and never touches `document`, so `day.test.mjs` can
import it under `node --test`. Add `*.test.mjs` to `site/.vercelignore`. One small state object; every toy reads it and
calls `render()` for its part. Nothing is stored between visits.

```js
// Launch flip: true on App Store release day (also change /get in vercel.json; section 10).
const LIVE = false;

const me = { shot: [655, 742, null], bonus: 0, votes: 0 }; // per shot; null = not entered
// Per-shot points (1 = something fast, 2 = a place to sit, 3 = a small win). Overall = the sum.
const PLAYERS = [
  { id: 'night-owl',     name: 'night.owl',     pts: [781, 760, 685], photo: 'shot-kickflip', line: 'both feet off the ground. counts.' },
  { id: 'paper-boat',    name: 'paper.boat',    pts: [690, 655, 586], photo: 'shot-court',    line: 'four lights, one ball, all heart.' },
  { id: 'okra',          name: 'okra',          pts: [668, 650, 580], photo: 'shot-tray',     line: 'a square slice, a square tray.' },
  { id: 'moss-goblin',   name: 'moss.goblin',   pts: [661, 640, 557], photo: 'thumb-grape',   line: 'a grape in hiding.',              house: true },
  { id: 'tidy-robot',    name: 'tidy.robot',    pts: [600, 605, 610], photo: 'thumb-cookies', line: 'one cookie left.',                house: true },
  { id: 'pickle-wizard', name: 'pickle.wizard', pts: [588, 560, 595], photo: 'thumb-sled',    line: 'the sled is drying.',             house: true },
  { id: 'sir-pigeon',    name: 'sir.pigeon',    pts: [570, 549, 585], photo: 'thumb-house',   line: 'every window, a different size.', house: true },
];
// You: photo 'shot-dog', line 'a dog, a sofa, no plans.'; your points per shot = me.shot[i] + me.bonus (when entered).
const QUEUE = [ // the vote stack
  { photo: 'shot-kickflip', kind: 'THING',  words: 'something fast' },
  { photo: 'shot-tray',     kind: 'PLACE',  words: 'a place to sit' },
  { photo: 'shot-court',    kind: 'MOMENT', words: 'a small win' },
];
const BONUS = [34, 67, 100]; // after 1, 2, 3 votes
```

- Ranks: sort by points, highest first; you win ties. Rank pill text by the app's `placeOf`: `#N` for 1-9, else
  `TOP N%` (never shown with this data, kept for truth).
- `day.mjs` exports `standings(me, tab)`, `placeOf(rank)`, `nyCountdown(now)` and the data. Checks that must hold
  (a 10-line `day.test.mjs` asserts them):
  start Overall #8 (1,397); shot only #7 (1,739); shot + 1 vote #5 (1,841); shot + 2 votes #2 (1,940); shot + 3 votes
  #2 (2,039); 3 votes, no shot #8 (1,597). Deck ranks at start: THING #5, PLACE #2.
- `nyCountdown(now)`: read New York's wall clock with
  `new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute:
  '2-digit', second: '2-digit' })`, `s = h*3600 + m*60 + sec`; before 21:00 return `75600 - s` seconds; from 21:00 to
  midnight return `null` (the "ready." state). `// ponytail: wrong by an hour on the two DST-change days; use
  Temporal when Safari ships it.` One `setTimeout` aimed at the next whole second drives every clock on the page;
  paused while `document.hidden`.
- The Board's "6h left": `Math.ceil(remaining / 3600)` + "h", under one hour `Math.ceil(remaining / 60)` + "m";
  "Final" when `null`.

---

## 6. Motion plan

All transforms and opacity only. Durations are the app's. Under `prefers-reduced-motion: reduce`: no movement at all
(the global reset in research-seo §11.2), presses dim to opacity .6 instead of scaling, swaps are 140 ms opacity
cross-fades, videos do not autoplay, loops do not run; nothing stays hidden.

| Name | What moves | Trigger | Duration, easing | Reduced motion |
|---|---|---|---|---|
| `m-press` | any button, chip, tappable card: `scale(.96)` | `:active` / pointerdown | in 80 ms `--ease`; out 380 ms `--spring-snap` | opacity .6, no scale |
| `m-enter` | H1 and lede `translateY(16px)→0`; QR card `translateY(12px)→0`; phone `translateY(24px) scale(.98)→none` | page load, once (`html.js` adds `.entered` on `DOMContentLoaded`) | H1 240 ms `--ease`; lede +40 ms; QR +120 ms; phone 380 ms `--spring-snap` +80 ms. No opacity on the H1 (LCP) | none, all in place |
| `m-deal` | deck cards from `translateX(48px) scale(.9)`, opacity 0→1 (opacity on its own 200 ms `--ease`) to their slots | after `m-enter`, +200 ms | 590 ms `--spring-object` each, stagger 70 ms, order THING, MOMENT, PLACE (front lands last) | in place |
| `m-count` | a score's digits | a scored card first in front and on screen; a score that moves | 0→score 900 ms; from→to 500 ms; `1-(1-k)^3`, rAF; then the rank pill `scale(.6)→1` 590 ms `--spring-object` | final number at once |
| `m-deck` | cards' x and scale, continuous with the finger | drag, tap a side card, ←/→ | settle 380 ms `--spring-snap`; pips swap 140 ms `--ease` | positions change instantly |
| `m-shoot` | shutter flash (cream layer opacity 0→.85 in 60 ms, →0 in 160 ms `--ease`); photo `scale(.86)→1`; empty-state words out 140 ms | Shoot | flash at +80 ms; photo lands at +80 ms on 590 ms `--spring-object` (reads landed by ~250 ms); then "judging" + `m-hop` for one cycle (1.5 s, the app's wait); swap out 140 ms; `m-count` to 342 "OF 400"; judge's line `translateY(8px)→0` on `--spring-object` + opacity 200 ms, 700 ms after the count | photo shown, "judging" still for 600 ms, then score and line at once |
| `m-hop` | the full stop of "judging" | while judging | 1.5 s loop, keyframes `dot-hop` (research-app §3.4), lift .62 em | a still dot |
| `m-vote` | star column: lit star fills orange `scale(.8)→1`; card leaves `translateY(-48px)`, opacity 0; next card `scale(.94) translateY(12px)→none` | hold 140 ms then move; each 40 px up lights the next star; release sends; 40 px below the hold point cancels; click a star; keys 1-5 | star 140 ms `--spring-object`; leave 280 ms `--ease`; next 590 ms `--spring-object` | 140 ms cross-fade between cards |
| `m-climb` | Board rows and podium re-order; your row can become a podium card | your points change | count 500 ms, then `document.startViewTransition(render)`; `::view-transition-group(*) { animation-duration: 240ms; animation-timing-function: var(--ease) }`; every player's row and card share `view-transition-name: p-<id>` (only one of the two exists at a time) | no transition (skip `startViewTransition`) |
| `m-track` | the orange segment slides | tap a segment | 380 ms `--spring-snap`; content via `m-climb` | instant |
| `m-wheel` | the bullet dot hops to the new name (keyframes: rise to .52 em above the higher of the two names at 45%, land squashed `scale(1.25,.7)` at 80%, round at 100%); old name opacity →.35, new →1; the line opens (`grid-template-rows: 0fr→1fr`); new video cross-fades in once `playing` | select a style | hop 280 ms `--ease`; names 140 ms; line 240 ms `--ease`; video 240 ms | dot moves without hop; line and video swap at once |
| `m-wink` | the wink arc `scaleY(1→.15→1)` (`transform-box: fill-box; transform-origin: center`) | hover or focus a logo; footer mark first in view; surprise me. (three times, 4.5 s apart) | 180 ms `--ease` | none |
| `m-roll` | a changed digit: new from `translateY(-45%)`, opacity 0→1; old to `translateY(45%)`, 1→0 (each digit its own 0.62 em box, overflow clip with 0.2 em padding so Nunito tops are not cut) | every second; Skip to 9 PM (every digit rolls to 0, right to left, 20 ms apart, done by 280 ms); "2 of 6" → "3 of 6" | 120 ms `--ease` | text swaps |
| `m-ready` | digits block `translateY(-12px)`, opacity →0; "ready." `translateY(30%) scale(.4)→none` | after Skip (or on load after 9 PM, when the section is half in view) | out 240 ms `--ease`; in starts +260 ms: transform 800 ms `--spring-ready`, opacity 200 ms `--ease` | swap at once |
| `m-ring` | one ring from the Post button: `scaleX 1→1.06, scaleY 1→1.45`, opacity .75→0 (a `::after` with 2 px `--orange` border) | "ready." landed | 2.2 s ease-out, **3 times**, then stops (no pause control needed); paused off screen | none |
| `m-post` | Post squeezes `scaleX(.25)`, label out in the first 20%; becomes a 56 orange dot; flies along an arc bowing 60 px up to the stamp's full stop, shrinking to .22; the stamp lands `scale(1.35)→1 rotate(-8deg)`; 8 sparks (10 / 7 px alternating) burst on an ellipse .7 as tall as wide to 104 / 88 px, opacity `1-b²`, shrink to .4 | Post | squeeze 120 ms `--ease`; flight 460 ms `--ease-fly` (WAAPI keyframes with an offset point for the arc); stamp 590 ms `--spring-object`; sparks 520 ms `--ease`; line swap 140 ms | stamp fades in 140 ms; no flight, no sparks |
| `m-buzz` | the friend's ring shakes ±3 px every 60 ms nine times; two 2 px orange rings grow from the face to 4.2x, opacity .9→0, second 180 ms later; later the third ring part draws in (`stroke-dashoffset`) | Nudge; the 1.4 s "they did it" | shake 540 ms linear steps; rings 675 ms `--ease`; draw 240 ms `--ease` | label swaps only |
| `m-where` | the words pill along the dashed line; for Your phone, the dot hops twice in the phone first | choose a way; section first half in view | 1.6 s `--ease` per trip, three trips, then it rests at the server end; hop 2 x 1.5 s keyframes | still drawing, pill at mid-line |
| `m-pill` | the glass pill `translateY(-120px)→0` | conditions in 3.8 | in 380 ms `--spring-snap`; out 140 ms `--ease`. Never faded (glass) | shown and hidden at once |
| `m-details` | the plus `rotate(45deg)`; the answer's height | open / close a question | 240 ms `--ease`; height through `interpolate-size: allow-keywords` and `::details-content` where supported, instant elsewhere | instant |
| hover layer | buttons lift 1 px; links' underline draws (`background-size 0→100%`); side deck cards, podium cards and the vote card lift 2 px; podium photos `scale(1.03)` inside their frame; wheel names .35→.6 | `@media (hover: hover)` | 140-240 ms `--ease` | colour only |

No other motion. Nothing moves because the page scrolled; the only things that start on being seen are counts and
loops inside their own section (`m-count`, `m-ready` after 9 PM, `m-where`, video play).

---

## 7. Light and dark

- The page follows the system (`prefers-color-scheme`), no toggle. Every colour is a token from section 2.
- **Light:** cream page, white cards with the one shadow, warm `--band` sections (Board, Where), ink band for Styles,
  Nine and Close. The hero phone shows Home in light, like `screens/home.png`.
- **Dark:** ink page, `--surface` cards with no shadow, bands as `--surface`; the ink band is the same ink. The hero
  phone shows Home in dark. Phone frames lose their drop shadow and keep the 3 px ring `#3A332E`.
- **Always dark:** `.night` sections, the reel player, every card with a photo (`--on-photo-line`, cream type), the
  floating pill, the glass buttons.
- The wink is `--text` (ink by day, cream by night and in `.night`). The dot and the wordmark are always orange.
- The QR tile is always cream with ink modules (cameras need dark on light).
- `theme-color` metas per research-seo §4.
- Check every section in both schemes at 1440 and 390 before calling it done.

---

## 8. The other pages

All share: the nav (3.7, no hero), the footer band (3.9), `style.css`, `site.js` (it only wires the wink and the
footer on these pages), one `h1`, `main id="main"`.

- **Reading column:** `max-width: 680px`, centred, padding-top 48 (phone) / 96 (desktop).
- **H1:** the source's own words in `.display-m` (48) desktop / `.display-s` (34) phone, lowercase, orange stop:
  **privacy policy.** / **terms of use.** / **support.** / **credits.** Under it, `.subhead` muted: "Last updated 10
  December 2026." (terms: its own date).
- **On this page:** a wrapping row of `.chip` links to each `h2` (`#the-short-version` …), gap 8, margin 24 0 48.
- **h2:** PJS 800 24/30, lowercase as in the source, margin 48 0 12, `scroll-margin-top: 24px`. h3 PJS 700 19/26.
- **Text:** `.body` 17/26 `--text`; paragraphs 16 apart; lists with 8 between items, no bullets drawn as dots
  (plain `list-style: disc` in `--text-muted`, the browser's own, not the brand dot); links `--accent-text`,
  underlined, `text-underline-offset: 3px`.
- **/privacy and /terms:** the words of `docs/legal/privacy.md` and `terms.md` at their committed state, unchanged
  (the app shows the same text; `lib/legal.test.ts`). Privacy needs one more section, "this website", in
  `docs/legal/privacy.md` itself first (Konrad's words; draft): "rushes.day is a static website hosted by Vercel. It
  sets no cookies and runs no analytics or tracking. Vercel keeps short technical logs, such as IP addresses, to run
  the service."
- **/support:** H1 **support.**, lede **Write to konrad@konradfischer.com. You'll hear back within a few days.** (Konrad
  to confirm the promise), then `<details>` rows in the FAQ style: **Delete your account** (Profile, then Delete
  account; asks twice; can't be undone; or email), **Report or block someone** (every reel, comment and profile has
  Report and Block, and every photo in the daily three has Report; reports are looked at within 24 hours), **Signing
  in** (Sign in with Apple or Google, then a username), **The daily three** (FAQ 2-3), **Your reel** (FAQ 5-6),
  **Notifications** ("A nudge at 9 AM with today's three, and one at 9 PM when the results are in."), **Join the
  beta** (FAQ 11). Last, a `.btn-grey` **Email us** (mailto).
- **/credits:** groups with `h2`: **music** (the four Kevin MacLeod lines from `mobile/assets/previews/CREDITS.md`
  word for word in a `<pre>`-free block, one paragraph each, plus "Shortened and faded for the previews."; Grieg,
  Morning Mood, Musopen Symphony, public domain), **voices** (synthetic, Kokoro-82M by hexgrad, Apache 2.0), **fonts**
  (Nunito and Plus Jakarta Sans, SIL Open Font License 1.1, links to `/fonts/Nunito-OFL.txt` and
  `/fonts/PlusJakartaSans-OFL.txt`), **pictures** ("The photos on rushes.day and in the style previews were made by
  AI. No real people, places or brands."), **icons** ("Drawn for RUSHES.").
- **404:** nav, then centred **nothing here.** in `.big` with the orange stop hopping (`m-hop`, 3 loops then rest),
  a `.btn-grey` **Back to rushes.day**, `noindex`.
- **Cross-page:** `@view-transition { navigation: auto; }` so the nav and footer hold still between pages where the
  browser supports it (no fallback needed).

---

## 9. Assets: what goes where, and how to make it

Only the approved sources: the six previews and posters, two raw screens, the fonts, the brand SVGs.

| File on the site | From | Where it shows | Alt |
|---|---|---|---|
| `/video/{nature,roast,robot,recap,story,oneline}.mp4` | `mobile/assets/previews/*.mp4` as they are (`tiktokvoice.mp4` → `robot.mp4`) | `#styles` player | (video) `aria-label="Nature documentary style, 8-second preview"` |
| `/video/{id}.webp` | the posters, `cwebp -q 75` | `poster` of the player | |
| `/img/shot-train-{270,540}.{avif,webp}` | `story.jpg` | deck THING | "A train blurring past a platform at night." |
| `/img/shot-dog-…` | `nature.jpg` | deck PLACE; your podium card; your row thumb | "A golden dog asleep upside down on a sofa." |
| `/img/shot-icecream-…` | `oneline.jpg` | deck MOMENT and `#judge` (`object-position: 50% 62%`) | "A pink ice cream cone held up over the sea." |
| `/img/shot-kickflip-…` | `recap.jpg` | vote 1; night.owl's podium card | "A skateboarder in the air over a ramp." |
| `/img/shot-tray-…` | `tiktokvoice.jpg` | vote 2; okra's podium card | "A lunch tray with a square slice of pizza and a juice box." |
| `/img/shot-court-…` | `roast.jpg` | vote 3; paper.boat's podium card | "A basketball game under floodlights at night." |
| `/img/thumb-{grape,cookies,sled,house}.{avif,webp}` | crops of `docs/app-store/screenshots/screens/board.png` (below) | Board rows 4-8 | `alt=""` (the row says the line) |
| `/img/get-qr.svg` | `qrencode` (below) | hero QR card, close | "QR code that opens rushes.day/get" |
| `/fonts/*.woff2` + OFL texts | research-seo §10.4 | everywhere | |
| `/og.png`, icons, manifest | research-seo §6, §8 | head | |

The composed App Store slides (`1-…6-….png`) are **not** used on the page: their headlines are baked in, and the
`style.png` screen shows the word this site must not print and a tester-only switch.

```sh
cd ~/Desktop/RUSHES && mkdir -p site/img site/video
P=mobile/assets/previews; T=/private/tmp/rushes-site; mkdir -p $T
for id in nature roast recap story oneline; do cp $P/$id.mp4 site/video/$id.mp4; cwebp -q 75 $P/$id.jpg -o site/video/$id.webp; done
cp $P/tiktokvoice.mp4 site/video/robot.mp4; cwebp -q 75 $P/tiktokvoice.jpg -o site/video/robot.webp
# photos: name map poster -> photo
for pair in story:train nature:dog oneline:icecream recap:kickflip tiktokvoice:tray roast:court; do
  src=${pair%%:*}; name=${pair##*:}
  for w in 270 540; do
    sips --resampleWidth $w $P/$src.jpg --out $T/$name-$w.png >/dev/null
    avifenc -q 60 -s 6 $T/$name-$w.png site/img/shot-$name-$w.avif
    cwebp -q 78 $T/$name-$w.png -o site/img/shot-$name-$w.webp
  done
done
# Board row thumbs: exact boxes in screens/board.png (1170 x 2532), 121 x 150 each, checked 2026-12-10
B=docs/app-store/screenshots/screens/board.png
for pair in 1149:grape 1348:cookies 1547:sled 1746:house; do
  y=${pair%%:*}; name=${pair##*:}
  ffmpeg -loglevel error -y -i $B -vf "crop=121:150:989:$y" $T/$name.png
  avifenc -q 60 $T/$name.png site/img/thumb-$name.avif; cwebp -q 80 $T/$name.png -o site/img/thumb-$name.webp
done
# QR (needs: brew install qrencode). High error correction so the orange dot in the middle doesn't break it.
qrencode -t SVG -l H -m 1 -o site/img/get-qr.svg https://rushes.day/get
```

Every `<img>` has `width`/`height`; deck images in the hero are `loading="eager"`, the front one `fetchpriority="high"`;
everything else `loading="lazy" decoding="async"`. `sizes`: deck `(max-width: 767px) 52vw, 242px`; `#judge`
`(max-width: 767px) 290px, 363px`; vote `(max-width: 767px) 270px, 300px`.

---

## 10. Search, head, launch flip

- Head, JSON-LD, robots, sitemap, `vercel.json`, CSP: research-seo §4, §5, §9, §12 as written, with these changes:
  `featureList` style item reads "Reel styles: nature documentary, roast, robot voice, recap, storytime, one line";
  the `FAQPage` questions are section 4.8's, same words; `screenshot` uses `og.png` only (no raw screens are
  published as files in this concept); the script tag is `<script type="module" src="/site.js"></script>` instead of
  the deferred classic script.
- Title: `RUSHES: Daily photo challenge. Your day, cut into a reel.` Description as research-seo §3.
- One `h1` (hero). `h2`s in order: "An AI judge scores every shot." "Vote on today's photos." "Pick your style." "Your
  day, cut into a reel." "See your friends' days." "You choose where your reel is made." "Questions." "see you at 9."
  The keywords land in the lede ("daily photo challenge", "you and your friends"), the H2s ("vote on today's photos",
  "your day, cut into a reel") and the FAQ.
- Everything the toys say is in the HTML (scored states hidden with `hidden`, not built by JS), so crawlers and no-JS
  visitors read the whole page; with no JS the deck shows three cards side by side, the wheel lists all seven lines,
  the player shows the nature poster with native `controls`, and the Board shows its starting state.
- **Launch flip:** (1) `vercel.json` `/get` → the App Store campaign link; (2) `site.js` `LIVE = true`: every
  `[data-cta]` becomes Apple's unmodified "Download on the App Store" badge (min 40 px tall, from Apple's marketing
  page, one `<img>` in `/img/`), the microcopy lines become "Free on the App Store. iPhone only.", the QR captions
  become "Scan to get RUSHES"; (3) the rest of research-seo §7's list (smart banner meta, JSON-LD `downloadUrl`,
  FAQ 11's words).

---

## 11. Build order and what to cut if time runs short

1. Must: tokens, nav, footer, hero with the deck (drag, pips, counts), `#styles` wheel + player, `#board` vote + climb
   (without View Transitions it still re-sorts), FAQ, legal pages, the pill.
2. Should: `#judge` shoot, `#nine` countdown + ready + Post, `#friends` nudge, `#where` drawing.
3. Could: the View Transitions morph from row to podium, surprise me.'s logo and winks, `m-where`'s hops, the
   cross-page view transition.

Budget: `site.js` <= 14 KB gzipped (research-seo asks 10; this concept needs about 4 KB more for the toys; say so if it
grows past 14). First screen <= 170 KB on a phone (fonts 24, CSS/JS ~30, three deck photos at 270w AVIF ~60, HTML
~20). Lighthouse mobile Performance >= 95, CLS 0.

---

## 12. What makes it fun

- **You play it before you install it.** Six real toys, each one the app's own control: swipe, Shoot, the hold-and-
  slide stars, the style wheel, Skip to 9 PM and Post, Nudge.
- **The page keeps score.** Shoot your third and your Board row jumps; vote and you climb to the podium with the
  orange ring; your deck cards count on. Nobody tells you this; you notice it.
- **Real sound.** The style previews are the real thing, with their real voices and music, a tap away.
- **It's on the clock.** The countdown is the real time to 9 PM New York, and the Board says "6h left". After 9 the
  page says the reels are out.
- **Small brand jokes that come from the app:** "judging." hops; the Post button turns into the dot and becomes the
  stamp's full stop; surprise me. assembles the logo and winks; the footer wordmark winks once; nudged friends finish.
- **On a phone it is the app.** The first screen looks like Home because it is Home, at the app's own sizes.

---

## 13. Risks

1. **Pictures not cleared.** `docs/licensing/assets.md` rates the App Store screenshots "unknown until Konrad looks";
   the four Board thumbs come from `board.png`. The six posters are AI stills already shipped in the app. If Konrad
   says no to the screenshot crops, the four house rows go photo-less (the app's rows still read with name, line and
   points). The footer line says the photos and names are samples; still get his yes.
2. **Preview audio nobody has listened to** (`CREDITS.md`). Sound only on a tap, but this page invites the tap more
   than the others. Konrad listens to all six before launch. The roast and robot voices are stand-ins; the copy never
   says "the voice you get".
3. **More JavaScript than the other concepts** (~14 KB gz) and more to test: touch drag vs page scroll on the deck,
   the hold gesture on the vote card in iOS Safari, Low Power Mode blocking video, View Transitions in Firefox. The
   cut list in section 11 keeps the page whole if the "should" and "could" tiers slip.
4. **Two orange things on one desktop hero screen** is avoided only because the hero's orange button lives inside the
   phone and the left column carries the QR card. A reviewer may want an orange button in the text column too; doing
   that breaks the app's one-orange rule.
5. **Fake numbers read as real.** Scores, ranks and names are UI samples; the risk is a visitor thinking night.owl is
   a real user. Mitigated by the footer line, the HOUSE labels and FAQ 7; never add a count of players.
6. **Time-zone edge cases.** The countdown is New York time; two DST days a year it is off by an hour (marked in code).
7. **The board is accurate to the rules but simplified:** the voting bonus ignores fairness and the per-shot boards
   reuse each player's best photo. Fine for a toy; FAQ 3 states the real rule.
8. **"best bits"** stays in the robot voice line because it is the app's own sentence; if Konrad wants no superlative
   anywhere, change the app's line and the site's together.
9. **Phone first screen is tight** (~750 px). On short phones (SE) the main button may sit just below the fold; the
   `max-height: 760px` card size covers iPhone 13-17 with Safari's bar.

---

## 14. Konrad's calls

1. Yes or no to the four Board thumbs cut from the App Store screenshot.
2. Listen to the six previews (sound) before launch.
3. FAQ 13 (BeReal / 1 Second Everyday): keep or cut.
4. The "this website" paragraph for the privacy policy, and the support reply promise ("within a few days").
5. "Questions" in the nav and as the FAQ title, or "FAQ".
