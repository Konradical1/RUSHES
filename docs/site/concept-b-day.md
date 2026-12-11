# rushes.day, concept B: the page is a day

Written 2026-12-10. One of three competing concepts. Built on `research-niche.md`, `research-inspiration.md`,
`research-seo.md`, `research-app.md` and `mobile/DESIGN.md` (which wins any argument). Static HTML/CSS/vanilla JS in
`site/`, no framework, no build step, Vercel with `cleanUrls`.

## 1. The idea in one line

You scroll through one day in RUSHES: the 9 AM nudge, three shots landing one by one, the Board filling with votes,
then at 9 PM the page turns from cream to ink and the reel you just watched being made plays, with the same three
photos inside it.

The trick that makes it true and not a mood piece: the day's three photos are stills from the recap preview
(`mobile/assets/previews/recap.mp4`). So the slushie you see scored at 12:31 PM, the feet on the board at 3 PM and
the two boards against the fence at 6:42 PM all come back at 9:04 PM inside the reel, captioned "lunch", "started at
3" and "nobody landed it". The page's payoff is the product's payoff.

---

## 2. The day at a glance

One phone stays on screen (desktop) and changes as the day moves. Each row is one step of scroll.

| # | id | Time label | Heading (h2) | Phone shows | Ground |
|---|---|---|---|---|---|
| 0 | `hero` | none (h1) | Three shots. Every day. | lock screen, 8:59 rolls to 9:00, "today's three." lands | day |
| 1 | `three` | 9:01 AM | The same three shots for everyone. | Home, three empty cards | day |
| 2 | `judge` | 12:31 PM | An AI judge scores every photo. | the THING card fills, "judging.", 342 counts up | day |
| 3 | `allthree` | 6:42 PM | Shoot all three before 9. | MOMENT and PLACE fill, your ring closes | day |
| 4 | `board` | 7:00 PM | Vote on today's photos. | the Board; you vote, you climb from 5th to 4th | day |
| 5 | `nine` | 9:00 PM | At 9, pick a style. | **page turns to ink**; "ready." lands, the wheel hops to recap | night |
| 6 | `reel` | 9:04 PM | Your day, cut into a reel. | "putting it together.", then the reel plays | night |
| 7 | `friends` | 9:20 PM | See your friends' days. | flick to a friend's reel, a double-tap heart | night |

Then, still night: **Your reels** (six reels to hear), **Where it's made** (privacy in plain words), **Questions**.
Then the ground turns back to cream for the close, **your turn.** (a real countdown to tonight's 9 PM, New York), and
the footer with the huge wordmark.

Why this order: it is the app's real day. 9 AM nudge (`lib/notify.ts`), Home's "Film {words}" button until all three
are in, "Make it early" after, the Board with "2h left", the turn to 9 (`home/DayPage.tsx`: the countdown lifts away,
"ready." lands, Make my reel pulses), Pick a Style ("Go with Recap"), the making screen, the reel, friends' reels
under yours. Nothing on the page happens in an order the app doesn't follow.

---

## 3. Tokens

Everything comes from `mobile/src/theme.ts`. The site adds only section rhythm (48 / 64 / 96 / 128), a lede size, the
web display sizes, and the day/night switch. One `style.css`, one `site.js`, no inline styles (CSP).

### 3.1 Colour, with the sky

Every token is a registered custom property so the turn to night can transition:

```css
@property --bg        { syntax: '<color>'; inherits: true; initial-value: #FAF8F5; }
@property --surface   { syntax: '<color>'; inherits: true; initial-value: #FFFFFF; }
@property --fill      { syntax: '<color>'; inherits: true; initial-value: #EFECE7; }
@property --text      { syntax: '<color>'; inherits: true; initial-value: #14110F; }
@property --muted     { syntax: '<color>'; inherits: true; initial-value: #6B635A; }
@property --line      { syntax: '<color>'; inherits: true; initial-value: rgba(20,17,15,.10); }
@property --accent-text { syntax: '<color>'; inherits: true; initial-value: #B8430A; }

:root {
  --accent: #FF6A13; --on-accent: #14110F;          /* fills only: button, selected chip, the dot */
  --ink: #14110F; --cream: #F6EFE4;
  --wash: rgba(255,106,19,.10);                     /* your row on the Board, as in the app */
  --shadow: 0 8px 32px rgba(20,17,15,.08);          /* the one shadow; 32 reads like iOS's 24 (research-app 2.3) */
  --focus: #B8430A;
}

/* The two skies. [data-sky] sits on <html> (ambient: nav, the day track) and on each fixed section. */
[data-sky="day"]   { --bg:#FAF8F5; --surface:#FFFFFF; --fill:#EFECE7; --text:#14110F; --muted:#6B635A;
                     --line:rgba(20,17,15,.10); --accent-text:#B8430A; --focus:#B8430A; }
[data-sky="night"] { --bg:#14110F; --surface:#211C19; --fill:#2C2622; --text:#F6EFE4; --muted:#A69E94;
                     --line:rgba(246,239,228,.14); --accent-text:#FF6A13; --focus:#FF6A13; --shadow:none; }

@media (prefers-color-scheme: dark) {
  /* Dark-mode visitors: day is the dark surface, night drops to ink. The turn is quieter, by design (section 10). */
  [data-sky="day"] { --bg:#211C19; --surface:#2C2622; --fill:#2C2622; --text:#F6EFE4; --muted:#A69E94;
                     --line:rgba(246,239,228,.14); --accent-text:#FF6A13; --focus:#FF6A13; --shadow:none; }
}

html { background: var(--bg); color: var(--text);
  transition: --bg 700ms var(--ease), --surface 700ms var(--ease), --fill 700ms var(--ease),
              --text 700ms var(--ease), --muted 700ms var(--ease), --line 700ms var(--ease),
              --accent-text 700ms var(--ease); }
```

Rules carried from the app: orange words on a light ground use `--accent-text` (#B8430A, 5.15:1), never #FF6A13
(2.71:1). Button labels are ink on orange, never white. `#C62828`/`#FF3B30` red is not used anywhere on the site.

### 3.2 Type

Fonts self-hosted as Latin-subset woff2 exactly as `research-seo.md` 10.4 (with the size-matched fallbacks). Preload
`nunito-black.woff2` and `jakarta-800.woff2`.

| Token | Face | Desktop (1440) | Phone (390) | Used for |
|---|---|---|---|---|
| `h1` | Plus Jakarta Sans 800 | `clamp(48px, 6vw, 88px)` / 1.04, -0.035em, `text-wrap: balance` | 48 / 50 | hero only |
| `h2` | PJS 800 | `clamp(34px, 3.6vw, 52px)` / 1.08, -0.03em | 34 / 40 | step and section titles |
| `display` | Nunito Black 900, lowercase | `clamp(56px, 13vw, 184px)` / 0.98, -0.0156em | 56 | "your turn." |
| `display-s` | Nunito Black | 34 / 1, -0.0156em | 34 | countdown digits |
| `display-m` | Nunito Black | `clamp(40px, 5vw, 72px)` / 0.98 | 40 | legal page titles |
| `lede` | system 400 | 20 / 28 | 17 / 24 | hero lede, step bodies |
| `body` | system 400 | 17 / 26 | 17 / 26 | FAQ answers, legal text |
| `title` | PJS 700 | 22 / 28, -0.3px | 20 / 26 | FAQ questions, row names, tile names |
| `button` | PJS 700 | 17 / 22 | 17 / 22 | every button |
| `label` | PJS 600 | 13 / 18, +1px, CAPS | same | time labels, THING / PLACE / MOMENT |
| `subhead` | system 400 | 15 / 20 | same | nav links, row lines |
| `caption` | system 400 | 13 / 18 | same | microcopy, footer small print |

`font-variant-numeric: tabular-nums` on every number. Nunito digits sit in fixed boxes 0.62em wide (colon 0.28em) so
nothing shuffles (`ui.tsx` Countdown).

Every h2 ends in the orange full stop: `<span class="stop" aria-hidden="true">.</span>` coloured `--accent`
(the dot from the logo, as on the App Store slides). The heading's own text has no period; screen readers skip the
stop.

### 3.3 Space, shape, controls

```css
:root {
  --s-xs:4px; --s-s:8px; --s-m:12px; --s-l:16px; --s-xl:24px; --s-xxl:32px;   /* the app's */
  --s-3:48px; --s-4:64px; --s-5:96px; --s-6:128px;                            /* site rhythm */
  --side: 20px;                     /* <640 */
  --r-tile:12px; --r-card:24px; --r-pill:999px;
  --h-main:56px; --h-pill:48px; --h-chip:36px; --hit:44px;
  --nav-h: 72px;                    /* 56px under 640 */
  --wrap: 1200px;
}
.wrap { max-width: var(--wrap); margin-inline: auto; padding-inline: var(--side); }
@media (min-width: 640px)  { :root { --side: 32px; } }
@media (min-width: 1264px) { :root { --side: 0px; } }   /* 1440: 120px margins each side */
```

Grid: 12 columns, gap 24 (16 under 640). At 1440 a column is 78px.
Section padding: 128 top and bottom at ≥1024, 96 at 640–1023, 64 under 640. "The space round a group is bigger than
the space inside it": inside a section nothing is further apart than 48.

Buttons: `.btn-main` orange pill 56 tall, padding 0 24, ink label. `.btn-grey` `--fill` pill 48 tall. `.btn-quiet`
`--accent-text` words, 44 tall, padding 0 12, underline draws in on hover. One orange button per screen: the nav's
orange "Join the beta" is hidden whenever the hero's or the close's button is on screen.
Chips: 36 tall, padding 0 16, `--fill` with `--text` words; selected: `--accent` with ink words. Each chip has 4px
transparent margin top and bottom so its hit area is 44.

### 3.4 Motion tokens

```css
:root {
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --press: 80ms; --swap: 140ms; --screen: 240ms;
  --spring-snap: linear(0, 0.048, 0.155, 0.278, 0.414, 0.54, 0.651, 0.739, 0.815, 0.874, 0.918, 0.949, 0.972, 0.988,
    0.998, 1.004, 1.007, 1.008, 1.008, 1.008, 1.007, 1.005, 1.004, 1.003, 1);        /* 380ms */
  --spring-object: linear(0, 0.071, 0.225, 0.419, 0.603, 0.769, 0.895, 0.987, 1.043, 1.073, 1.082, 1.077, 1.064,
    1.049, 1.034, 1.02, 1.009, 1.002, 0.997, 0.994, 0.993, 0.994, 0.995, 0.996, 1);  /* 590ms */
  --spring-ready: linear(0, 0.123, 0.405, 0.71, 0.973, 1.139, 1.212, 1.209, 1.161, 1.095, 1.03, 0.984, 0.959, 0.952,
    0.959, 0.973, 0.987, 0.999, 1.007, 1.01, 1.01, 1.007, 1.004, 1.001, 1);           /* 800ms */
}
@supports not (transition-timing-function: linear(0, 1)) {
  :root { --spring-snap: var(--ease); --spring-object: cubic-bezier(0.34, 1.56, 0.64, 1); --spring-ready: cubic-bezier(0.34, 1.56, 0.64, 1); }
}
```

Springs go on `transform` only, never on `opacity`. Nothing a click starts runs longer than 300 ms.

---

## 4. Layout system

### 4.1 Three modes

| Mode | When | The day track |
|---|---|---|
| **pinned** | `(min-width: 900px) and (min-height: 640px)` | text left, ONE sticky phone right |
| **paired** | 640 to 899 wide (or wider but under 640 tall) | each step a row: text left, its own phone card right |
| **stacked** | under 640 wide | each step: text, then its own phone card |

### 4.2 One screen per step, moved by script

Each step owns one `.screen`: a full static snapshot of the app at that moment, in HTML. That is what a no-JS visitor
and a crawler see, and it is the end state of that step's animation.

- **paired and stacked:** each screen sits inside its step, in its own `.device` (bezel) inside a `.device-card`.
- **pinned:** on load (and when the media query starts matching) `site.js` moves every `.screen` node, in order, into
  the one `#shell .phone__glass` and adds `html.pinned`. CSS hides the now-empty `.device-card`s. When the query
  stops matching, the screens go back to their steps. No screen exists twice; nothing is cloned.

Screens of consecutive steps start from the same picture (step 2's Home begins exactly where step 1's Home ends), so
the 240 ms cross-fade between them is invisible and only the new step's change moves. It reads as one phone living
through one day.

### 4.3 The phone

Geometry from `docs/app-store/screenshots/screenshots.html` (the frame Konrad approved for the store):

```css
.phone {                        /* the bezel */
  --phone-h: min(720px, calc(100svh - 150px));       /* pinned; 720 at 1440x900, 618 at 1024x768 */
  height: var(--phone-h); aspect-ratio: 0.4698;       /* 390x844 screen + 1.53% padding */
  padding: 1.53%; border-radius: 15.2% / 7.1%;        /* = 15.2% of the width */
  background: #0B0908;
  box-shadow: 0 0 0 3px #CFC7BC, 0 40px 90px rgba(20,17,15,.16);   /* day */
  transition: box-shadow 700ms var(--ease);
}
html[data-sky="night"] .phone, [data-sky="night"] .phone { box-shadow: 0 0 0 3px #3A332E; }
.phone__glass { position: relative; height: 100%; border-radius: 14.1% / 6.5%; overflow: hidden;
  container-type: inline-size; isolation: isolate; }
.screen { position: absolute; inset: 0; --pt: calc(100cqw / 390); }  /* 1 iOS point */
```

Everything inside a screen is laid out in iOS points: `calc(17 * var(--pt))` and so on, positioned on a 390 x 844
box. That way one screen's CSS works at every phone size. Build each screen against the matching raw capture in
`docs/app-store/screenshots/screens/` as an overlay reference (not shipped).

- **pinned:** `#shell` is the right grid area (columns 8 to 12), `position: sticky; top: calc(var(--nav-h) + (100svh -
  var(--nav-h) - var(--phone-h)) / 2)`, phone centred in it. At 1440x900: phone 338 x 720, screen 328 wide
  (1 pt = 0.841 px), top 126.
- **paired:** `.device-card` `--fill` ground, radius 24, height `min(560px, 70svh)`, `overflow: hidden`; phone width
  260, centred, 32 from the card top, its bottom cut by the card edge.
- **stacked:** `.device-card` full wrap width, height 460, phone width `min(300px, 76vw)` (296 at 390), 24 from the top.
  The card shows the phone's top ~585 pt, which is why every screen keeps what matters above y = 585 pt.

The device card is a ground for a picture, not a card you tap; nothing inside it is a card on a card.

### 4.4 Nav

Sticky, 72 tall (56 under 640), full width. Ground `color-mix(in srgb, var(--bg) 80%, transparent)` with
`backdrop-filter: blur(20px) saturate(1.6)` (solid `--bg` where unsupported). A `--line` hairline at the bottom
appears once the page has scrolled 8 px (IntersectionObserver on a 1 px sentinel at the top of `<body>`). Glass fits
here: the nav floats over scrolling content (DESIGN rule 9). The nav reads `html[data-sky]`, so it turns with the
day.

- Left: the lockup, linking to `/` with `aria-label="RUSHES home"`. Wordmark SVG (`mobile/assets/brand/wordmark.svg`,
  fill #FF6A13) 120 x 25 (96 x 20 under 640), gap 8, then the logo SVG (dot #FF6A13, wink stroke `var(--text)`)
  at the same 25 height. Proportions of the app's Header (`chrome.tsx`).
- Right, at ≥1024: three links in `subhead` weight 600, `--text`, 44 tall hit areas, gap 24: **How it works**
  (`#three`), **Reels** (`#reels`), **Questions** (`#faq`). Then the CTA.
- CTA: `.btn-main` at 44 tall here (not 56; it's the nav), label **Join the beta**, `href="/get"`. Hidden
  (`opacity 0; translateY(-6px); pointer-events:none; visibility:hidden`) while `#hero-cta` or `#close-cta` is in
  view; shown with 140 ms `--ease` otherwise. Under 1024 the links go and only lockup + CTA stay. No menu button:
  the page is one line from top to bottom, and the footer carries every link.

### 4.5 Skip link and landmarks

`<a class="skip" href="#main">Skip to content</a>` first in `<body>`, visible on focus, top 8 left 8, above the nav.
`<header>` (nav), `<main id="main">`, `<footer>`. One h1, then h2s; no level skipped.

---

## 5. The page, top to bottom

Each part lists: desktop (1440), phone (390), copy (every word), asset, motion (names refer to section 8).

### 5.0 The day track

```html
<section class="day" id="day" aria-label="A day in RUSHES">
  <div class="day__steps"> <!-- step 0 is the hero, steps 1–7 are <article>s --> </div>
  <div class="day__shell" id="shell" aria-hidden="true"><div class="phone"><div class="phone__glass"></div></div></div>
</section>
```

Pinned grid: `grid-template-columns: repeat(12, 1fr)`; steps in columns 1–6 (hero 1–7), shell in 8–12 spanning all
rows. Step 0: `min-height: calc(100svh - var(--nav-h))`; steps 1–6: `min-height: 78svh`; step 7: `min-height: 100svh`
so the last reel holds a full screen before the track ends. Each step's text block is vertically centred in its step
(`display:grid; align-content:center`). A step becomes **active** when its block crosses the viewport's middle
(IntersectionObserver, `rootMargin: "-50% 0px -50% 0px"`). In paired/stacked mode each step's screen plays when its
`.device-card` is half on screen (threshold 0.5).

The track ground is transparent: it shows `html`'s ambient `--bg`, which is what turns at 9 PM.

Each step's text block, all modes:
- time label (`label`, `--muted`), then 12
- h2, then 16
- one or two sentences (`lede`, `--text`, max-width 30em), then (where there is one) 32 and its extra.

Stacked/paired steps: 64 between the text and its device card; 96 between steps.

### 5.1 Step 0: hero (9:00 AM)

**Desktop.** Text in columns 1–7, vertically centred in `100svh - 72`:
h1 (2 lines, forced by `<br>` at ≥390) → 24 → lede (max-width 520) → 32 → CTA row → 12 → microcopy.
CTA row: `#hero-cta` `.btn-main` 56 tall, then 24, then the QR tile: 112 x 112, radius 12, always `#FAF8F5` ground
(also at night and in dark mode, so phones can scan it), 12 padding, the 88 px QR (ink modules, the orange dot in
the middle) then 12 and the caption "Scan with your iPhone" in `caption`, `--muted`, max 2 lines, beside the tile.
The phone (shell) on the right shows the lock screen.

**Phone.** 32 below the nav: h1 48/50 → 16 → lede 17/24 → 24 → button full width (`width: 100%`) → 8 →
microcopy → 32 → the hero's device card (the lock screen), cut by the fold so the clock and the notification show.
No QR under 900 px, or on any touch device (`(pointer: coarse)`).

**Copy.**
- h1: `Three shots.<br>Every day` + stop
- lede: `A daily photo challenge for you and your friends. Tonight, RUSHES cuts your day into a 20-second reel.`
- button: `Join the beta on TestFlight` (`href="/get"`)
- microcopy: `Free. iPhone only. Opens Apple's TestFlight app first.`
- QR caption: `Scan with your iPhone`
- QR `alt`: `QR code that opens rushes.day/get on your phone`

**Screen `lock`** (always dark set):
- Wallpaper: `img/lock-kickflip` (the recap poster), `object-fit: cover`, flat `rgba(20,17,15,.30)` over it. No
  gradient.
- Status bar: none on a lock screen except the battery (see 6.1).
- Clock: centred, top 84pt, system font (`ui-rounded, -apple-system, system-ui`) weight 700, 88pt, cream, digits in
  fixed boxes. Starts at `8:59`.
- Notification, top 470pt, left/right 12pt, padding 14pt, radius 24pt, glass `rgba(246,239,228,.78)` +
  `backdrop-filter: blur(20px) saturate(1.6)` (fallback `#EFECE7`). Ink text. Row: app icon 38pt (radius 9pt, cream
  `#FAF8F5`, the logo 28pt wide in it) → 10pt → column: `RUSHES` (PJS 700 15pt) with `now` (13pt, `#6B635A`) at the
  right; `today's three.` (system 600 15pt); `something red, where you wait, your 3 pm.` (system 400 15pt).
- Home indicator (6.1).
- Screen label (`role="img"` on `.screen`, `aria-label`): `Lock screen at 9 AM with a RUSHES notification: today's
  three. Something red, where you wait, your 3 pm.`

**Motion.** `hero-enter`, `phone-rise`, `clock-roll` (8:59 → 9:00), `notif-land`, `logo-wink`. Load timeline:
0 ms text and phone rise; 600 ms clock rolls; 900 ms notification lands; 1300 ms the nav logo winks.

### 5.2 Step 1: the three (9:01 AM), `id="three"`

**Copy.**
- label: `9:01 AM`
- h2: `The same three shots for everyone` + stop
- body: `A thing, a place, a moment. New ones every midnight, New York time, and a nudge at 9 AM so you don't miss them.`

**Screen `home-1`** (Home, see 6.2): status time `9:01`. Deck with PLACE in front (as the app opens it). All three
cards empty: THING `something red`, PLACE `where you wait`, MOMENT `your 3 pm`, each with `2 friends are in.` and the
ink `Shoot` pill. Countdown `Your reel in` / `11:59:00`. Rings: You 0 of 3. Main button `Film where you wait`
(the app's `Film {words}` for the front card) + grey `Make now`.
Label: `Home in RUSHES with today's three empty cards: a thing, something red; a place, where you wait; a moment, your 3 pm.`

**Motion.** `screen-swap` from `lock`; then the three cards `cards-wake` (scale .96 → 1, snap spring, 40 ms
stagger). The countdown is already set; only the cards move.

### 5.3 Step 2: the judge (12:31 PM), `id="judge"`

**Copy.**
- label: `12:31 PM`
- h2: `An AI judge scores every photo` + stop
- body: `Up to 400 points and one line about it. The line is a joke, never an insult.`

**Screen `home-2`**: status `12:31`. Deck with THING in front. THING filled with `img/shot-something-red` (the
slushie): label `THING`, title `something red`, score `342` `PTS`, rank pill `#12`, judge line `red on top. blue is
losing.` PLACE and MOMENT still empty. Countdown `08:29:00`. Rings: You 1 of 3 (first part orange). Main button
`Film where you wait` + `Make now`.
Label: `The something red card with a photo of a red and blue slushie, scored 342 points: red on top. blue is losing.`

**Motion.** `screen-swap` → 0 ms `deck-slide` (PLACE → THING, one step right) → 380 ms `photo-land` on THING →
600 ms `judging-hop` ("judging." with the hopping dot, one 1.5 s cycle) → 2100 ms `score-count` 0 → 342 (900 ms)
→ 3000 ms `rank-pop` → 3100 ms `judge-line` → `ring-light` part 1. Countdown rolls `11:59:00` → `08:29:00` at 0 ms
(`count-roll`, changed digits only).

### 5.4 Step 3: all three (6:42 PM), `id="allthree"`

**Copy.**
- label: `6:42 PM`
- h2: `Shoot all three before 9` + stop
- body: `Hands, shoes, shadows and pets are fine. Faces aren't, and your phone checks before anything is sent.`

**Screen `home-3`**: status `6:42`. Deck with PLACE in front. MOMENT filled with `img/shot-your-3-pm` (feet on the
board): `MOMENT`, `your 3 pm`, `371` `PTS`, `#7`, `3 pm. feet on the board. no plan.` PLACE filled with
`img/shot-where-you-wait` (two boards at the fence): `PLACE`, `where you wait`, `356` `PTS`, `#9`, `two boards, one
long wait.` Countdown `02:18:00`. Rings: You 3 of 3. Main button `Make it early` (no Make now: all three are in).
Label: `All three cards filled: the slushie, two skateboards against a fence, and feet on a skateboard.`

**Motion.** `deck-slide` (THING → MOMENT, two steps) → `photo-land` → `judging-hop` (shortened to 900 ms) →
`score-count` 0 → 371 → `rank-pop` → `judge-line` → `ring-light` part 2 → 700 ms pause → `deck-slide` (MOMENT →
PLACE, one step back) → same chain to 356 → `ring-light` part 3 → `swap-label` on the main button
(`Film where you wait` → `Make it early`, 140 ms). Total about 6 s; any scroll away snaps it to its end (8.3).

### 5.5 Step 4: the Board (7:00 PM), `id="board"`

**Copy.**
- label: `7:00 PM`
- h2: `Vote on today's photos` + stop
- body: `Everyone's photos, no names on them. Voting fair adds up to 100 points to each of yours. The Board is final at 9 PM New York time.`
- the vote toy, under the body (desktop) or under the device card (stacked, so the Board sits right above your
  thumb):
  - photo tile: `img/wait-window` (rain on a bus window), 120 x 213, radius 24, `alt=""` (the label says what it is)
  - beside it (stacked: above the chips): label `WHERE YOU WAIT`
  - five chips, in order: `not for me` `okay` `nice` `great` `love it` (the app's star words), `<button
    aria-pressed="false">`; wrap to two rows (3 + 2) under 640.
  - after a tap, a status line replaces the chips, `role="status"`: `Thanks. You moved up to 4th.`
    The toy then stays voted (scrolling back shows the end state). No second vote.

**Screen `board`** (Board, 6.3): status `7:00`. Track `Overall 1 2 3` with `2` selected; right `2h` / `left`.
Podium for shot 2 (where you wait): 2 `paper.boat` 902 pts (`wait-window`), 1 `night.owl` 931 pts
(`wait-platform`), 3 `blue.kettle` 884 pts (`wait-hallway`). Rows: `4` `okra` `shoes off. game over.` `861 pts`
(`wait-bench`); `5` `You` `two boards, one long wait.` `847 pts` (`shot-where-you-wait`) on the orange wash.
Orange `Vote` button. Tab bar with Board selected.
Label (kept current by script): before the vote `The Board for where you wait. You are 5th with 847 points.`, after
`The Board for where you wait. You are 4th with 871 points.`

**Motion.** `screen-swap` → `podium-rise` → `board-tick` (ranks 1–3 gain 1–5 points, four ticks, 1.2 s apart, then
rest: the Board filling with votes). On a chip tap: `chip-select` → `vote-fly` (the photo tile) → `rank-climb`
(rows 4 and 5 swap) → `pts-count` 847 → 871 (500 ms) → `status-swap`.
Numbers: ticks never take ranks 1–3 below 885, so You (871) lands exactly 4th. okra stays at 861.

### 5.6 Step 5: 9 PM (9:00 PM), `id="nine"`, the turn

This step carries `data-sky="night"`. When it becomes active, `html[data-sky]` flips to `night` and the whole page
goes from cream to ink in 700 ms (`dusk`). Scrolling back up flips it back (`dawn`, same timing).

**Copy.**
- label: `9:00 PM`
- h2: `At 9, pick a style` + stop
- body: `Roast, nature documentary, recap, storytime, one line or the robot voice. Or let RUSHES choose.`

**Screen `nine`**: two layers in one screen, played in order.
1. Home at 9: status `9:00`, deck with PLACE front showing `871 PTS` `#4` (the climb carried over), the countdown
   area showing `ready.` (Nunito Black 34pt, orange stop), main button `Make my reel` with its pulse ring.
2. Pick a Style (6.4), always dark: wallpaper `video/recap.webp`, `pick a style.`, the wheel centred on `recap.` with
   `your day cut to music, with a few small captions.`, button `Go with Recap`.
The static end state (no JS) is layer 2.
Label: `At 9 PM the countdown turns into ready, then the style picker lands on recap.`

**Motion.** `dusk` → `screen-swap` to layer 1 at countdown `00:00:01` → 200 ms `count-roll` to `00:00:00` →
500 ms `ready-turn` (countdown lifts away, "ready." lands) → 1300 ms `cta-ring` (one ring) → 1900 ms `ghost-press` on
Make my reel → 2000 ms `screen-swap` to layer 2 → `wheel-hop` (surprise me. → nature documentary. → roast. → robot
voice. → recap., 4 hops) with `poster-fade` each hop → `ghost-press` on Go with Recap.

### 5.7 Step 6: the reel (9:04 PM), `id="reel"`

**Copy.**
- label: `9:04 PM`
- h2: `Your day, cut into a reel` + stop
- body: `Built around your three and today's clips, about 20 seconds long. Ready at 9, or make it early.`

**Screen `reel`** (6.5): first the making screen, then the reel.
- Making: ink ground, centred `putting it together.` (Nunito Black 34pt, hopping orange stop), under it 12pt then
  `won't take long. you can leave the app.` (15pt, `#A69E94`).
- Reel: `<video src="/video/recap.mp4" poster="/video/recap.webp" muted playsinline loop preload="none" width="540"
  height="960">` covering the screen. Chrome over it: back (glass, 44pt, chevron), sound (glass, 44pt, top right, a
  real button), rail (heart `4`, comment `0`, share), `lazy.otter`, tag `recap`, `today`, `seen by 3.`, `•••`.
- Label: `Your reel playing: a kickflip, your feet on the board, the slushie, two boards against a fence. Its captions
  read: four hours for one kickflip. started at 3. lunch. nobody landed it.`

The sound button and a pause button are real `<button>`s placed in `.screen__controls`, a sibling of the
`aria-hidden` art, positioned over it:
- sound: `aria-pressed="false"`, `aria-label="Sound"`; pressing unmutes this video only.
- pause: the whole video area is a transparent `<button aria-label="Pause reel">` that toggles to `Play reel`; a
  64pt glass play glyph shows in the middle while paused.

**Motion.** `screen-swap` → `making-hop` (one 1.5 s cycle) → `reel-cut` → video plays from 0 (if `play()` is
refused, e.g. Low Power Mode, the play glyph shows). Leaving the step pauses it.

### 5.8 Step 7: friends (9:20 PM), `id="friends"`

**Copy.**
- label: `9:20 PM`
- h2: `See your friends' days` + stop
- body: `Their reels come in under yours, one flick at a time. Double-tap to like one, or nudge whoever hasn't shot all three.`

**Screen `friends`**: your reel (paused on its last frame) on top; under it `paper.boat`'s reel:
`<video src="/video/story.mp4" poster="/video/story.webp" ...>`, chrome as 6.5 with `paper.boat`, tag `storytime`,
`today`, heart `7`, comment `2`, `seen by 5.`
Label: `A friend's reel in the storytime style: a train leaving a platform, an arcade game, a rainy street. Its
captions read: okay so we missed the last train. one more game.`

**Motion.** `screen-swap` → 300 ms `flick` (your reel slides up, paper.boat's slides in) → video plays → 1200 ms
`heart-pop` (double-tap heart in the middle) and the count rolls `7` → `8`. Same sound/pause controls as step 6.

### 5.9 Your reels (night), `id="reels"`

`<section data-sky="night">`, 1 to 1.5 screens.

**Desktop.** Row 1: h2 in columns 1–6, body in columns 8–12, both top-aligned. 48. Row 2: six tiles across the wrap,
gap 16, each 9:16 (186 x 331 at 1440). **Phone:** h2, 16, body, 32, a 2-column grid (gap 12, tiles 169 x 300).
640–899: 3 columns.

**Copy.**
- h2: `Your reels, saved on your profile` + stop
- body: `Each one lands there in the style you picked. Tap one to hear it.`

**Tiles** (the app's profile tile: poster cover, radius 24, words over the photo at bottom-left 16 inset, title in
PJS 700 17/22 cream, second line `caption` cream at 80%). In this order:

| Tile | Poster / video | Title | Second line | Second line while playing |
|---|---|---|---|---|
| 1 | recap | Recap | today | your day cut to music, with a few small captions. |
| 2 | nature | Nature documentary | yesterday | an old british narrator follows your day like it is rare wildlife. |
| 3 | roast | Roast | Tue, Dec 8 | a friend roasts your day to its face, with love. |
| 4 | story | Storytime | Mon, Dec 7 | a friend tells your day out loud, like a story they could not wait to tell. |
| 5 | oneline | One line | Sun, Dec 6 | one line up top, then your day plays to music. |
| 6 | tiktokvoice | Robot voice | Sat, Dec 5 | the flat robot voice reads out the best bits of your day. |

(Dec 10, 2026 is a Thursday; the dates agree with "today".) Never the word "TikTok": not in copy, alt, file names or
aria. The file is renamed `video/robot.mp4` / `video/robot.webp` on the site.

Each tile is a `<div class="tile">` holding `<video src="/video/roast.mp4" poster="/video/roast.webp" width="540"
height="960" preload="none" playsinline controls>` (cover, radius 24), the two lines of words, and over everything a
transparent `<button class="tile__play" aria-pressed="false" aria-label="Play the Roast sample reel with sound">`
(a video inside a button would be invalid HTML). `site.js` removes `controls`; without JS the native controls work.
Tap: this one plays **with sound** (the tap is the user's gesture), every other tile stops and returns to its
poster; tap again pauses. A 44 glass glyph top-right shows play or pause. The playing tile has a 3 px `--accent` ring
(`outline`, offset 3px): it is the selected one. When the tile scrolls under 25% visible it pauses.

Fine pointer hover: `tile-lift` (2 px up, poster scales 1.03 inside its frame, 240 ms `--ease`).

### 5.10 Where it's made (night), `id="where"`

`<section data-sky="night">`, one screen, type only.

**Desktop.** h2 + body in columns 1–5 (sticky inside the section at top 128 so it stays beside the rows). Rows in
columns 7–12, plain rows with a `--line` hairline above each and one under the last (DESIGN rule 6: rows, not cards).
Each row: 24 padding top/bottom; name `title` with its speed right-aligned in `subhead` `--muted`; under it 8 then the
line in `body`. After the rows: 32, two short statements in `body`, 24, the quiet link.
**Phone.** One column: h2, body, rows, statements, link.

**Copy.**
- h2: `You choose where your reel is made` + stop
- body: `Pick once in your profile. Change it any time.`
- rows:
  - `Our server` · `A few minutes.` — `The photos and videos in your reel go to our server, and are deleted once it's made. The best looking.`
  - `Words only` · `About a minute.` — `Your clips stay on your phone. A few words about each one go to our server and AI. Good looking.`
  - `Your phone` · `Half a minute.` — `Your phone makes the whole reel. Only the words it says leave, to be voiced. The plainest.`
- under the rows, `caption` `--muted`: `Words only and Your phone need iOS 26, and make Recap and Roast.`
- statements:
  - `A photo you enter for the day's three is public to everyone signed in, and an AI judge scores it. Photos with faces can't be entered.`
  - `No ads. No analytics. Never sold.`
- link (`.btn-quiet`, `href="/privacy"`): `Read the privacy policy`

(Check against `docs/legal/privacy.md` before shipping: "Pick once in your profile" relies on research-app's
"settings for ... where it's made" in Profile. If the picker also asks per reel, change the body to `Change it in
your profile any time.`)

### 5.11 Questions (night), `id="faq"`

`<section data-sky="night">`, one to two screens.

**Desktop.** h2 in columns 1–4 (sticky at top 128); the list in columns 5–12. **Phone:** h2 then the list.
Each item `<details>`: `<summary>` in `title`, 24 padding, 44 minimum height, a 14 px plus drawn in CSS at the right
that turns 45° on open (snap spring, 240 ms); answer in `body`, `--muted`, max-width 36em, 24 below. Hairlines between items. Where supported, `::details-content` with `interpolate-size:
allow-keywords` opens over 240 ms `--ease`; elsewhere it opens at once. No JS.

**Copy** (same words in the `FAQPage` JSON-LD):

- h2: `Questions about RUSHES` + stop

1. `What is RUSHES?` — `An iPhone app. Every day, everyone gets the same three shots to take: a thing, a place, a moment. An AI judge scores each photo and everyone votes on the Board. At night RUSHES cuts your day's photos and clips into a reel of about 20 seconds, in a style you pick.`
2. `When do the three shots change?` — `New ones come at midnight, New York time. You can swap each photo up to three times. At 9 PM New York time the Board is final.`
3. `How is my photo scored?` — `The AI judge gives it up to 400 points and one line. Everyone's votes add up to 500 more, and voting fair yourself adds up to 100. Voters never see whose photo it is. Points are just for fun: there are no prizes, and Apple is not a sponsor.`
4. `Who can see my photos?` — `A photo you enter for the day's three is shown to everyone signed in to RUSHES. Photos with faces can't be entered. Your reel is yours until you post it; then your friends can watch it.`
5. `Do my photos and videos leave my phone?` — `You choose where your reel is made. Our server makes it and deletes your photos and videos once it's made. Words only sends a few words about each clip, never the clip. Your phone makes the whole reel on its own. The photos you enter for the day's three are always uploaded.`
6. `What can my reel sound like?` — `Roast, nature documentary, recap, storytime, one line or the robot voice. Each has its own voice or music and its own pace. Or let RUSHES choose.`
7. `Is RUSHES free?` — `Yes. No ads and no tracking.`
8. `Is there an Android version?` — `Not yet. RUSHES is for iPhone.`
9. `How do I get it?` — `RUSHES is in beta. On your iPhone, tap Join the beta: it installs Apple's TestFlight app, then RUSHES. On a computer, scan the code with your iPhone.`
10. `How do I delete my account?` — `In the app, go to Profile, then Delete account. It asks twice and can't be undone. Or email konrad@konradfischer.com.`
11. *(Konrad's call, research-seo 15.2)* `Is it like BeReal or 1 Second Everyday?` — `A bit of both. Like BeReal, your friends post on the same day. Like 1 Second Everyday, your days add up. But in RUSHES everyone gets the same three shots, the photos go up against each other on a Board, and every night your day comes back as a reel of about 20 seconds.`

### 5.12 your turn. (day again), `id="turn"`

`<section data-sky="day">`, one screen. Its top edge is a straight line: ink above, cream below, a horizon. When it
reaches the middle of the viewport, `html[data-sky]` flips back to `day` (nav turns cream with it).

**Desktop.** Centred, max-width 900: display `your turn` + the stop (`.stop--sun`), then 24, the lede, then 32, the
live line, then 48, `#close-cta` `.btn-main` 56 + 24 + QR tile (as hero), then 12, microcopy.
**Phone.** Same order, left-aligned, button full width, no QR.

**Copy.**
- h2 (display, lowercase): `your turn` + stop
- lede: `New shots every midnight, New York time. A nudge at 9 AM, your reel at 9 PM.`
- live line, before 9 PM New York: `Today's Board is final in` then `06:12:40` (Nunito Black 34, rolling seconds);
  from 9 PM to midnight New York: `Tomorrow's three come in` then the time to midnight. The words sit in `subhead`
  `--muted` on one line, the digits on the next. Static in the HTML: `Today's Board is final at 9 PM New York time.`
  (JS replaces it; `aria-live="off"`, so screen readers aren't read the ticking).
- button: `Join the beta on TestFlight`; microcopy `Free. iPhone only. Opens Apple's TestFlight app first.`; QR as hero.

**Motion.** `sun-rise` (the stop rises into place once), `count-tick` (each second, last digit rolls; paused when
off screen).

### 5.13 Footer (day)

`<footer data-sky="day">`, `--bg` ground, 64 top padding, 32 bottom.

**Desktop.** Row 1 (space-between): links left, `subhead` 600, gap 24, 44 tall: **Privacy** `/privacy`, **Terms**
`/terms`, **Support** `/support`, **Credits** `/credits`. Right: `konrad@konradfischer.com` as a `mailto:` link.
48. Row 2: the lockup at wrap width (wordmark + 40 gap + logo, viewBox combined 752.4 x 100: 160 tall at 1200 wide),
`aria-hidden="true"` (the nav lockup already names it). 32. Row 3: small print, `caption` `--muted`, items separated
by 16, wrapping:
- `© 2026 Konrad Fischer`
- `The photos and reels on this site are samples made by AI.`
- `Music in the samples: Kevin MacLeod (CC BY 4.0) and Edvard Grieg (public domain).` + link `Credits`
- `Apple, iPhone and TestFlight are trademarks of Apple Inc.`

**Phone.** Links as a column of 44 px rows, then the email, then the lockup at full width (350 wide, 47 tall), then
the small print one item per line.

**Motion.** `footer-wink` (once, when the lockup is half on screen). Links: underline draws in on hover.

---

## 6. The phone screens, in iOS points

All on a 390 x 844 box. `L` = left, `T` = top. Sizes are the app's (`theme.ts`); colours: Home and Board follow the
visitor's colour scheme (light: the light set; dark: the app's dark set: bg #14110F, surface #211C19, fill #2C2622);
lock, style, making and reels are always the dark set, as in the app.

### 6.1 Shared parts
- **Status bar** (all but lock): time `L 32 T 16`, system 600 17pt (`9:01`, `12:31`, ...). Battery `R 28 T 20`:
  rounded rect 25 x 12, 1pt stroke at 40%, inner fill 80% of its width, a 1.5 x 4 nub. Text colour of the screen.
- **Home indicator**: 134 x 5 pill, bottom 8, centred, `--text` of the screen.
- **Header** (Home, Board): `T 62`; wordmark 132 x 27.4 at `L 20`, gap 8, logo 63 x 27.4 (wink in the screen's text
  colour). Avatar `R 20`, 44pt: letter `l` (PJS 800 20pt, ink) on fill, a 3pt three-part ring (6.2 rings).
- **Tab bar**: `L 20 R 20 bottom 22`, 62 tall, radius pill, glass (screen `--surface` at 72% + blur 20). Four equal
  items, icon 22pt over a label (PJS 600 11pt): Home, Camera, Board, Friends. The selected item sits on a `--fill`
  pill. Icons are four simple line drawings made for the site (2pt stroke, round caps): a house, a camera, a cup on a
  stem, two heads. Not SF Symbols (their licence is for apps on Apple platforms).
- **Glass button over video**: 44pt circle, `rgba(20,17,15,.35)` + blur 20, cream 2pt-stroke glyph 20pt.

### 6.2 Home (`home-1`, `home-2`, `home-3`, layer 1 of `nine`)
- **Deck** `T 112`. Front card 242 x 368 at `L 74`, radius 24. Neighbours at scale 0.84 around their own centres,
  centre-to-centre 231pt (so the left card shows 0 to 66 and the right 324 to 390). The deck has one class for its
  front card (`front-thing`, `front-place`, `front-moment`); CSS gives each card `--off` (-2 to 2) and `--sc` (1 in
  front, .84 beside, .756 two away) from it, and the card's transform is
  `translateX(calc(var(--off) * 231 * var(--pt))) scale(var(--sc))` with `transition: transform 380ms var(--spring-snap)`.
  Changing the class is `deck-slide`.
- **Empty card**: `--surface` (light: #FFFFFF with `--shadow`), padding 16. `THING` (label, `--muted`), 4, words in
  PJS 800 34/40 `--text` (2 lines). Foot, from the bottom: `2 friends are in.` (15pt `--muted`), 12, `Shoot` pill:
  48 tall, full card width minus 32, `--text` ground, `--surface` words (PJS 700 17), a 20pt camera glyph before it.
- **Filled card**: the photo `object-fit: cover`, a flat `rgba(20,17,15,.18)` over it, words cream with
  `text-shadow: 0 1px 8px rgba(20,17,15,.45)`. Top-left 16: `THING` (label, cream 80%), `something red` (PJS 700
  22/28). Bottom-left 16: `342` (Nunito Black 34) then 6 then `PTS` (label) then 8 then the rank pill (1.5pt #FF6A13
  outline, radius pill, padding 2 x 8, label 13 #FF6A13: `#12`); under it 4, the judge line (13pt cream 80%, 2 lines
  max).
- **Judging state**: photo tinted `rgba(20,17,15,.40)`, centred `judging` + the hopping stop (Nunito Black 34 cream).
- **Under the deck** `T 500`: `Your reel in` (15pt `--muted`) at `L 20`, under it the countdown (Nunito Black 34,
  digit boxes). Pips centred at `T 526`: three 8pt dots, gap 8, the front card's orange, the others `--text` at 35%.
  Grid button `R 20`, 44pt, four 7pt squares with 3pt gaps, `--text`.
  At 9 PM (layer 1 of `nine`) the countdown is replaced by `ready` + orange stop (Nunito Black 34).
- **Rings row** `T 590`: four faces 56pt, centres at x 55 / 155 / 255 / 355: `You` (l), `paper.boat` (p),
  `night.owl` (n), `blue.kettle` (b); names under them (13pt). Faces: letter (PJS 800 22) on `--fill`. Rings:
  stroke 3.5pt, three arcs from 12 o'clock with gaps of 8pt, round caps, lit arcs #FF6A13, unlit `--text` at 35%.
  paper.boat 3 lit, night.owl 3 lit, blue.kettle 2 lit (all steps); You: 0 / 1 / 3 by step.
- **Buttons** `T 716`: orange main 56 tall from `L 20`, grows; grey `Make now` 56 tall, 118 wide, `R 20`, gap 12.
  When there is no grey button the orange spans `L 20 R 20`. At 9 PM the orange is `Make my reel`.
- **Tab bar**: Home selected.

### 6.3 Board (`board`)
- Track `T 124`, 44 tall, `L 20`, width 300: `--fill` pill; items `Overall` `1` `2` `3` (PJS 700 15); `2` on an
  orange pill with ink words. Right of it, `R 20`: `2h` (PJS 800 22) over `left` (13pt `--muted`).
- Podium `T 192`: three photo cards, radius 24, gap 8: middle (#1) 122 x 176, sides 112 x 160 aligned to its foot.
  On each: rank (Nunito Black 34 cream) top-left 12; bottom-left 12: name (PJS 700 15 cream) over `931 pts`
  (13pt cream 80%). Flat 18% ink tint + the text shadow, as Home.
- Rows from `T 392`, 70 tall each, hairline between: rank (PJS 700 17 `--muted`) at `L 20`; face 36pt at `L 48`;
  name (PJS 700 17) over the judge line (13pt `--muted`, one line, ellipsis) at `L 96`; points right-aligned (PJS 700
  17, `861 pts`) ending at `R 76`; thumbnail 44 x 44 radius 12 at `R 20`. Your row: `--wash` ground edge to edge.
- `Vote` orange main 56, `L 20 R 20`, `T 700`. Tab bar with Board selected.

### 6.4 Pick a Style (layer 2 of `nine`)
- Wallpaper: the centred style's poster, cover, flat `rgba(20,17,15,.55)` over it; the next poster cross-fades in
  240 ms on each hop. Order and posters: `surprise me.` (recap), `nature documentary.` (nature), `roast.` (roast),
  `robot voice.` (robot), `recap.` (recap), `storytime.` (story), `one line.` (oneline).
- Close `L 20 T 62`: glass 44, an X.
- `pick a style` + orange stop, Nunito Black 34, cream, `L 20 T 116`.
- Wheel: rows 64pt apart, all Nunito Black 32pt, cream; the centred row's centre fixed at `T 400`. The centred row:
  100% opacity, its stop #FF6A13, a 14pt orange dot as its bullet at `L 20`, words from `L 48`; the line under it
  (15pt cream): the style's line. Other rows: 35% opacity, words from `L 48`, stop at the same 35%. No VOICED tag,
  no "keep these clips" switch (tester-only in the app).
- `Go with Recap` orange main `L 20 R 20 T 716`.

### 6.5 Reel and making (`reel`, `friends`)
- Video: cover, centred (540 x 960 source is a little wider than the screen: the sides crop).
- Back `L 20 T 62`, sound `R 20 T 62` (glass 44; speaker with a slash when muted).
- Rail, centre x 366: heart (30pt) `T 560` with count under it, comment `T 630`, share `T 700`; counts 13pt cream.
- Bottom-left `L 20`: face 36pt at `T 748`; beside it `lazy.otter` (PJS 700 15 cream); under the name, the tag
  (orange pill, ink words, label 13 lowercase, 22 tall, padding 0 8) and `today` (13pt cream 80%); `T 806` `seen by 3.`
  (13pt cream 80%); `•••` at `R 20 T 806`.
- Heart pop (friends): a 96pt cream heart in the middle of the screen.
- All icons: small line drawings made for the site (heart, speech bubble, share box with arrow, speaker, chevron,
  play triangle, pause bars), 2pt stroke.

---

## 7. Assets

Only files already in the repo. No raw App Store screen or composed slide is shown on this page (so the
"unknown until Konrad looks" screenshots row in `docs/licensing/assets.md` doesn't block it); the screens are rebuilt
in HTML from the preview stills, which are AI-made with credited music.

### 7.1 Stills cut from the previews (540 x 960, caption-free frames, checked by eye on 2026-12-10)

| Site file (`site/img/`) | Source | Frame | What it shows | Used as |
|---|---|---|---|---|
| `lock-kickflip` | `previews/recap.jpg` (the poster) | – | skater mid-kickflip | lock wallpaper |
| `shot-something-red` | `recap.mp4` | n = 148 | red and blue slushie held up | THING |
| `shot-your-3-pm` | `recap.mp4` | n = 106 | looking down at shoes on a board | MOMENT |
| `shot-where-you-wait` | `recap.mp4` | n = 232 | two boards against a fence at sunset | PLACE, your Board row |
| `wait-platform` | `previews/story.jpg` | – | train passing a platform | Board #1 |
| `wait-window` | `tiktokvoice.mp4` | n = 210 | rain on a bus window | Board #2, the vote photo |
| `wait-hallway` | `tiktokvoice.mp4` | n = 86 | empty school hallway | Board #3 |
| `wait-bench` | `roast.mp4` | n = 125 | shoes on a park bench | Board #4 |

Captions are burned into every preview frame except a few at each cut. Recap's clean frames: 62–63 (kickflip),
105–106 (shoes), 107–108 and 148–151 (slushie), 224–239 (boards). Roast's bench: 124–125. Re-check each extracted frame by eye; if one shows a caption, step one frame either way.

```sh
P=mobile/assets/previews; T=$(mktemp -d)
cut() { ffmpeg -loglevel error -y -i "$P/$1.mp4" -vf "select=eq(n\,$2)" -fps_mode passthrough -frames:v 1 "$T/$3.png"; }
cut recap 148 shot-something-red; cut recap 106 shot-your-3-pm; cut recap 232 shot-where-you-wait
cut tiktokvoice 210 wait-window; cut tiktokvoice 86 wait-hallway; cut roast 125 wait-bench
sips -s format png "$P/recap.jpg" --out "$T/lock-kickflip.png"; sips -s format png "$P/story.jpg" --out "$T/wait-platform.png"
for f in "$T"/*.png; do n=$(basename "$f" .png)
  avifenc -q 60 -s 6 "$f" "site/img/$n.avif"; cwebp -q 78 "$f" -o "site/img/$n.webp"; done
```

540 wide is enough: the biggest any still shows is the front card, 242 pt = 204 CSS px at 1440 (2x = 408).
Each `<img>` carries `width="540" height="960"`. Inside screens they are `alt=""` (the screen's label describes them).

### 7.2 Video
- `site/video/{recap,nature,roast,story,oneline}.mp4` copied as they are; `tiktokvoice.mp4` copied as `robot.mp4`.
- Posters: `cwebp -q 75 previews/<id>.jpg -o site/video/<id>.webp` (robot.webp from tiktokvoice.jpg).
- All `preload="none"`, `muted`, `playsinline`. Track videos `loop`; tile videos play once and return to the poster.

### 7.3 Brand, fonts, icons, QR
- Wordmark and logo inline as SVG from `mobile/assets/brand/` (wink stroke `currentColor`).
- Fonts and OFL files as `research-seo.md` 10.4.
- Favicon set, manifest, `og.png`: `research-seo.md` sections 6 and 8. For this concept the OG image is the hero:
  cream, `Three shots. Every day.` with the orange stop, and the lock screen phone at the right.
- QR: `site/img/get-qr.svg`, encoding `https://rushes.day/get`, error correction H, ink modules on `#FAF8F5`, the
  orange dot (12% of the width) in the middle. Made once with a local tool and committed; no QR library on the page.
- UI glyphs (6.1, 6.5): hand-drawn inline SVG, ours.

---

## 8. Motion plan

### 8.1 Every animation

All on `transform`/`opacity` unless noted. "RM" = what happens under `prefers-reduced-motion: reduce`.

| Name | What moves | Trigger | Duration, easing | RM |
|---|---|---|---|---|
| `press` | every button, chip, tile: scale .96 | `:active` | 80 ms `--ease`; release on `--spring-snap` 380 ms | opacity .6 instead |
| `hover-step` | `.btn-main`/`.btn-grey` lift 1 px; `.btn-quiet` underline draws (`background-size` 0 → 100%) | `:hover` (fine pointer) | 140 ms `--ease` | colour only |
| `hero-enter` | h1 lines, lede, CTA row: translateY 16 → 0 (opacity 0 → 1 in 140 ms, so LCP isn't delayed) | load | `--spring-object` 590 ms, 60 ms stagger | none, shown |
| `phone-rise` | shell phone: translateY 24 → 0 | load, 120 ms | `--spring-object` | none |
| `clock-roll` | each changed digit: new from -45% height + fade in, old to +45% + fade out | load 600 ms | 120 ms `--ease`, 40 ms stagger | text swaps |
| `notif-land` | notification: translateY 24pt → 0, scale .96 → 1; opacity 140 ms | load 900 ms | `--spring-object` | shown |
| `logo-wink` | nav wink path: scaleY 1 → .15 → 1 (`transform-box: fill-box; transform-origin: center`) | load 1300 ms; hover/focus of the lockup | 180 ms `--ease` | none |
| `screen-swap` | outgoing screen opacity 1 → 0, incoming 0 → 1 (stacked absolutely) | step becomes active | 240 ms `--ease` | 140 ms fade |
| `cards-wake` | three cards scale .96 → 1 | step 1 | `--spring-snap`, 40 ms stagger | none |
| `deck-slide` | card transforms (6.2) | steps 2, 3 | `--spring-snap` 380 ms per step | jump |
| `photo-land` | photo layer: scale .86 → 1, opacity 0 → 1 (140 ms) | after `deck-slide` | `--spring-object` | appears |
| `judging-hop` | the stop: the app's `dot-hop` keyframes (research-app 3.4), 1.5 s | after `photo-land` | as keyframed | static stop, words shown 600 ms |
| `score-count` | the number, by `requestAnimationFrame`: `1 - (1 - k)^3` | after `judging-hop` | 900 ms | final number |
| `rank-pop` | rank pill scale .6 → 1 | end of count | `--spring-object` | appears |
| `judge-line` | judge line opacity 0 → 1, translateY 4 → 0 | 100 ms after `rank-pop` | 140 ms `--ease` | appears |
| `ring-light` | an arc's `stroke-dashoffset` from its length to 0 (colour already orange) | with `judge-line` | 240 ms `--ease` | lit |
| `count-roll` | countdown's changed digits, as `clock-roll` | step change | 120 ms `--ease` | swap |
| `swap-label` | button words: old up and out, new up and in (8pt) | step 3 end | 140 ms `--ease` | swap |
| `podium-rise` | podium cards translateY 12pt → 0 | step 4 | `--spring-snap`, 60 ms stagger | none |
| `board-tick` | a points figure rolls up by 1–5 | step 4, every 1.2 s, 4 times, then rests | 140 ms per digit | none |
| `chip-select` | tapped chip turns orange | click | 80 ms `--ease` | same |
| `vote-fly` | photo tile translateY -24 → opacity 0 | 80 ms after `chip-select` | 280 ms `--ease` | disappears |
| `rank-climb` | rows 4 and 5 swap (FLIP: measure, swap DOM, transform from old to new) and rank numbers swap | 200 ms after click | 240 ms `--spring-snap` | instant |
| `pts-count` | 847 → 871 | with `rank-climb` | 500 ms, ease-out cubic | final |
| `status-swap` | chips fade out, status line fades in | after `vote-fly` | 140 ms | instant |
| `dusk` / `dawn` | the registered colour tokens on `html` (3.1), the phone's ring | `html[data-sky]` changes | 700 ms `--ease` (colour; not a tap) | instant |
| `ready-turn` | countdown lifts (translateY 0 → -12pt, fade, 240 ms); `ready.` lands from scale .4 and 30% lower | step 5 | scale `--spring-ready` 800 ms, position `--spring-object`, fade 200 ms, 260 ms late | `ready.` shown |
| `cta-ring` | one ring leaves Make my reel: opacity .75 → 0, scaleX 1 → 1.06, scaleY 1 → 1.45 | step 5 | 2.2 s `--ease`, once | none |
| `ghost-press` | a button inside the phone does `press` by itself | steps 5 | 80 ms down, snap up | none |
| `wheel-hop` | wheel list translateY one row per hop; the bullet dot hops (up 0.52em, lands squashed a third, round again) | step 5, 4 hops 260 ms apart | list `--spring-snap`; dot 200 ms in the air `--ease` | list shows recap centred |
| `poster-fade` | wallpaper cross-fade | each hop | 240 ms `--ease` | last poster |
| `making-hop` | `putting it together.` stop: `dot-hop`, one cycle | step 6 | 1.5 s | words shown 600 ms |
| `reel-cut` | making screen opacity 1 → 0 over the playing video | after `making-hop` | 140 ms | cut |
| `flick` | your reel translateY 0 → -100%; friend's 100% → 0 | step 7 | `--spring-snap` 380 ms | cut |
| `heart-pop` | heart scale 0 → 1.2 → 1 then opacity → 0 | step 7, 1200 ms | `--spring-object` in, 240 ms out | count changes only |
| `tile-lift` | reel tile translateY -2, poster scale 1.03 inside its frame | hover (fine pointer) | 240 ms `--ease` | none |
| `faq-open` | details content height, plus turns 45° | toggle | 240 ms `--ease` / `--spring-snap` | instant |
| `sun-rise` | the close's stop: translateY .8em → 0, scale .6 → 1 | `#turn` half on screen, once | `--spring-object` | in place |
| `count-tick` | close countdown, last digit each second (others as they change) | every second while visible | 120 ms `--ease` | numbers change, no roll |
| `footer-wink` | footer wink, as `logo-wink` | lockup half on screen, once | 180 ms | none |
| `nav-cta` | nav CTA in/out | hero/close CTA leave/enter view | 140 ms `--ease` | instant |

Nothing else moves. No reveal-on-scroll for sections, no parallax, no smooth-scroll library, no scroll hijacking.
Videos are the only thing that runs past 5 s; each has its pause control.

### 8.2 The step controller (`site.js`)

One file, deferred, about 350 lines, no library. In order:

1. `document.documentElement.classList.add('js')`; `const STORE = 'beta';` (section 9); `reduced =
   matchMedia('(prefers-reduced-motion: reduce)')`.
2. **Pin.** `const pinQ = matchMedia('(min-width: 900px) and (min-height: 640px)')`. `pin(on)` moves each
   `.step .screen` into `#shell .phone__glass` (or back into its own step's `.device .phone__glass`) and toggles
   `html.pinned`. Runs on load and on `pinQ` change. After a move, the active step's screen is set to its end state.
3. **Steps.** One IntersectionObserver on `.step` with `rootMargin: "-50% 0px -50% 0px"` (pinned) sets the active
   step. In paired/stacked, one IntersectionObserver on `.device-card` (threshold 0.5) plays that card's screen.
   Both call `show(screen)`.
4. **Sky.** One IntersectionObserver on every `[data-sky]` element (steps and sections) with `rootMargin: "-50% 0px
   -50% 0px"`: whichever crosses the middle writes its value to `html.dataset.sky`. CSS does the rest.
5. **Screens.** Each screen type has a script: a list of `[delayMs, fn]` built from small helpers: `addClass(el, c)`,
   `countUp(el, to, ms)`, `roll(el, text)`, `flip(rowA, rowB)`. `show(screen)`:
   - if this screen already played, or `reduced.matches`: add `.is-end` (CSS puts every part in its end pose) and
     stop;
   - else mark `data-played`, run the script with `setTimeout`s kept on the screen;
   - the screen that loses focus (`hide(screen)`) clears its timers and gets `.is-end`, so a fast scroll never leaves
     a half-played state, and scrolling back shows end states, never a rewind.
   - Pinned only: the shell shows one screen at a time (`.is-on`), `screen-swap` between them.
6. **Video.** Every `<video>` has its `src` in the HTML with `preload="none"` (nothing downloads until it plays) and
   `controls`, which `site.js` removes at start. `play(video)` calls `play()` and on a rejected promise shows the
   screen's play glyph. Only one video plays at a time. Track videos pause when their step stops being active
   (pinned) or their card goes under 25% visible (stacked); tile videos the same.
7. **Vote toy.** Chip click → `chip-select` → `vote-fly` → `flip` rows 4/5 → `countUp(847 → 871)` → status line →
   update the Board's `aria-label` → `data-voted` on the toy. Under RM all at once.
8. **Board ticks.** Only while step 4 is active and not voted, four ticks, values from a fixed list
   (`[[1,+3],[3,+2],[2,+5],[1,+1]]`), so the end state is known: 935 / 907 / 886.
9. **Nav.** IntersectionObserver on `#hero-cta` and `#close-cta` toggles `html.cta-in-view`; on the top sentinel
   toggles `html.scrolled`.
10. **Close countdown.** Seconds since midnight in New York from
    `Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', hour12:false, hour:'2-digit', minute:'2-digit',
    second:'2-digit'}).formatToParts(new Date())` (hour `% 24`). Before 75600 s: `Today's Board is final in` and
    `75600 - s`; else `Tomorrow's three come in` and `86400 - s`. `setTimeout` aimed at the next whole second; stops
    while `#turn` is off screen.
11. **Tiles.** One handler on `#reels`: plays the tapped tile with sound, stops the others.

No `scroll` listeners, no `setAttribute('style')` (CSP); positions go through `el.style.transform` and CSS classes.

### 8.3 Reduced motion, no JS, slow devices

- **Reduced motion:** the global rule from `research-seo.md` 11.2; every screen shows its end state when it comes on
  (swaps fade 140 ms); no autoplay (posters with the play glyph; a tap plays); the sky flips without a fade; the vote
  toy completes instantly; the countdown changes without rolling.
- **No JS:** paired/stacked layout at every width (the `pinned` class is never added), each step with its own end-state
  screen; all text there; FAQ works (`<details>`); CTA links work (`/get` is a server redirect); every video shows its
  poster with the browser's own controls (`controls` is in the markup; only `site.js` removes it).
- **Save-Data** (`navigator.connection?.saveData`): treated like reduced motion for video.

---

## 9. CTA: beta today, App Store later

- Every CTA is `<a href="/get">`. `vercel.json`: `{ "source": "/get", "destination":
  "https://testflight.apple.com/join/jk2trFs6", "permanent": false }`.
- Markup holds both versions: `<span class="cta-beta">Join the beta on TestFlight</span>` and `<img
  class="cta-store" src="/img/app-store-badge.svg" alt="Download on the App Store">` (badge file added on launch day,
  Apple's artwork unaltered, 48 tall, not inside an orange pill). CSS: `html:not([data-store="appstore"]) .cta-store,
  html[data-store="appstore"] .cta-beta { display:none }`; microcopy has the same two spans
  (`Free. iPhone only. Opens Apple's TestFlight app first.` / `Free. iPhone only.`).
- **The one constant:** `const STORE = 'beta'` at the top of `site.js` (sets `html.dataset.store`). Launch day: set it
  to `'appstore'`, point `/get` at the App Store campaign link, add the Smart App Banner meta and the JSON-LD
  `downloadUrl`/`installUrl`/`sameAs` (`research-seo.md` 7). The nav's short label `Join the beta` becomes `Get the app`.
- FAQ 9 has two versions the same way (`On your iPhone, tap Download on the App Store.` at launch).

---

## 10. Light and dark

| Part | Light scheme | Dark scheme |
|---|---|---|
| Day (hero → step 4, close, footer) | cream #FAF8F5, ink words | warm dark surface #211C19, cream words |
| Night (step 5 → questions) | ink #14110F, cream words | ink #14110F, cream words |
| The turn | cream → ink, the whole page, 700 ms | #211C19 → #14110F, quieter; the phone's change to its always-dark screens carries it |
| Phone bezel ring | #CFC7BC + soft shadow by day, #3A332E at night | #3A332E always |
| Home and Board screens | light set | dark set |
| Lock, style, making, reels | dark set | dark set |
| QR tile | #FAF8F5 | #FAF8F5 (scannable) |
| Orange words | #B8430A by day, #FF6A13 at night | #FF6A13 |
| Shadow | under the empty shot cards and the phone, by day only | none |

`<meta name="theme-color">` is updated by `site.js` with the sky (`#FAF8F5`/`#14110F`, or `#211C19`/`#14110F` in dark
mode) so Safari's bars turn with the page. No theme toggle on the page.

---

## 11. The other pages

Same `<head>` pattern and footer as the home page; `data-sky="day"` on `<html>` (they follow the system scheme;
in dark mode they use the app's dark set, bg #14110F, not the home page's #211C19). Nav: lockup left, `Join the beta`
right (always shown: there is no other orange button on these pages), no links. No day track, no phone.

**Layout.** Reading column 680 max (columns 3–10 at 1440), 128 top. Title in Nunito Black lowercase with the orange
stop (`display-m`), exactly as the docs' own headings: `privacy policy.`, `terms of use.`, `support.`, `credits.`
Then 12, `Last updated 10 December 2026.` (`caption`, `--muted`, the date from the doc). 48. Sections: h2 in PJS 800
28/34 in the doc's own lowercase (`the short version`, `what we collect`, ...), 48 above each, 16 under; body 17/26;
lists with 8 between items; links in `--accent-text` underlined. At ≥1200 a sticky "On this page" list sits in columns
11–12 (`label` heading `ON THIS PAGE`, links in `subhead` `--muted`, the current one `--text`, via
IntersectionObserver). Each h2 has an `id` and a link icon on hover for sharing a section.

- **/privacy**: `docs/legal/privacy.md`, word for word, from the final committed file. Plus one section at the end,
  Konrad's wording to confirm: `## this website` / `rushes.day is a static website hosted by Vercel. It sets no cookies and runs no analytics or third-party scripts. Vercel keeps short technical logs, such as IP addresses, to run the service.`
  (Change the app's text with it if it goes into `privacy.md`: `lib/legal.test.ts`.)
- **/terms**: `docs/legal/terms.md`, word for word, once its uncommitted "Apple is not a sponsor" edit is committed.
- **/support**: title `support.`; lede `Write to konrad@konradfischer.com with what happened and which iPhone you're on.`
  Sections (h2 / text):
  - `join the beta` — `On your iPhone, open rushes.day/get. It installs Apple's TestFlight app, then RUSHES. A beta build lasts 90 days; TestFlight offers the next one.`
  - `signing in` — `Sign in with Apple or Google, then pick a username. It's your name on the Board and how friends find you. RUSHES is for people 13 and older.`
  - `the daily three` — `New shots at midnight, New York time. One photo per shot, taken that day, with no faces. You can swap a photo up to three times before 9 PM New York time.`
  - `your reel` — `Ready at 9 PM New York time, or tap Make it early. On a busy day a reel can slip to the next day.`
  - `notifications` — `A nudge at 9 AM with today's three, and one at 9 PM when the results are in. Turn them off in your profile.`
  - `report and block` — `Every reel, comment and profile has Report and Block, and every photo in the daily three has Report. Reports are looked at within 24 hours.`
  - `delete your account` — `In the app, go to Profile, then Delete account. It asks twice, then removes everything, and it can't be undone. You can also email konrad@konradfischer.com to have it deleted.`
- **/credits**: title `credits.`; sections:
  - `music` — the four Kevin MacLeod blocks from `mobile/assets/previews/CREDITS.md`, word for word, each in its own
    block, then `The tracks are shortened and faded.` and `"Morning Mood" from Peer Gynt Suite No. 1 by Edvard Grieg, played by the Musopen Symphony, public domain.`
  - `voices` — `The voices in the sample reels are synthetic, made with Kokoro-82M by hexgrad (Apache 2.0).`
  - `fonts` — `Nunito and Plus Jakarta Sans, under the SIL Open Font License 1.1.` with links to `/fonts/Nunito-OFL.txt`
    and `/fonts/PlusJakartaSans-OFL.txt`.
  - `pictures` — `The photos and reels on this site are samples made by AI. No real people, places or brands.`
  - `trademarks` — `Apple, iPhone and TestFlight are trademarks of Apple Inc.`
- **404**: one screen, centred: `nothing here.` (Nunito Black `display-m`, the stop does `judging-hop` once), 24,
  `.btn-quiet` `Back to RUSHES` → `/`. `noindex`.

Cross-document view transitions (`@view-transition { navigation: auto; }`) with a 240 ms root cross-fade: a
progressive extra between pages.

---

## 12. Head, SEO, structured data

Exactly `research-seo.md` sections 1–10 and 12 (title, description, canonical, theme-color, preloads, icons, OG,
JSON-LD `@graph`, robots, sitemap, `vercel.json` with its CSP and headers), with these concept-specific points:

- **H1:** `Three shots. Every day.` **H2s** in page order: The same three shots for everyone. / An AI judge scores
  every photo. / Shoot all three before 9. / Vote on today's photos. / At 9, pick a style. / Your day, cut into a
  reel. / See your friends' days. / Your reels, saved on your profile. / You choose where your reel is made. /
  Questions about RUSHES. / your turn.
- The keyword lede ("A daily photo challenge for you and your friends...") is the first sentence after the H1.
- `FAQPage` JSON-LD: the 10 or 11 questions in 5.11, word for word.
- `MobileApplication.screenshot`: until Konrad clears the App Store screenshots, use three PNG renders of this page's
  own phone (lock, step 3 Home, Board) made with a headless screenshot of `#shell` at 2x; swap in the store
  screenshots later.
- Inside the phone, the `.screen` art is `aria-hidden="true"` under a `role="img"` with the labels above, so screen
  readers hear one sentence per screen and crawlers still get the real headings and paragraphs from the steps.

---

## 13. Accessibility checklist (beyond research-seo 11)

- Focus ring `3px solid var(--focus)`, offset 3, visible on chips, tiles, FAQ summaries, video buttons.
- Every phone-side control (sound, pause, play) is a real `<button>` with a name, 44 x 44 CSS px at least (the glass
  circle can be smaller at small phone scales; the hit area is not).
- The vote result is announced (`role="status"`).
- Text sizes in `rem`; nothing overflows at 320 px or at 200% zoom (the stacked mode covers both).
- The page never relies on the sky colour alone: every step has its time label.

---

## 14. What makes it fun

1. **It opens on a notification.** The page loads, the lock screen ticks to 9:00 and "today's three." arrives. You
   know the ritual before you read a word.
2. **Your three come back in the reel.** The slushie scored at 12:31 is the "lunch" shot in the 9:04 PM reel. Watching
   it click is the whole pitch, shown instead of said.
3. **You get to vote.** One tap on "love it" and you climb from 5th to 4th. Ten seconds and you understand the Board.
4. **Night falls on the page.** The cream turns to ink at 9 PM, the countdown becomes "ready.", the wheel hops to recap.
   It's the app's own best moment, at the moment it happens in the app.
5. **The dot behaves like the app's dot.** It hops while the judge thinks, while the reel is made, rides the style
   wheel, rises like a sun at the close, and the logo winks at you twice.
6. **Six reels you can actually hear,** one tap each, in a grid that is just the app's profile.
7. **It ends on a real clock.** "Today's Board is final in 06:12:40." The page's day is over; yours isn't.

---

## 15. Risks and open points

**For Konrad to decide**
1. **Preview audio hasn't been listened to.** The page plays it on a tap (reel step, tiles). Listen to all six first.
   The roast and robot-voice previews use stand-in voices (CREDITS.md); the page never says "this is the voice you
   get", but he may prefer those two tiles music-only or left out.
2. **The judge's lines, scores and usernames are invented samples** (`red on top. blue is losing.`, 342, lazy.otter,
   night.owl...). Disclosed once in the footer ("samples made by AI") and on /credits. His call whether that's enough.
3. **FAQ 11** naming BeReal and 1 Second Everyday (research-seo 15.2).
4. **Site privacy paragraph** wording (11).
5. **"Pick once in your profile"** (5.10) needs a look in the app.

**Build risks**
6. **Size of the build.** Six hand-built phone screens (lock, Home x4 states, Board, Style, making, two reels) is the
   bulk: roughly 1.5 to 2 days for one developer, versus half a day for a page of screenshots. The payoff is that
   every screen can move and stays sharp, and no uncleared screenshot is shown. A cheaper fallback for the Board and
   Friends steps exists (`screens/board.png`, `screens/friends.png` in a static phone) if time runs short, at the cost
   of the vote toy and of the "where you wait" thread.
7. **Length.** The track is about 6.7 screens on desktop and 8 on a phone. Each step has one line and one change, so
   it reads fast, but it's the longest of the three concepts. If it drags in testing, cut step 7 (friends) into the
   reels section first, then merge steps 2 and 3.
8. **Scroll speed vs scripts.** Long step scripts (step 3 is ~6 s) get skipped by fast scrollers. That is fine by
   design (end states), but test that a normal reading pace sees each step's change finish: if not, shorten
   `judging-hop` before anything else.
9. **Dark mode turn is quiet** (#211C19 → #14110F). Accepted: those visitors already live at night; the time labels
   and the phone carry it.
10. **Safari:** registered-property transitions repaint the page for 700 ms at the turn; `backdrop-filter` on the nav
    and inside the phone; Low Power Mode refuses autoplay (handled). Profile on an iPhone before shipping.
11. **Content truth drift.** The page states app facts (9 PM New York, 400/500/100 points, three swaps, iOS 26 for the
    on-phone makers, 14+ day profile not claimed). If any changes in the app, the steps and FAQ change with it.
12. **Skill vs DESIGN.md.** The taste skill bans caps labels and wants pinned sections under two screens; DESIGN.md
    (caps labels for THING / PLACE / MOMENT and times) and this concept's one long day win. Its other rules are kept:
    one section idea per screen, one hero entrance, no reveal-on-scroll, no captions under pictures (credits in one
    footer line), pause controls on anything over 5 s, equal edges, hover answers on every control.

---

## 16. Licensing row (add to `docs/licensing/assets.md` before building, per CLAUDE.md)

`rushes.day landing site, concept B, 2026-12-10 | site/ (Vercel) | serves Nunito and Plus Jakarta Sans (OFL, licence
files beside them); the six style previews (Kevin MacLeod CC BY 4.0 with the four credit lines on /credits, Grieg
public domain, Kokoro-82M Apache-2.0 synthetic voices, AI-made stills) and eight stills cut from them; the app icon,
logo and wordmark (ours); hand-drawn UI glyphs (ours); a QR code (ours); Apple's names (TestFlight, iPhone) with the
trademark line; no App Store screenshot, no SF Symbol, no stock picture, no real person or brand; "TikTok" appears
nowhere (the style is "Robot voice", file robot.mp4) | ok once Konrad has listened to the preview audio`
