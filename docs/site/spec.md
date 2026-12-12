# rushes.day: the build spec

The one document to build the site from. Written 2026-12-10 from the three concepts (`concept-a-type.md`,
`concept-b-day.md`, `concept-c-product.md`), the judges' notes and the research files (`research-app.md`,
`research-seo.md`, `research-inspiration.md`, `research-niche.md`). Where this file and a concept disagree, this file
wins. Where this file and the app disagree on a fact, the app wins (`mobile/src/theme.ts`, `mobile/DESIGN.md`,
`docs/legal/*.md`).

Static HTML, one CSS file, two small JS modules, no framework, no build step on Vercel. A local Node script makes the
four text pages from Markdown, and its output is committed.

Domain: **rushes.day** (registered, ACTIVE in whois on 2026-12-10, no nameservers or A record yet). Nothing is deployed
by this spec. Section 15 lists what must happen before it goes live.

---

## 0. Verdict

**Concept A wins** on the judges' combined view (A 7.0, C 6.5, B 5.3). A brings type as the hero, the orange dot as a
real full stop, a calm one-idea-per-screen rhythm, a strong close ("see you at 9."), the legal pages' "On this page"
list, the support and credits copy and the launch switch.

**What came from C:** the Skip to 9 PM, then **ready.**, then Post act, where the button turns into the dot and lands
as the full stop of a POSTED stamp (no sparks). Also the nudge, where a ring fills and "2 of 6 done" becomes "3 of 6
done", the surprise me. wink, and `day.mjs` with a `node --test` check. The friends list data, Web Share for Invite,
the honesty lines, the icon paths and the phone frame came from C too.

**What came from B:** the payoff thread, where a slushie is judged in `#judge` and comes back in the reel in `#reel`
("Spot the slushie."). Also the static fallback sentence for the clock, the frame-cutting commands (re-checked) and
the plain rule that `style.png` stays out.

**Judges' problems and their fixes:**

| Problem raised | Fix in this spec |
|---|---|
| A's hero leaves the right half of a 1440 screen empty | A phone frame showing Home, and a QR code beside the button (4.1) |
| A's `min-height: 100svh` on every section makes the page long and padded | Sections are as tall as their content. Padding is `--pad-section` (80 to 128) |
| A fixed "traveller" dot follows the scroll. It is busy, and lags during iOS momentum scrolling | Nothing flies while you scroll. The dot flies twice: at load (logo to H1) and on Post, both positioned inside their own section. While scrolling, the stop of the section you are reading turns orange (a 140 ms colour swap) |
| A's live "today's three" is a hand-copied list, so it drifts from the server's list (Studio edits it) | One static example day, labelled "An example day" (4.2) |
| Three counts on one screen (nav clock, reel clock, day line) | One countdown on the page, in `#reel`. The nav clock and the day line are cut |
| A's vote toy "climb to 1st" gets the Board wrong (your own ratings don't rank you) | The toy shows the real reward for voting: the voting bonus, up to 100 on each of your photos (4.4) |
| C's toy buttons are orange | Only "Join the beta" buttons are orange. Toy buttons are grey or quiet. Selected states may be orange (lit stars, the dot) |
| C's hold-and-slide voting calls `preventDefault` and traps the page scroll | Stars are tap-first buttons. Sliding works too, with `touch-action: none` on the 64 px star row only |
| C's sparks, CSS `zoom`, `display: contents`, View Transitions, the `#where` diagram | All cut |
| B's pinned phone, moving DOM nodes, 700 ms page-colour fade, lock-screen pastiche and length | All cut. Day turns to night as a hard cut at `#reel` |
| `style.png` shows a tester-only switch and the forbidden voice name | Not used anywhere |
| B said recap frames 62–63 are free of captions. They are not (the caption "four hours for one kickflip" is there) | Every frame in 11.3 was checked by eye on 2026-12-10 |
| The research preloads Nunito, but the first screen has no Nunito | Preload Plus Jakarta Sans 800 and 700 |
| Claims the app can't back: "20-second reel", "every day saved", "enter to vote" | "about 20 seconds", "Your reels on your profile", "Vote on today's photos" |

**Size:** nine sections and a footer. Targets: at most 10 phone screens (390 x 844) and 9 desktop screens (1440 x 900)
with the FAQ closed.

---

## 1. Files

```
site/
  index.html                      the landing page
  privacy.html                    made by _src/pages.mjs from docs/legal/privacy.md
  terms.html                      made by _src/pages.mjs from docs/legal/terms.md
  support.html                    made by _src/pages.mjs from _src/support.md
  credits.html                    made by _src/pages.mjs from _src/credits.md
  404.html                        by hand (Vercel serves it with status 404)
  css/style.css                   the only stylesheet
  js/site.js                      <script type="module">, imports ./day.mjs
  js/day.mjs                      pure New York time maths, no DOM
  fonts/nunito-black.woff2        Latin subset, ~13.8 KB
  fonts/jakarta-800.woff2         ~9.8 KB
  fonts/jakarta-700.woff2         ~10.0 KB
  fonts/jakarta-600.woff2         ~10.0 KB
  fonts/Nunito-OFL.txt            copied from mobile/assets/fonts
  fonts/PlusJakartaSans-OFL.txt   copied from mobile/assets/fonts
  img/rushes-home-daily-three-400.avif    400 x 866   (from screens/home.png 1170 x 2532)
  img/rushes-home-daily-three-400.webp
  img/rushes-home-daily-three-800.avif    800 x 1731
  img/rushes-home-daily-three-800.webp
  img/rushes-home-daily-three-800.png     JSON-LD only
  img/rushes-board-photo-contest-{400,800}.{avif,webp}   from screens/board.png
  img/rushes-board-photo-contest-800.png  JSON-LD only
  img/rushes-profile-your-reels-{400,800}.{avif,webp}    from screens/profile.png
  img/rushes-reel-of-your-day-800.png     JSON-LD only, from screens/reel.png
  img/judge-something-red-{400,540}.{avif,webp}   4:5, 540 x 675 source (slushie)
  img/vote-something-red-{400,540}.{avif,webp}    4:5 (hot dog)
  img/vote-a-window-{400,540}.{avif,webp}         4:5 (rain on a bus window)
  img/vote-your-3-pm-{400,540}.{avif,webp}        4:5 (sneakers on a skateboard)
  img/get-qr.svg                  QR for https://rushes.day/get, error correction H
  video/nature.mp4  video/nature.webp     540 x 960, 8 s, copied as is; poster cwebp -q 75
  video/roast.mp4   video/roast.webp
  video/robot.mp4   video/robot.webp      from tiktokvoice.mp4 / tiktokvoice.jpg (renamed)
  video/recap.mp4   video/recap.webp
  video/story.mp4   video/story.webp
  video/oneline.mp4 video/oneline.webp
  og.png                          1200 x 630, < 300 KB
  favicon.ico                     32 x 32
  icon.svg                        the logo, the wink cream in dark tabs
  apple-touch-icon.png            180 x 180
  icon-192.png                    192 x 192
  icon-512.png                    512 x 512 (also maskable)
  site.webmanifest
  robots.txt
  sitemap.xml
  vercel.json
  .vercelignore                   one line: _src
  _src/                           never deployed
    pages.mjs                     Markdown to the four text pages; --check fails if they are stale
    page.html                     the template for those four pages
    support.md                    the support page's words
    credits.md                    the credits page's words
    day.test.mjs                  node --test check of js/day.mjs
    og.html                       the share image, shot at 1200 x 630
    assets.sh                     every command in section 11, in order
```

No other files. No libraries, no icon font, no analytics, no cookies, no service worker.

**Vercel project:** Root Directory `site`, Framework Preset "Other", no build command, no output directory override.

---

## 2. Tokens (`css/style.css`, top)

Copied from `mobile/src/theme.ts`. The site adds spacing steps 48 to 128, the glass, the focus colour and the
section padding.

```css
:root {
  color-scheme: light dark;

  /* colour: light (the app's light set) */
  --bg: #FAF8F5;
  --surface: #FFFFFF;
  --fill: #EFECE7;                 /* grey pills, chips, unlit tracks */
  --text: #14110F;
  --muted: #6B635A;
  --line: rgba(20, 17, 15, 0.10);  /* hairlines */
  --accent: #FF6A13;               /* fills only: the dot, the main button, selected states */
  --on-accent: #14110F;            /* words on orange: ink, never white */
  --accent-text: #B8430A;          /* orange words on light (5.15:1) */
  --red: #C62828;
  --shadow: 0 8px 32px rgba(20, 17, 15, 0.08);
  --glass: rgba(250, 248, 245, 0.72);
  --glass-edge: rgba(20, 17, 15, 0.08);
  --focus: #B8430A;
  --ring-unlit: rgba(20, 17, 15, 0.35);
  --phone-ring: 0 0 0 3px #CFC7BC, 0 40px 90px rgba(20, 17, 15, 0.16);

  /* fixed colours, both modes */
  --ink: #14110F;
  --cream: #F6EFE4;
  --bezel: #0B0908;
  --edge-cream: rgba(246, 239, 228, 0.32);
  --video-glass: rgba(20, 17, 15, 0.65);   /* the app's Glass tint: videoChrome.bg at A6 */

  /* space (the app's 4..32, then the site's) */
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s5: 24px; --s6: 32px;
  --s7: 48px; --s8: 64px; --s9: 96px; --s10: 128px;
  --side: 20px;                                   /* the app's side margin; 32 at >= 768, 48 at >= 1024 */
  --pad-section: clamp(5rem, 3.75rem + 4.76vw, 8rem);   /* 80 at 390, 97 at 768, 128 at 1440 */

  /* radius and controls */
  --r-poster: 8px; --r-tile: 12px; --r-card: 24px; --r-pill: 999px;
  --h-main: 56px; --h-pill: 48px; --h-chip: 36px; --h-hit: 44px;

  /* motion */
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-fly: cubic-bezier(0.45, 0, 0.2, 1);
  --t-press: 80ms; --t-swap: 140ms; --t-screen: 240ms;
  --spring-snap: linear(0, .048, .155, .278, .414, .54, .651, .739, .815, .874, .918, .949, .972, .988, .998, 1.004, 1.007, 1.008, 1.008, 1.008, 1.007, 1.005, 1.004, 1.003, 1);      /* 380ms */
  --spring-object: linear(0, .071, .225, .419, .603, .769, .895, .987, 1.043, 1.073, 1.082, 1.077, 1.064, 1.049, 1.034, 1.02, 1.009, 1.002, .997, .994, .993, .994, .995, .996, 1);   /* 590ms */
  --spring-ready: linear(0, .123, .405, .71, .973, 1.139, 1.212, 1.209, 1.161, 1.095, 1.03, .984, .959, .952, .959, .973, .987, .999, 1.007, 1.01, 1.01, 1.007, 1.004, 1.001, 1);    /* 800ms */
}
@supports not (transition-timing-function: linear(0, 1)) {
  :root { --spring-snap: var(--ease); --spring-object: cubic-bezier(.34, 1.56, .64, 1); --spring-ready: cubic-bezier(.34, 1.56, .64, 1); }
}
@media (min-width: 768px)  { :root { --side: 32px; } }
@media (min-width: 1024px) { :root { --side: 48px; } }

/* dark: the system's dark mode, and every night section in both modes */
@media (prefers-color-scheme: dark) { :root { /* the block below */ } }
[data-ground="night"], .on-video {
  --bg: #14110F;
  --surface: #211C19;
  --fill: #2C2622;
  --text: #F6EFE4;
  --muted: #A69E94;
  --line: rgba(246, 239, 228, 0.14);
  --accent-text: #FF6A13;
  --red: #FF3B30;
  --shadow: none;
  --glass: rgba(20, 17, 15, 0.65);
  --glass-edge: rgba(246, 239, 228, 0.14);
  --focus: #FF6A13;
  --ring-unlit: rgba(246, 239, 228, 0.35);
  --phone-ring: 0 0 0 3px #3A332E;
}
[data-ground="night"] { background: var(--bg); color: var(--text); }
```

Write the dark block once as a selector list: `@media (prefers-color-scheme: dark) { :root, [data-ground="night"], .on-video { ... } }` plus the
plain `[data-ground="night"], .on-video { ... }` rule outside the media query. Don't copy the values twice by hand.

`html { background: var(--bg); color: var(--text); }`. `body { margin: 0; }`. `img, video { display: block;
max-width: 100%; height: auto; }`.

**Layout:** `.wrap { width: min(75rem, 100% - 2 * var(--side)); margin-inline: auto; }`. At 1440 the wrap runs from
x 120 to x 1320. At >= 1024, `.cols { display: grid; grid-template-columns: repeat(12, 1fr); column-gap: 24px; }`. At
1440 a column is 78 wide and column n starts at x = 120 + (n - 1) * 102. Below 1024 everything is one column.
Sections: `padding-block: var(--pad-section)`.

---

## 3. Type

Three faces, as in the app: Plus Jakarta Sans for headings, buttons and labels; the system font for reading; Nunito
Black for the app's lowercase sayings with the orange stop.

```css
@font-face { font-family: "Plus Jakarta Sans"; font-weight: 800; font-display: swap; src: url(/fonts/jakarta-800.woff2) format("woff2"); }
@font-face { font-family: "Plus Jakarta Sans"; font-weight: 700; font-display: swap; src: url(/fonts/jakarta-700.woff2) format("woff2"); }
@font-face { font-family: "Plus Jakarta Sans"; font-weight: 600; font-display: swap; src: url(/fonts/jakarta-600.woff2) format("woff2"); }
@font-face { font-family: "Nunito"; font-weight: 900; font-display: swap; src: url(/fonts/nunito-black.woff2) format("woff2"); }
@font-face { font-family: "Jakarta Fallback"; src: local("Arial Bold"), local("Arial-BoldMT"); size-adjust: 102.7%; ascent-override: 103.8%; descent-override: 22.2%; line-gap-override: 0%; }
@font-face { font-family: "Nunito Fallback";  src: local("Arial Bold"), local("Arial-BoldMT"); size-adjust: 102.4%; ascent-override: 101.1%; descent-override: 35.3%; line-gap-override: 0%; }

:root {
  --f-head: "Plus Jakarta Sans", "Jakarta Fallback", sans-serif;
  --f-say: "Nunito", "Nunito Fallback", sans-serif;
  --f-body: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
```

**The scale.** The phone end (390) uses the app's step ratio, about 1.2 (13, 15, 17, then 22/17, 28/22 and 34/28
average 1.2), on the app's 17 px body. The desktop end (1440) opens to 1.333 on an 18 px body. Each step is linear
between 390 and 1440 and fixed outside it. Line heights and tracking come from the app.

| token | 390 | 768 | 1024 | 1440 | `font-size` |
|---|---|---|---|---|---|
| `--step-0` body | 17 | 17.4 | 17.6 | 18 | `clamp(1.0625rem, 1.0393rem + 0.0952vw, 1.125rem)` |
| `--lede` | 17 | 18.1 | 18.8 | 20 | `clamp(1.0625rem, 0.9929rem + 0.2857vw, 1.25rem)` |
| `--step-1` | 20.4 | 21.7 | 22.6 | 24 | `clamp(1.275rem, 1.1914rem + 0.3429vw, 1.5rem)` |
| `--step-2` | 24.5 | 27.2 | 29.0 | 32 | `clamp(1.53rem, 1.3554rem + 0.7162vw, 2rem)` |
| `--step-3` | 29.4 | 34.2 | 37.4 | 42.7 | `clamp(1.8362rem, 1.5277rem + 1.2657vw, 2.6669rem)` |
| `--step-4` | 35.3 | 43.0 | 48.3 | 56.9 | `clamp(2.2031rem, 1.7008rem + 2.061vw, 3.5556rem)` |
| `--step-5` | 42.3 | 54.4 | 62.6 | 75.9 | `clamp(2.6437rem, 1.8649rem + 3.1952vw, 4.7406rem)` |
| `--step-6` | 50.8 | 68.9 | 81.2 | 101.1 | `clamp(3.1725rem, 2.0032rem + 4.7971vw, 6.3206rem)` |
| `--step-7` | 60.9 | 87.5 | 105.5 | 134.8 | `clamp(3.8069rem, 2.0906rem + 7.041vw, 8.4275rem)` |

Fixed sizes (the app's, at every width): caption 13/18, label 13/18 (PJS 600, +1px, caps), subhead 15/20, button
17/22 (PJS 700), card title 22/28 (PJS 700), legal h2 28/34 (PJS 800).

| class | face | size / line height | tracking | use |
|---|---|---|---|---|
| `.t-mega` | PJS 800 | `--step-6` / 1.0 | -0.035em | the H1 only |
| `.t-h2` | PJS 800 | `--step-4` / 1.05 | -0.03em | section headings, `text-wrap: balance` |
| `.t-sub` | PJS 700 | `--step-1` / 1.25 | -0.01em | the H1's second part |
| `.t-shot` | PJS 800 | `--step-4` / 1.1 | -0.03em | the example shot words in `#three` |
| `.t-say` | Nunito 900 | `--step-5` / 0.96 | -0.0156em | "pick a style.", legal H1s |
| `.t-say-xl` | Nunito 900 | `--step-7` / 0.96 | -0.0156em | "see you / at 9." |
| `.t-clock` | Nunito 900 | `--step-6` / 1.0 | 0 | the countdown and "ready." |
| `.t-wheel` | Nunito 900 | `--step-3` / 1.15 | -0.0156em | style names |
| `.t-lede` | system | `--lede` / 1.45 | 0 | paragraphs under headings, `max-width: 32em` |
| `.t-read` | system | `--step-0` / 1.55 | 0 | FAQ answers and legal text, `max-width: 40em` |
| `.t-label` | PJS 600 | 13 / 18 | 1px, `text-transform: uppercase` | THING, YOUR REEL IN |
| `.t-caption` | system | 13 / 18 | 0 | microcopy, small print |
| `.t-subhead` | system | 15 / 20 | 0 | rows' second lines |
| `.t-button` | PJS 700 | 17 / 22 | 0 | every button |

Measured widths (em of font size, real fonts served over HTTP on 2026-12-10), used for every fit below:
"Three shots." 5.618, "Every day." 4.816, "A daily photo challenge for iPhone." 16.46 (PJS 700, -0.01em),
"An AI judge scores" 8.43, "Vote on today's" 7.326, "Your day, cut" 6.023, "nature documentary." 9.766 (Nunito),
"see you" 3.514, "see you tomorrow." 8.713, a Nunito digit 0.585, "Join the beta on TestFlight" 12.499 (PJS 700).
So the H1 is 568 wide at 1440 (the 7-column text block is 690), 285 at 390 (the wrap is 350). The sub is 336 at 390
(one line). The button label is 212 at 17 px. "nature documentary." is 287 at 390 and 417 at 1440.

Headings are sentence case, as on the App Store slides. Sayings (Nunito) are lowercase and end in a stop. Nothing is
set in caps except `.t-label`, the POSTED stamp and the shot kinds.

### 3.1 The stop

The orange dot is drawn over a real ".", so copy, search and screen readers get a normal full stop.

```html
<span class="stop" data-dot><span class="sr">.</span></span>
```

```css
.stop { display: inline-block; position: relative; width: 0.272em; }
.stop::before {
  content: ""; display: inline-block; vertical-align: baseline;
  width: 0.195em; height: 0.195em; margin: 0 0.039em -0.006em 0.038em; border-radius: 50%;
  background: var(--stop, currentColor); transform-origin: 50% 100%;
  transition: background-color var(--t-swap) var(--ease);
}
.stop.is-now, html:not(.js) .stop[data-dot] { --stop: var(--accent); }
.stop.always { --stop: var(--accent); }                /* stops that are always the dot (stamp, ready.) */
.stop.land::before { animation: land 380ms var(--spring-snap); }
@keyframes land { from { transform: scale(1.25, 0.75); } }
@media (forced-colors: active) { .stop::before { background: CanvasText; } }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
```

The H1's stop (on every page) waits for the dot to arrive. It stays the text colour for the first 940 ms, by CSS
alone, so it turns orange on time with or without JS:

```css
h1 .stop[data-dot]::before { animation: hold-ink 940ms; }
@keyframes hold-ink { from, to { background-color: var(--text); } }
```

`.land` must not be added to the H1's stop before 940 ms, because it would replace `hold-ink`. JS adds it when the
flyer lands.

An empty inline-block sits with its bottom margin edge on the baseline, so the circle sits on the baseline at every
size, with no measuring. Stops with `data-dot` are "section stops". One of them is orange at a time (5.3). Without
JS all of them are orange.

### 3.2 Dot hop (the app's `dot-hop`, used by "judging.")

```css
@keyframes dot-hop {
  0%   { transform: translateY(0) scale(1, 1);           animation-timing-function: cubic-bezier(.3, .6, .4, 1); }
  8%   { transform: translateY(0) scale(1.25, .7);       animation-timing-function: cubic-bezier(.2, .7, .3, 1); }
  30%  { transform: translateY(-.62em) scale(.9, 1.12);  animation-timing-function: cubic-bezier(.7, 0, .8, .4); }
  50%  { transform: translateY(0) scale(1.3, .65);       animation-timing-function: cubic-bezier(.22, 1, .36, 1); }
  58%, 100% { transform: translateY(0) scale(1, 1); }
}
.stop.hop::before { animation: dot-hop 1.5s 1; }
```

---

## 4. The landing page, in order

The day sections (`#top` to `#board`) have the page ground: cream in light mode, ink in dark mode. Every section
from `#reel` on is `data-ground="night"`: ink in both modes. In light mode the change is a hard cut at `#reel`'s top
edge, with no fade.

Each section is `<section id aria-labelledby>` with one `h2` (`#top` holds the `h1`). Phone layouts are for 390 x 844,
tablet for 768 x 1024 and desktop for 1440 x 900. 1024 uses the desktop grid at the sizes from section 3.

### 4.0 Shared pieces

**Buttons.** Each kind looks one way everywhere.

| class | look | size |
|---|---|---|
| `.btn-main` | `--accent` fill, `--on-accent` words, `.t-button`, radius pill. Only for "Join the beta on TestFlight" | 56 tall, padding 0 28 (268 wide with the label) |
| `.btn-main.small` | the same, in the glass pill | 48 tall, padding 0 22 |
| `.btn-grey` | `--fill` fill, `--text` words, `.t-button`, radius pill | 48 tall, padding 0 22 |
| `.btn-quiet` | no fill, `--accent-text` words, PJS 700 15/20 | 44 tall, padding 0 8 |
| `.chip` | `--fill`, `--text` words, PJS 700 15/20, radius pill, a `::after` at inset -4px for a 44 hit area | 36 tall, padding 0 16 |
| `.glass-btn` | round, `--video-glass` with `backdrop-filter: blur(20px) saturate(1.6)`, cream 2 px stroke icon 20 px | 48 x 48 |

Press: `:active { transform: scale(.96) }` over 80 ms `--ease`, released on `--spring-snap`. Disabled: `--muted` words,
no press.

**Phone frame** (from `docs/app-store/screenshots/screenshots.html`, 1047 x 2228 per 1170 x 2532 screen):

```css
.phone { --pw: 300px; width: var(--pw); aspect-ratio: 1047 / 2228; padding: calc(var(--pw) * .0153);
  border-radius: calc(var(--pw) * .152); background: var(--bezel); box-shadow: var(--phone-ring); box-sizing: border-box; }
.phone > picture img, .phone > video { width: 100%; height: 100%; object-fit: cover;
  border-radius: calc(var(--pw) * .1366); }        /* 143 of 1047 */
```

Sizes per use are set by class (`.phone.hero`, `.phone.reel`, ...) in media queries. Never with `style=""`, which the
CSP blocks. Height = width x 2.128: 320 to 681, 300 to 638, 280 to 596, 260 to 553. No device mockup images and no
tilted phones.

**Photo card** (`#judge`, `#board`): radius 24, `overflow: hidden`, the photo `object-fit: cover` at 4:5, `.on-video`
on the card so every word on it uses the dark set. Two shades for legibility, both photo scrims (the app's card shade),
not decoration: top `linear-gradient(to bottom, rgba(20,17,15,.55), rgba(20,17,15,0) 35%)`, and on the judge card
bottom `linear-gradient(to top, rgba(20,17,15,.72), rgba(20,17,15,0) 55%)`. Inside, 20 px padding. Top: the shot kind
(`.t-label`, cream) over the shot words (PJS 700 22/28, cream). `--shadow` under the card (light mode only).

**Picture markup** (all images):

```html
<picture>
  <source type="image/avif" srcset="/img/NAME-400.avif 400w, /img/NAME-800.avif 800w" sizes="SIZES">
  <img src="/img/NAME-800.webp" srcset="/img/NAME-400.webp 400w, /img/NAME-800.webp 800w" sizes="SIZES"
       width="W" height="H" loading="lazy" decoding="async" alt="ALT">
</picture>
```

Stills use 400w and 540w (their source is 540 wide; never upscale). Width and height are the file's own (1170 x 2532
for screens, 540 x 675 for stills), so the box is reserved before the file arrives.

### 4.1 `#top`: the hero (day)

**Copy:**

- H1, one element on two visual parts: **Three shots. Every day.** / **A daily photo challenge for iPhone.**
  ```html
  <h1><span class="t-mega"><span class="l">Three shots.</span> <span class="l">Every day<span class="stop" data-dot><span class="sr">.</span></span></span></span>
      <span class="t-sub">A daily photo challenge for iPhone.</span></h1>
  ```
  Only the second stop is the dot, as on App Store slide 1. The first "." is plain text.
- Lede (`.t-lede`, `--muted`): **Shoot the same three things as everyone else, see how they score on the Board, and
  get your day back as a reel every night.**
- Button (`<a class="btn-main" href="/get">`, desktop and tablet only): **Join the beta on TestFlight**
- Microcopy (`.t-caption`, `--muted`): **Free. iPhone only. Opens in Apple's TestFlight app.**
- QR (>= 1024 and `pointer: fine`): the tile with `img/get-qr.svg` and **Scan with your iPhone camera.**
- Phone frame showing `rushes-home-daily-three`. Alt: **"The RUSHES Home screen: today's three shots, a thing, a
  place and a moment, each with a photo and its points, and the time left until your reel."**

**Desktop 1440:** nav 72 tall, then the section with padding 64 top and 96 bottom. `.cols`, `align-items: center`.
- Text block in columns 1 to 7 (x 120 to 810): the H1 (two lines of 101), 12 down the sub (24), 24 down the lede (20,
  two lines), 40 down the CTA row.
- CTA row: the button (268 x 56), 24 gap, then the QR tile: `--cream` square 112 x 112, radius 12, padding 8, holding
  the 96 x 96 code, tile top level with the button top. 12 to the right of it, the caption in two lines ("Scan with
  your / iPhone camera."), vertically centred on the tile. The microcopy sits 16 under the button, left-aligned with it.
- The phone (`--pw: 320px`, 681 tall) is centred in columns 9 to 12. It is `loading="eager" fetchpriority="high"`,
  `sizes="320px"`, and never fades in.

**Tablet 768:** one column. H1 at 69, sub, lede, then the CTA row: button, and the microcopy to its right (16 gap, two
lines, vertically centred). No QR. The phone (`--pw: 300px`) is centred 56 below. The section has
`padding-bottom: 0; overflow: hidden`, and the phone is cut by the section's bottom edge at 62% of its height (396 px
shown).

**Phone 390:** nav 60. Padding-top 24. H1 at 51 (y 84 to 186), sub 8 below (20.4, one line), lede 16 below (17,
three lines), microcopy 12 below. **No inline button:** the glass pill at the thumb is the hero's button on phones
(section 5.2). The phone (`--pw: 280px`, x 55 to 335) is 32 below the microcopy, cut at 62% (370 px shown), and the
section ends near y 743. `#three` opens with a 1 px `--line` border-top, so the phone stands on a line instead of
being sliced off.

**Motion:** `hero-rise` and `dot-drop` (section 7). No opacity on the H1 or the phone: they are the LCP candidates
(the phone on phones, the H1 on desktop).

### 4.2 `#three`: the same three (day)

**Copy:**
- H2: **The same three, for everyone.** (its stop is `data-dot`)
- Lede: **A thing, a place, a moment. Everyone gets the same three, new every midnight, New York time. Tap for a
  photo, hold for a clip.**
- Label above the list: **An example day**
- Rows: **Thing** / **something red**, **Place** / **a window**, **Moment** / **your 3 pm** (the 10 December 2026 three,
  the same as the hero's Home screen).
- Under the list (`.t-caption`, `--muted`): **No faces, please. Hands, backs, shadows and pets are fine.**

The list is `<dl>`: `<dt class="t-label">` (muted) and `<dd class="t-shot">`. It is static and never changes with the
date, because the real list lives on the server.

**Desktop 1440:** H2 and lede in columns 1 to 6. The list in columns 7 to 12 (588 wide): the label, then three rows,
each with a `--line` hairline above, padding 20 0, `display: grid; grid-template-columns: 112px 1fr; align-items:
baseline`. The caption is 24 under the last row.
**Tablet 768:** stacked. The list is full width with the same grid.
**Phone 390:** stacked. Rows use `72px 1fr` ("something red" at 35 is 232 wide, which fits).

No motion beyond the section stop.

### 4.3 `#judge`: the AI judge (day)

**Copy:**
- H2: **An AI judge scores every photo.**
- Lede: **Out of 400, with one line about it. Then everyone votes on the Board.**
- Card: kind **Thing**, words **something red**, score **342** with the label **of 400**, the judge's line **Red on
  top. Blue is losing.**
- Quiet button after the act: **Again**

**Card anatomy:** photo `judge-something-red` (alt: **"A red and blue slushie held up against a blue sky."**). At the
bottom, over the bottom shade: the score row (Nunito 900 at 56 px, `font-variant-numeric: tabular-nums`, inside a
`min-width: 1.9em` box, then `.t-label` "OF 400" baseline-aligned 8 to the right). 8 under it, the judge's line (body
17/22, cream at 85%), whose last stop is `data-dot`. The card is not a link and does not move on hover.

**Desktop 1440:** H2 and lede in columns 1 to 6, vertically centred on the card. The card is 400 x 500, right edge on
the wrap. "Again" sits 16 under the card, aligned to its left edge.
**Tablet 768:** stacked, card 400 x 500 left-aligned 40 under the lede.
**Phone 390:** stacked, card 350 x 438.

**The act** (`act-judge`, section 7). It runs once a page view, when the card is at least 60% on screen. The score slot
reads **judging.** (Nunito 56, its stop hopping once), then swaps to "0", counts to 342, and the line appears. "Again"
replays it. The static HTML is the final state, which no-JS visitors, crawlers and reduced-motion visitors see.

### 4.4 `#board`: vote (day)

**Copy:**
- H2: **Vote on today's photos.**
- Lede: **Photos come with the shot's words, never a name. Voting fair adds up to 100 points to each of yours. The
  Board is final at 9 PM New York time.**
- Deck cards, front to back: **Thing** / **something red** (hot dog), **Place** / **a window** (rain on a bus window),
  **Moment** / **your 3 pm** (sneakers on a skateboard).
  - Alt for the hot dog: **"A hot dog with ketchup and mustard in a paper tray."**
  - Alt for the window: **"Rain on a bus window at dusk, street lights blurred outside."**
  - Alt for the sneakers: **"Worn sneakers on a skateboard, seen from above."**
- Star row (`role="group"`, `aria-label="Rate this photo"`): five buttons, each with its word under the star:
  **not for me**, **okay**, **nice**, **great**, **love it** (the app's words). Accessible names: "1 star, not for
  me" up to "5 stars, love it".
- Bonus block: label **Your voting bonus**, number **+0** (then **+34**, **+67**, **+100**), line **on each of your
  photos today. It grows as you vote.**
- After the third vote, in the deck's place: **all caught up.** (Nunito, `--step-3`, a plain text stop, not the dot)
  and `.btn-quiet` **Vote again**.
- Live region (polite, `.sr`): "Rated nice. Your bonus is +34." and so on, then "All caught up."
- Phone (>= 1024 only): `rushes-board-photo-contest`, alt **"The Board: today's photos ranked by score, with the top
  three on a podium."**

**Deck:** three cards stacked. The front card is 280 x 350 on desktop (300 x 375 on tablet and phone). The second is
at `translateY(14px) scale(.95)`, the third at `translateY(28px) scale(.90)`: only their bottom edges show.

**Star row:** 5 buttons x 64 wide, gap 4 (336 wide), 64 tall. Each has a 28 px star (`--muted` 2 px outline;
lit: `--accent` fill, no outline) over its word (`.t-caption`, `--muted`; lit: `--text`). Star path (24 viewBox, round
joins): `M12 2.5l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.3l-5.9 3.2 1.3-6.6L2.5 9.4l6.6-.8z`.

**Input:**
- A tap on star n rates n.
- Sliding: the row has `touch-action: none` (this 64 px strip only). On `pointerdown` the star under the pointer
  lights, on `pointermove` the lit star follows `document.elementFromPoint`, and `pointerup` on a star rates it. A
  `pointercancel` or a pointer that leaves the row clears it.
- Keyboard: Tab to a star, then Enter or Space.

After a rating: stars 1 to n light, 300 ms later the front card leaves, the next comes forward, the bonus rolls on,
and the stars clear. Bonus after 1, 2 and 3 votes: +34, +67, +100 (C's numbers, a simplified picture of "it grows as
you vote").

**Desktop 1440:** the left block in columns 1 to 7: H2, lede (`max-width: 30em`), then 48 down the toy. The deck sits
at x 120. The bonus block is to its right in columns 5 to 7, vertically centred on the deck. The star row is 40 under
the deck's last edge, starting at x 120. The phone (`--pw: 300px`) is centred in columns 9 to 12, vertically centred on
the section's content.
**Tablet 768:** stacked. The deck (300 x 375) with the bonus block 48 to its right. The star row under the deck. No
phone.
**Phone 390:** stacked. The deck is centred, then the star row (336, centred) 40 below, then the bonus block centred
32 below. No phone.

Without JS: the deck shows the front card, and the star row, bonus block and "Vote again" are hidden (`.js-only`).

### 4.5 `#reel`: the reel (night from here on)

**Copy:**
- H2: **Your day, cut into a reel.**
- Lede: **Every night RUSHES cuts your photos and clips into a reel of about 20 seconds, in the style you pick. You can
  make it early, too.**
- Clock, live state: label **Your reel in**, digits `HH:MM:SS` (to 21:00 New York time), line **Ready at 9 PM New York
  time.**, `.btn-grey` **Skip to 9 PM**
- Ready state: label **Tonight's reel**, **ready.** (Nunito, `.t-clock`, its stop `.always`), line **Tonight's reel is
  ready.**, `.btn-grey` **Post**
- Ready state when it really is between 21:00 and midnight in New York: the line is **Tonight's reels are out. A new
  three at midnight.** and there is no Skip.
- Posted state: the stamp **POSTED** (its full stop is the dot), the line **Posted. Your friends can see it.**, and
  `.btn-quiet` **Back to now**
- Static sentence (no JS: shown in place of the clock; with JS: `.sr`): **Reels are made at 9 PM New York time.** The
  digits carry `aria-hidden="true"`. The line sits in a polite live region.
- Phone: `video/recap.mp4` (poster `recap.webp`), `aria-label` **"A sample reel in the recap style, 8 seconds."**,
  with two glass buttons (sound, pause). Caption under the phone (`.t-subhead`, `--muted`, centred): **Spot the
  slushie.** The slushie from `#judge` is in this reel from 0:03.6 to 0:05.0, captioned "lunch".

**Clock markup:** each digit is `<span class="dg"><span>0</span></span>`, a fixed box 0.62em wide, `overflow: clip`,
`padding-block: .2em; margin-block: -.2em` so Nunito's tops aren't cut. Colons are fixed boxes 0.28em wide. Six digits
plus two colons are 4.28em: 432 at 1440, 217 at 390.

**Stamp:** `<div class="stamp" aria-hidden="true">POSTED<span class="stop always"><span class="sr">.</span></span></div>`.
PJS 800 `--step-3`, caps, tracking .02em, `--accent` (6.56:1 on ink), 3 px solid `--accent` border, radius 8, padding
6 18, `transform: rotate(-8deg)`. It is centred over the phone's screen with its top at 28% of the screen's height.
It is hidden until Post.

**Desktop 1440:** the phone (`--pw: 300px`) is centred in columns 1 to 5, with its caption 16 below. The text is in
columns 7 to 12: H2, lede (24 below), clock block 48 below (label, 8, digits, 12, line), button 32 below.
**Tablet 768:** the text block, then the phone (`--pw: 280px`) centred 48 below.
**Phone 390:** stacked. Clock digits at 51. Phone `--pw: 260px`, centred 40 below the button.

### 4.6 `#styles`: pick a style (night)

**Copy:**
- H2 (`.t-say`): **pick a style.** (its stop is plain text colour: the dot here is the bullet)
- Line: **Each style has its own voice, music and pace. Pick one, or let RUSHES pick.**
- Radiogroup `aria-label="Reel styles"`, seven `<button role="radio">` in this order. The line under each name shows
  only while that style is selected:

| name (button) | line under it (body 17/22, cream 80%) | preview |
|---|---|---|
| surprise me. | nothing picked: RUSHES chooses from your day. | one of the other six at random |
| nature documentary. | an old british narrator follows your day like it is rare wildlife. | nature |
| roast. | a friend roasts your day to its face, with love. | roast |
| robot voice. | the flat robot voice reads out the best bits of your day. | robot |
| recap. | your day cut to music, with a few small captions. | recap |
| storytime. | a friend tells your day out loud, like a story they could not wait to tell. | story |
| one line. | one line up top, then your day plays to music. | oneline |

- Default: **nature documentary.** It uses public-domain music and the engine's own fallback voice, and its stills
  are the dog and the demo clips.
- With **surprise me.** selected, a caption under the preview reads **it picked roast.** (or the style it picked).
- Video `aria-label`: **"Nature documentary style, 8-second sample."** (and the same pattern for each style).

**List:** names `.t-wheel` (29 at 390, 43 at 1440). Unselected names are cream at 45% (4.1:1 on ink, fine at 24 px
and up); the selected name is cream. Hover (fine pointer) takes unselected names to 70%. Names are indented 0.62em.
The bullet is a single 0.3em orange circle, absolutely placed in that gutter and centred on the selected name's
x-height. Arrow Up and Down move the selection (wrapping), Home and End jump, and the tab stop is the selected one
(roving `tabindex`).

**Preview:** one `<video muted playsinline loop preload="none">` in a 9:16 card, radius 24, `object-fit: cover`. A
selection sets `poster`, then `src`, then calls `play()`. Two glass buttons sit top right, 12 in: sound
(`aria-pressed`, "Turn sound on" / "Turn sound off") and pause ("Pause preview" / "Play preview"). Sound stays as set
when the style changes. With autoplay off (section 7.3), a 56 px glass play button is centred on the poster.

**Desktop 1440:** H2, line and list in columns 1 to 7. The preview card is 300 x 533 in columns 9 to 12, vertically
centred on the list. **Tablet 768:** list left, preview 280 x 498 right, side by side. **Phone 390:** H2, line, the
preview at 4:5 (300 x 375, centred, `object-fit: cover`: the burned-in captions sit mid-frame and survive), then the
list.

**Surprise me:** the bullet becomes the logo. The wink arc grows out from behind the dot and winks once, and the
preview plays the picked style. Any other choice folds the wink back. See section 7.

### 4.7 `#friends`: friends' days (night)

**Copy:**
- H2: **See your friends' days.**
- Lede: **Who got all three today, and who needs a nudge. When a friend posts, their reel plays on your Home.**
- List header: **Today's Three** (PJS 800 22/28) and, at the same size in `--muted`, **2 of 6 done**
- Rows (name PJS 700 17/22, second line `.t-subhead` `--muted`, lit parts of the ring, chip):

| name | lit | second line | chip |
|---|---|---|---|
| paper.boat | 3 | all three today | none |
| night.owl | 3 | all three today | none |
| blue.kettle | 2 | 2 of 3 today | Nudge |
| tiny.cactus | 2 | 2 of 3 today | Nudge |
| sunny.side | 1 | 1 of 3 today | Nudge |
| marbles | 0 | none yet today | Nudge |

- Chip after a tap: **Nudged** (disabled). Live region: **Nudged blue.kettle.**, then for a 2-of-3 friend, 1.4 s
  later, **blue.kettle got all three.**
- `.btn-grey` **Invite friends**. It calls `navigator.share({ title: 'RUSHES', text: 'Three shots. Every day.', url:
  'https://rushes.day' })`. Without it, it copies the URL and the label reads **Link copied** for 2 s. With neither, the
  button is hidden.
- Phone (>= 1024 only): `rushes-profile-your-reels`, alt **"A profile in RUSHES: seven reels, each in a style such as
  nature documentary or recap."**, caption **Yours line up on your profile.**

**Rows:** hairlines between, 68 tall. The ring is a 48 px SVG round a 40 px `--fill` face with the first letter
(Nunito 900 20, cream). The ring is the app's `Ringed`: `r = 22.5`, stroke 3, round caps, three arcs starting at 12
o'clock, the gap between arcs 2.3x the stroke. Each arc is `<circle>` with `stroke-dasharray: 37.22 104.15` and
`stroke-dashoffset: -(i * 47.12 + 4.95)` for i = 0, 1, 2, inside `rotate(-90 24 24)`. Lit arcs `--accent`, unlit
`--ring-unlit`. 12 px gap, name over second line, chip at the right edge. The faces are `--fill`, not the app's
per-user colours (two colours only).

On a nudge for a 2-of-3 friend, the third arc lights 1.4 s later, the second line becomes "all three today", and the
header rolls "2 of 6" to "3 of 6", then "4 of 6". The others just stay "Nudged".

**Desktop 1440:** H2, lede, list (588 wide) and Invite (32 below) in columns 1 to 6. The phone (`--pw: 300px`) is
centred in columns 8 to 12 with its caption 16 under it. **Tablet and phone:** stacked, no phone, Invite full width on
phones.

### 4.8 `#faq`: questions (night)

H2: **Questions.** (`data-dot`). Ten `<details>`. The same words go into the `FAQPage` JSON-LD.

1. **What is RUSHES?**
   An iPhone app. Every day everyone gets the same three shots to take: a thing, a place, a moment. An AI judge scores
   each photo, everyone votes on the Board, and at night RUSHES cuts your day's photos and clips into a reel of about
   20 seconds, in a style you pick.
2. **When do the three shots change?**
   At midnight, New York time. You can swap a photo up to three times a day. At 9 PM New York time the Board is final.
3. **How is my photo scored?**
   An AI judge scores it out of 400 and writes one line about it. Votes add up to 500, and voting fair adds up to 100.
   Nobody sees whose photo they are voting on.
4. **Who can see my photos?**
   A photo you enter for one of the day's three is public: everyone signed in to RUSHES can see it and vote on it.
   Photos with faces can't be entered. Your reel is yours until you post it; then your friends can watch it. Every
   photo, reel, comment and profile can be reported.
5. **Do my photos and videos leave my phone?**
   You choose where your reel is made. On our server, the photos and videos in it go up, become a reel, and are deleted
   once it's made. With Words only, just a few words about each one leave your phone. With Your phone, your phone makes
   the whole reel and only the words it says go out to be voiced. Words only and Your phone need iOS 26. A photo you
   enter for the day's three is always uploaded.
6. **What are house players?**
   House players enter every day, so the Board is never empty. Their photos are made by AI, and so are the photos on
   this page.
7. **Is RUSHES free?**
   Yes. No ads and no tracking. Points are just for fun: there are no prizes, points have no money value, and Apple is
   not a sponsor.
8. **Is there an Android version?**
   Not yet. RUSHES is for iPhone, with iOS 16.4 or later.
9. **How do I get it?**
   `data-beta`: Join the beta on TestFlight: open rushes.day/get on your iPhone. It installs Apple's TestFlight app
   first, then RUSHES.
   `data-live`: Get it free on the App Store: open rushes.day/get on your iPhone.
10. **How do I delete my account?**
    In the app, open Profile (your picture at the top right of Home), scroll to the bottom and tap Delete account. It
    asks twice, then deletes your account and everything in it. You can also email konrad@konradfischer.com.

(iOS 16.4 comes from `IPHONEOS_DEPLOYMENT_TARGET` in `mobile/ios/RUSHES.xcodeproj`. The email is a `mailto:` link.)

**Rows:** `<summary>` PJS 700 22/28 (19/24 on phones), min-height 68 (56), padding 20 0, a `--line` hairline above
each and under the last. A plus at the right edge is two 2 px bars, 20 across. Open, it turns 45 degrees into a cross
(140 ms). The answer is `.t-read` in `--muted` (7.1:1 on ink), padding 0 0 24, and appears at once with no height
animation. Hover (fine pointer) takes the summary's words to `--accent-text`. Hide the native marker
(`summary::-webkit-details-marker { display: none }`, `list-style: none`).

**Desktop 1440:** the H2 in columns 1 to 4 with `position: sticky; top: 96px`. The list in columns 5 to 12.
**Tablet and phone:** stacked, the H2 not sticky.

### 4.9 `#get`: goodbye (night)

**Copy:**
- `.t-say-xl`, two lines: **see you** / **at 9.** (the stop is `data-dot`). Between 21:00 and midnight New York time
  it reads **see you** / **tomorrow.**
- Line (`.t-lede`, `--muted`): **Free, for iPhone. Today's three are waiting.**
- `.btn-main` **Join the beta on TestFlight**, microcopy **Opens in Apple's TestFlight app.**
- QR (>= 1024 and `pointer: fine`): the same tile as the hero, with **Scan with your iPhone camera.**

**Desktop 1440:** saying at 135 ("tomorrow." is about 700 wide). Line 32 below. CTA row 40 below: the button, with the
microcopy 16 to its right. The QR tile's right edge is on the wrap's right edge, its top level with the button's, and
the caption is 12 to its left. **Tablet 768:** the same, no QR. **Phone 390:** saying at 61, line, the button full
width (350 x 56), microcopy 8 under it, centred. While this button is on screen the glass pill is hidden (5.2).

### 4.10 Footer (night, on every page)

- One inline SVG row with the wordmark and the logo (from `mobile/assets/brand/`). viewBox `0 0 741.4 100`: the
  wordmark (482.4 x 100) at x 0, the logo (230 x 100) at x 511.4. Width 100% of the wrap (1200 x 162 at 1440, 350 x
  47 at 390). Wordmark and dot `fill: var(--accent)`, the wink `stroke: currentColor` (cream). `aria-hidden="true"`.
  Above it, a visually hidden `<p class="sr">RUSHES</p>`.
- Links (PJS 600 15/20, cream, each 44 tall, gap 24): **Privacy** `/privacy`, **Terms** `/terms`, **Support**
  `/support`, **Credits** `/credits`. On the right, **konrad@konradfischer.com** (`mailto:`).
- Small print (`.t-caption`, `--muted`, 4 apart):
  1. **Rushes are a film's dailies: the raw footage of one day's shoot.**
  2. **The photos, names and scores on this page are samples. The photos were made by AI.**
  3. **Music in the style previews by Kevin MacLeod (incompetech.com), CC BY 4.0, and Grieg, public domain.**
     **Credits** (link to `/credits`)
  4. **RUSHES is for people 13 and older.**
  5. **Apple, iPhone, App Store and TestFlight are trademarks of Apple Inc.**
  6. **© 2026 Konrad Fischer**

**Desktop:** padding-top 96. The mark, then the links row 64 below (links left, email right), then the small print 24
below. Padding-bottom 48. **Phone:** the links in a 2 x 2 grid, the email under them, the small print wrapping, and
padding-bottom `calc(48px + 88px + env(safe-area-inset-bottom))` so the pill never covers the last line.

On the other pages the footer's line 2 reads **The photos in the previews were made by AI.**

Motion: the wink blinks once when the footer is at least 50% on screen (section 7).

---

## 5. Nav, glass pill, sections

### 5.1 The nav row (every page, not sticky)

`<header>` holding `<nav aria-label="Main">`. The wrap, `min-height: 44px`, padding 14 top and bottom (72 tall) at >= 768, and 8 (60 tall) on phones.
- Left: `<a href="/" aria-label="RUSHES, home">` holding the same SVG as the footer (viewBox `0 0 741.4 100`), 28 px
  tall (208 wide) at >= 768 and 24 tall (178 wide) on phones. The logo dot is `.logo-dot` (the dot-drop starts there).
- Right, home page: **Questions** (`#faq`, >= 768 only) and **Support** (`/support`), PJS 600 15/20, 44 tall, gap 24,
  `--text`. On the other pages: **Support** only (or **Back to RUSHES** to `/` on `/support` itself).
- Hover or focus on the logo (fine pointer): the wink blinks.

### 5.2 The glass pill (home page only)

```html
<div class="pill" data-pill><a class="pill-logo" href="#top" aria-label="Back to the top">LOGO SVG</a>
  <a class="btn-main small" href="/get">Join the beta on TestFlight</a></div>
```

- Glass: `background: var(--glass); backdrop-filter: blur(20px) saturate(1.6); border: 1px solid var(--glass-edge);`
  radius pill. With `@supports not (backdrop-filter: blur(1px))` or `prefers-reduced-transparency: reduce`, it is
  solid `var(--bg)`. It is never faded with opacity: glass is never faded (`Glass.tsx`).
- **Phone (< 768):** `position: fixed; left: 12px; right: 12px; bottom: calc(12px + env(safe-area-inset-bottom))`,
  64 tall, padding 8. The button fills it (48 tall); no logo. It shows from first paint and needs no JS. It is the
  hero's call to action on phones.
- **Tablet and desktop (>= 768):** `position: fixed; top: 16px`, right edge on the wrap's right edge, 64 tall, padding
  8 8 8 20. The logo is 20 tall (a link to `#top`), then 16 gap, then the button. Hidden until the hero's button has
  left the screen. Without JS it is `display: none` at >= 768.
- **Hidden while `#get`'s button is on screen**, on every width: one orange button per screen.
- In and out: in from `translateY(-120%)` (desktop) or `translateY(120%)` (phone) on `--spring-snap` 380 ms. Out the
  same way, 140 ms `--ease`. State is `[data-pill="in"]` / `[data-pill="out"]`, set by JS.
- Ground: over night sections the pill takes `.on-video` (the dark glass). One IntersectionObserver watches the
  `[data-ground]` sections under the pill's edge: `rootMargin: "0px 0px -98% 0px"` for the top pill, and
  `"-98% 0px 0px 0px"` for the bottom one.
- The light-mode `meta[name=theme-color]` follows the ground under the top edge (`#FAF8F5` or `#14110F`), so
  Safari's bar turns with the page. The same observer does this.

### 5.3 Section stops

One IntersectionObserver on the sections with `rootMargin: "-35% 0px -64% 0px"`, a thin band 35% down the screen.
The section crossing it is "now". Its `[data-dot]` stop gets `.is-now` and `.land` (squash, 380 ms), and the previous
one loses `.is-now` (a 140 ms colour swap back to the text colour). Sections with a stop: `#top` (the H1),
`#three`, `#judge` (the judge's line), `#board`, `#reel`, `#friends`, `#faq`, `#get`. `#styles` has none: its bullet
is a selected state and is always orange. The footer's logo dot is always orange.

---

## 6. The call to action, now and at launch

**Live since 2026-12-12:** `/get` goes to https://apps.apple.com/us/app/rushes-three-shots-every-day/id6842667731, pages are `data-store="live"`, the beta words are deleted and the buttons say "Download on the App Store" (still the orange button, not Apple's badge). What follows is how it was before.

**The constant is `/get`.** Every Join button and both QR codes point to `https://rushes.day/get`, which `vercel.json`
redirects (307, `permanent: false`):

```json
{ "source": "/get", "destination": "https://testflight.apple.com/join/jk2trFs6", "permanent": false }
```

**Words, beta or live:** every page has `<html lang="en" data-store="beta">`. Text that differs is marked:

```html
<span data-beta>Join the beta on TestFlight</span><span data-live>Get RUSHES on the App Store</span>
```
```css
html[data-store="beta"] [data-live], html[data-store="live"] [data-beta] { display: none; }
```

The marked places: the hero button and microcopy, the pill button, `#get`'s button and microcopy, FAQ 9 and the
support page's "get the app" section. This needs no JS, so crawlers and no-JS visitors see the right words.

**Launch day (whole list):**
1. `vercel.json`: `/get` goes to the App Store campaign link (App Store Connect, App Analytics, Campaign Link
   Generator, campaign `rushes.day`, which gives `https://apps.apple.com/app/apple-store/id6842667731?pt=...&ct=rushes.day&mt=8`).
2. `sed -i '' 's/data-store="beta"/data-store="live"/' site/*.html _src/page.html`.
3. The live buttons become Apple's official "Download on the App Store" badge (black, English, unaltered, from
   Apple's marketing resources), 56 tall in the hero and `#get` and 48 in the pill. It is not orange. Add the badge's
   own row to `docs/licensing/assets.md`. Live microcopy: **Free. iPhone only.**
4. Add `<meta name="apple-itunes-app" content="app-id=6842667731">` to every page.
5. JSON-LD: add `"downloadUrl"`, `"installUrl"` and `"sameAs": ["https://apps.apple.com/app/id6842667731"]` to
   `MobileApplication`, and use FAQ 9's live words.
6. `_src/support.md` "get the app": the live words (10.3). Then run `node _src/pages.mjs`.
7. App Store Connect: Marketing URL `https://rushes.day`.

---

## 7. Motion

Only `transform` and `opacity` move, plus `background-color` on stops and `stroke-dashoffset` on one ring arc.
Nothing loops for ever except the clock (information) and the videos (they have pause buttons). There are no scroll
fade-ins, no parallax, no smooth-scroll library, no cursor effects, no marquees, no sparks and no confetti.
`html { scroll-behavior: smooth }` only under `prefers-reduced-motion: no-preference`.

### 7.1 Table

| name | what moves | trigger | numbers | reduced motion |
|---|---|---|---|---|
| `press` | buttons, chips, stars: `scale(.96)` | `:active` | in 80 ms `--ease`, out `--spring-snap` 380 ms | `opacity: .6`, no scale |
| `hover` (fine pointer) | `.btn-main` up 2 px; `.btn-grey`/`.chip` background to `color-mix(in srgb, var(--fill), var(--text) 6%)`; text links' underline draws (`background-size` 0 to 100% 2px); FAQ summary to `--accent-text`; unselected style names to 70% | hover | 140 ms `--ease`, underline 240 ms | colour only |
| `hero-rise` | the H1's two lines and the sub `translateY(16px)` to 0; lede, CTA row and microcopy `translateY(12px)` to 0; hero phone `translateY(24px) scale(.98)` to none | pure CSS `animation: rise ... both`, from first paint, no JS | lines 600 ms `--ease`, 60 ms stagger (0, 60, 120); lede row +180; phone 590 ms `--spring-object` +80. No opacity | none |
| `dot-drop` | a copy of the nav logo's dot flies down in an arc to the H1's stop, shrinking to its size, then the stop squashes (`land`) | load. The H1's stop has a CSS `hold-ink` animation (940 ms, keeps the text colour), so it turns orange at 940 ms even without JS. JS reads that animation's `currentTime` and starts the flight so it lands at 940 ms. If more than 420 ms have passed, it skips the flight | flight 520 ms, arc lift `min(80px, 25% of the distance)`, size from the logo dot to 0.195em, 12 sampled keyframes on `--ease-fly` (WAAPI); land 380 ms `--spring-snap` | `hold-ink` off: the stop is orange from first paint, no flight |
| `now` | section stop colour, plus `land` | band observer (5.3) | colour 140 ms `--ease`, land 380 ms `--spring-snap` | colour 140 ms only |
| `act-judge` | the score slot: "judging." with `.stop.hop` (one `dot-hop`, 1.5 s), a 140 ms swap to "0", count to 342, the line in from `translateY(8px)` | card >= 60% in view, once a page view; "Again" replays | 1500 + 140 + count 900 ms (`1 - (1 - k)^3`, text via rAF) + line 240 ms `--ease` | final state from the start, "Again" hidden |
| `rate` | lit stars `scale(.6)` to 1, 30 ms stagger, colour 140 ms; front card to `translate(-24px, -16px) scale(.92)` with opacity to 0; next card to front; third to second; bonus digits roll | a star tap or slide release | stars 380 ms `--spring-snap`; card out at +300 ms, 280 ms `--ease`; cards forward 240 ms `--ease`; roll 120 ms; "all caught up." `translateY(8px)` to 0, 240 ms | swaps at once |
| `tick` | each changed digit: new from `translateY(-45%)` with opacity 0 to 1, old to `translateY(45%)` and 0 | every whole second (one `setTimeout` aimed at the next second; paused while `document.hidden`) | 120 ms `--ease` | digits change in place |
| `skip` | every digit rolls to 0, right to left, 20 ms apart; then the clock lifts away; then "ready." lands | Skip to 9 PM, or 21:00 in New York with the page open | rolls done by 280 ms; lift `translateY(-12px)` and opacity 0, 240 ms `--ease`; "ready." 260 ms after the lift starts, from `scale(.4) translateY(30%)` (opacity 120 ms) on `--spring-ready` 800 ms; Post button in `translateY(8px)` to 0, 240 ms, +200 ms after | swap at once |
| `post` | the Post button squeezes, its label goes, it turns orange and narrows to a circle (`scaleX`); a 48 px orange flyer replaces it and flies to the stamp's stop, shrinking to the stop's size; the stamp lands; the line swaps | Post | press 80 ms; squeeze and colour 140 ms; flight 460 ms `--ease-fly` (arc lift 40 px) inside `#reel` (`position: absolute` in section coordinates, rects read once, no rAF tracking); stamp `scale(1.35)` to 1 on `--spring-object` 590 ms with opacity 0 to 1 in 120 ms, starting as the flyer lands; line 140 ms; "Back to now" in 240 ms | stamp and line appear at once |
| `style-pick` | the bullet hops to the new name (a `translateY` to the new offset, lifted 0.52em at 40%, squash `scale(1.2, .8)` on landing); name colours; the old line goes and the new one rises 8 px; the new video's poster, then play | a press or arrow key | hop 280 ms `--ease`; colours 140 ms; line 140 ms | bullet and line swap at once; poster only |
| `surprise` | the wink arc grows from `scaleX(0)` (origin at the dot side) beside the bullet, then blinks | surprise me. selected | grow 225 ms `--spring-object`, blink at +300 ms | the logo appears, no blink |
| `blink` | the wink arc `scaleY(1)` to `.15` to 1 (`transform-box: fill-box; transform-origin: center`) | nav logo hover or focus; footer >= 50% in view (once a page view); after `surprise` | 180 ms `--ease` | none |
| `nudge` | the ring shakes ±3 px every 60 ms, 9 steps; chip to "Nudged"; for 2-of-3 rows, 1.4 s later the third arc draws (`stroke-dashoffset`), the line swaps, the header count rolls | Nudge | shake 540 ms `steps`; chip 140 ms; draw 240 ms `--ease`; roll 120 ms | swaps at once |
| `pill` | the glass pill | 5.2 | in 380 ms `--spring-snap`, out 140 ms `--ease` | at once |
| `faq` | the plus turns into a cross | toggle | 140 ms `--ease` | at once |
| `roll-off` (404) | the H1's dot rolls off: `translateX(.6em) translateY(2em) rotate(90deg)`, opacity to 0, leaving a text-colour stop | 1400 ms after load (after the drop has landed) | 600 ms `--ease-fly` | the stop stays orange |

Every tap shows a response within 80 ms (`press`). After that only two payoffs run past 300 ms: the Post flight (the
app's making-screen hop is 450 ms) and "ready." (the app's own spring). `DOT_TRAVEL = false` at the top of `site.js`
turns `dot-drop` and the Post flight into colour swaps. Use it if a real iPhone shows them as busy or janky.

### 7.2 Reduced motion

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important;
    transition-duration: .01ms !important; }
  .stop::before { transition-duration: 140ms !important; }   /* colour swaps stay */
  :is(.btn-main, .btn-grey, .btn-quiet, .chip, .glass-btn, .star):active { transform: none !important; opacity: .6; }
}
```

JS reads `matchMedia('(prefers-reduced-motion: reduce)')` (and listens for changes). When it is on, JS skips flights,
acts and counts, sets final states, and never autoplays video.

### 7.3 Video rules (`#reel` and `#styles`)

- `muted playsinline loop preload="none"`, `poster` set, `width="540" height="960"`.
- Play only while at least 50% on screen (IntersectionObserver, `threshold: .5`), and pause when below. One plays at
  a time on the page: starting one pauses the other.
- No autoplay when reduced motion is on or `navigator.connection?.saveData` is true. Then the poster shows with a
  play button.
- `play()` returns a promise. If it rejects (iOS Low Power Mode), show the play button.
- Sound only after a tap on the sound button. It unmutes that video only.

---

## 8. `js/site.js` and `js/day.mjs`

**`day.mjs`** (pure, about 15 lines, no DOM):

```js
const F = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23',
  hour: '2-digit', minute: '2-digit', second: '2-digit' });
export function nySeconds(d) {
  const p = Object.fromEntries(F.formatToParts(d).map((x) => [x.type, x.value]));
  return +p.hour * 3600 + +p.minute * 60 + +p.second;
}
// Seconds to 21:00 New York time, or null between 21:00 and midnight.
// ponytail: DST days off by an hour (wall-clock maths); use Temporal when Safari ships it.
export const toNine = (d) => { const s = nySeconds(d); return s < 75600 ? 75600 - s : null; };
export const hms = (s) => [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
```

**`_src/day.test.mjs`** (`node --test site/_src/`). These were checked against `Intl` on 2026-12-10:

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toNine, hms } from '../js/day.mjs';
test('New York 9 PM', () => {
  assert.equal(toNine(new Date('2026-12-10T14:00:00Z')), 43200);  // 09:00 EST
  assert.equal(toNine(new Date('2026-12-11T02:30:00Z')), null);   // 21:30 EST
  assert.equal(toNine(new Date('2026-12-11T05:00:00Z')), 75600);  // 00:00 EST
  assert.equal(toNine(new Date('2026-07-01T00:59:59Z')), 1);      // 20:59:59 EDT
  assert.equal(hms(25768), '07:09:28');
});
```

**`site.js`** (a module, deferred by default, no libraries, about 350 lines, at most 12 KB gzipped together with
`day.mjs`). In order:

1. `document.documentElement.classList.add('js')`. `REDUCED` from `matchMedia` (live). `DOT_TRAVEL = true`.
   `now()` is `Date.now()` plus an offset from `?now=<ISO time>` when that query is present (for testing the time
   states, harmless otherwise).
2. **Clock:** one ticking loop. Each whole second it computes `toNine(new Date(now()))` and writes `#reel`'s digits
   (only the digits that changed roll). It flips `#reel` to the ready state at 21:00 and back to live at midnight. It
   also flips `#get`'s "at 9." and "tomorrow." Paused on `visibilitychange` when hidden; it resyncs on show.
3. **Section stops:** the band observer (5.3) and `dot-drop` (7.1).
4. **Pill and theme-color:** observers on the hero button, `#get`'s button and the grounds (5.2).
5. **Judge act**, **vote toy**, **reel act** (skip, post, back to now), **styles** (radiogroup, video), **nudges and
   invite**, **footer blink**. Each is wired only if its section exists, and each act runs once where the table says.
6. **Videos:** the observer and the rules in 7.3.

No scroll or resize listeners: observers only. JS sets `el.style.transform` or uses `el.animate()`, never
`setAttribute('style', ...)` (CSP). No `innerHTML` from strings that aren't constants.

Without JS the page is complete. It shows the example three, "342 OF 400", the deck's front card, the static clock
sentence, the nature poster, the friends list with its rings, every section stop in orange, and the pill on phones.

---

## 9. The head

### 9.1 Home page

```html
<!doctype html>
<html lang="en" data-store="beta">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>RUSHES: Daily photo challenge. Your day, cut into a reel.</title>
  <meta name="description" content="The same three shots for everyone, every day. An AI judge scores, everyone votes, and at night RUSHES cuts your day into a reel. For iPhone.">
  <link rel="canonical" href="https://rushes.day/">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#FAF8F5" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#14110F" media="(prefers-color-scheme: dark)">
  <link rel="preload" href="/fonts/jakarta-800.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/jakarta-700.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/style.css">
  <script type="module" src="/js/site.js"></script>
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="RUSHES">
  <meta property="og:url" content="https://rushes.day/">
  <meta property="og:title" content="RUSHES: Three shots. Every day.">
  <meta property="og:description" content="Shoot the same three things as everyone today. Tonight you get your day back as a reel.">
  <meta property="og:image" content="https://rushes.day/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="RUSHES. Three shots. Every day. A daily photo challenge for iPhone.">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">…9.3…</script>
</head>
```

Description: 140 characters. Title: 57. No Smart App Banner before launch: Apple's banner breaks or stays empty while
the app is unavailable.

### 9.2 The other pages

The same head with no JSON-LD. `og:title` is the page's title, `og:url` its canonical, and `og:description` its
description; `og:image` and `twitter:card` stay. Each page has its own:

| page | `<title>` | description | canonical |
|---|---|---|---|
| `/privacy` | Privacy Policy · RUSHES | What RUSHES collects, where it goes and how to delete it. No ads, no tracking. | `https://rushes.day/privacy` |
| `/terms` | Terms of Use · RUSHES | The rules for using RUSHES: who can use it, what you can post, the daily three and the Board. | `https://rushes.day/terms` |
| `/support` | Support · RUSHES | Get help with RUSHES: getting the app, the daily three, your reel, report and block, deleting your account. | `https://rushes.day/support` |
| `/credits` | Credits · RUSHES | The music, voices, pictures and fonts in RUSHES, with the credit lines their licences ask for. | `https://rushes.day/credits` |
| `404.html` | Not found · RUSHES | none | none; `<meta name="robots" content="noindex">` |

The text pages preload `nunito-black.woff2` (their H1) and `jakarta-800.woff2`.

### 9.3 JSON-LD (home only)

```json
{
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": "https://rushes.day/#website", "url": "https://rushes.day/", "name": "RUSHES",
      "alternateName": ["RUSHES app", "rushes.day"], "inLanguage": "en", "publisher": { "@id": "https://rushes.day/#org" } },
    { "@type": "Organization", "@id": "https://rushes.day/#org", "name": "RUSHES", "url": "https://rushes.day/",
      "logo": { "@type": "ImageObject", "url": "https://rushes.day/icon-512.png", "width": 512, "height": 512 },
      "email": "konrad@konradfischer.com" },
    { "@type": "MobileApplication", "@id": "https://rushes.day/#app", "name": "RUSHES",
      "alternateName": "RUSHES: Three shots. Every day", "url": "https://rushes.day/",
      "description": "The same three shots for everyone, every day. An AI judge scores, everyone votes, and at night RUSHES cuts your day into a reel. For iPhone.",
      "image": "https://rushes.day/og.png",
      "screenshot": [
        "https://rushes.day/img/rushes-home-daily-three-800.png",
        "https://rushes.day/img/rushes-board-photo-contest-800.png",
        "https://rushes.day/img/rushes-reel-of-your-day-800.png"
      ],
      "operatingSystem": "iOS 16.4 or later",
      "applicationCategory": "MultimediaApplication",
      "applicationSubCategory": "Photo & Video",
      "inLanguage": "en",
      "isAccessibleForFree": true,
      "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
      "featureList": [
        "The same three photo prompts for everyone, every day",
        "An AI judge scores every photo out of 400",
        "A daily Board where everyone votes",
        "A reel of your day, about 20 seconds, every night at 9 PM New York time",
        "Six reel styles: nature documentary, roast, robot voice, recap, storytime, one line",
        "See your friends' days and nudge them",
        "Your reels on your profile"
      ],
      "publisher": { "@id": "https://rushes.day/#org" } },
    { "@type": "FAQPage", "@id": "https://rushes.day/#faq", "mainEntity": [
      { "@type": "Question", "name": "What is RUSHES?", "acceptedAnswer": { "@type": "Answer", "text": "An iPhone app. Every day everyone gets the same three shots to take: a thing, a place, a moment. An AI judge scores each photo, everyone votes on the Board, and at night RUSHES cuts your day's photos and clips into a reel of about 20 seconds, in a style you pick." } }
      /* … the other nine of 4.8, word for word, FAQ 9 in its beta words … */
    ] }
  ]
}
```

No `aggregateRating` or `review` (none exist), no `sameAs` before launch, no `author` person, no `VideoObject`. Check
it at validator.schema.org.

### 9.4 Small files

`site.webmanifest`:
```json
{ "name": "RUSHES", "short_name": "RUSHES", "start_url": "/", "display": "browser",
  "background_color": "#FAF8F5", "theme_color": "#FAF8F5",
  "icons": [ { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
             { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" } ] }
```

`icon.svg`:
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -75 250 250">
  <style>path{stroke:#14110F}@media (prefers-color-scheme:dark){path{stroke:#F6EFE4}}</style>
  <circle cx="50" cy="50" r="50" fill="#FF6A13"/>
  <path d="M133.3 55.9A54.2 54.2 0 0 1 218.4 53.7" fill="none" stroke-width="23" stroke-linecap="round"/>
</svg>
```
(The `<style>` is inside an SVG file loaded as an image, so the page's CSP doesn't apply to it.)

`robots.txt`:
```
User-agent: *
Allow: /

Sitemap: https://rushes.day/sitemap.xml
```

`sitemap.xml`: `/`, `/support`, `/privacy` (lastmod 2026-12-10), `/terms` (2026-12-09), `/credits`. `lastmod` is the
day a page's words last changed. No `priority` or `changefreq`.

`vercel.json`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "cleanUrls": true,
  "trailingSlash": false,
  "redirects": [
    { "source": "/get", "destination": "https://testflight.apple.com/join/jk2trFs6", "permanent": false }
  ],
  "headers": [
    { "source": "/(.*)", "headers": [
      { "key": "Content-Security-Policy", "value": "default-src 'self'; img-src 'self' data:; media-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "X-Frame-Options", "value": "DENY" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
      { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
      { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" } ] },
    { "source": "/fonts/(.*)", "headers": [ { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" } ] },
    { "source": "/(img|video)/(.*)", "headers": [ { "key": "Cache-Control", "value": "public, max-age=86400, stale-while-revalidate=604800" } ] }
  ]
}
```

HTML, CSS and JS keep Vercel's default (revalidate with an ETag). To change a picture at once, give it a new name.

---

## 10. The other pages

### 10.1 Layout (privacy, terms, support, credits)

Made by `_src/pages.mjs` from `_src/page.html`. They follow the system light or dark mode, with no night sections
except the footer. There is no glass pill: there is nothing to sell here.

- The nav row (5.1).
- 96 below on desktop (48 on phones): the H1 in `.t-say` lowercase, taken from the Markdown's `# ` line, with its
  final "." turned into `.stop[data-dot]`. It is the page's only dot. On load it gets `dot-drop` from the nav logo, as
  on the home page.
- 16 below it: **Last updated 10 December 2026.** (`.t-caption`, `--muted`; the line from the `.md`). Support and
  credits have no such line.
- 64 below, at >= 1024: two columns. "On this page" (`.t-label`) and its list are in columns 1 to 3, `position:
  sticky; top: 32px`. The text is in columns 5 to 11, max 680 wide. Below 1024: a `<details>` "On this page" above the
  text, closed.
- **On this page entries:** each h2's words plus a stop ("who can see what."). The entry of the section you are
  reading has its stop orange, using the same band observer as the home page, as a colour swap only. Each entry links
  to its h2's `id` (the words, slugged: `who-can-see-what`).
- **Text:** h2 PJS 800 28/34, 48 above, 16 below, in the `.md`'s own lowercase. Paragraphs `.t-read` `--text`, 16
  apart. Lists: `list-style: "–  "` with a `--muted` marker (no round bullets: dots only mean the dot). Links
  `--accent-text`, underlined. Every email address becomes a `mailto:` link. `rushes.day/get` becomes a link to `/get`.
- The footer (4.10), with the other-pages line 2.

### 10.2 `pages.mjs`

Node with no dependencies, about 80 lines. For each source it does this:
- Strip a leading `<!-- … -->`.
- `# ` makes the H1. A line starting `Last updated` becomes the date line.
- `## ` makes an h2 with an id.
- Runs of `- ` lines become `<ul>`, and runs of `> ` lines become a `<blockquote>` with `<br>` between lines.
- `[text](url)` makes a link. A blank line ends a paragraph. HTML-escape everything else.

It fills `{{title}}`, `{{description}}`, `{{canonical}}`, `{{h1}}`, `{{updated}}`, `{{toc}}` and `{{body}}` in
`page.html`, and writes `site/<name>.html`. The sources:

| page | source | stays in sync with |
|---|---|---|
| privacy | `docs/legal/privacy.md` | the app (`mobile/src/lib/legal.test.ts`) |
| terms | `docs/legal/terms.md` | the app |
| support | `site/_src/support.md` | this spec |
| credits | `site/_src/credits.md` | `mobile/assets/previews/CREDITS.md` |

`node site/_src/pages.mjs --check` regenerates the pages in memory and exits 1 if any committed page differs. That is
the one check that the site's privacy and terms are word for word the app's. Run it before every commit that touches
`docs/legal/`.

The legal words are not changed for the site. The site's own privacy (a static site on Vercel, no cookies, no
analytics, Vercel's short technical logs) needs a new section in `privacy.md`. That changes the app's text and its
test, so it is Konrad's call (15). Proposed words, **not to be added without him**:
"## this website / rushes.day is a static website hosted by Vercel. It sets no cookies and runs no analytics, ads or
tracking scripts. Vercel keeps short technical logs, such as IP addresses, to run and protect the service."

### 10.3 `_src/support.md` (word for word)

```markdown
# support.

Something not working, or a question this page doesn't answer? Email konrad@konradfischer.com and say what happened.

## get the app

On your iPhone, open rushes.day/get. RUSHES is in beta on TestFlight: it asks you to install Apple's TestFlight app first, then RUSHES. A beta build stops working 90 days after it comes out, so update RUSHES in TestFlight when a new one is there.

## signing in

Sign in with Apple or Google, then pick a username: your name on the Board, and how friends find you. RUSHES is for people 13 and older.

## the daily three

Three new shots every midnight, New York time. Enter one photo for each, and swap it up to three times until 9 PM New York time. Photos with faces can't be entered, and only photos taken that day count.

## your reel

Every night at 9 PM New York time RUSHES makes your reel, about 20 seconds long. You can make it earlier from Home. You need a few photos or clips from that day for a reel to be made. Reels are made with AI, so watch yours before you post it. On a busy night a reel can slip to the next day.

## report and block

Tap ••• on a reel, comment, photo or profile, then Report or Block. While you vote, photos have Report only, because voting is anonymous. Blocking hides you from each other straight away, and you can unblock people in Profile, under Blocked. Reports are looked at within 24 hours.

## delete your account

In the app, tap your picture at the top right of Home to open Profile, scroll to the bottom and tap Delete account. It asks twice, then deletes your account and everything in it: your photos, reels, comments, likes and friends. This can't be undone. You can also email konrad@konradfischer.com and ask.

## privacy and terms

Read the [privacy policy](/privacy) and the [terms of use](/terms).

## contact

konrad@konradfischer.com
```

The contact email is set in PJS 800 28 (a `.big-mail` class on the last section's link). On launch day the "get the
app" paragraph becomes: "On your iPhone, open rushes.day/get. RUSHES is free on the App Store."

This page meets Apple's support-URL needs (rejection playbook section 10): the app's name, the contact email, how to
delete an account, how to report and block, and links to the privacy policy and terms.

### 10.4 `_src/credits.md` (word for word)

```markdown
# credits.

RUSHES is made with the work of these people. Thank you.

## music in the style previews

> "Vicious" Kevin MacLeod (incompetech.com)
> Licensed under Creative Commons: By Attribution 4.0 License
> http://creativecommons.org/licenses/by/4.0/

> "Sneaky Snitch" Kevin MacLeod (incompetech.com)
> Licensed under Creative Commons: By Attribution 4.0 License
> http://creativecommons.org/licenses/by/4.0/

> "Scheming Weasel (faster version)" Kevin MacLeod (incompetech.com)
> Licensed under Creative Commons: By Attribution 4.0 License
> http://creativecommons.org/licenses/by/4.0/

> "Fluffing a Duck" Kevin MacLeod (incompetech.com)
> Licensed under Creative Commons: By Attribution 4.0 License
> http://creativecommons.org/licenses/by/4.0/

Each track is shortened and faded for its 8-second preview.

The nature documentary preview uses Edvard Grieg's Peer Gynt Suite No. 1, Op. 46, I. "Morning Mood", played by the Musopen Symphony. Public domain.

## voices

The voices in the previews are synthetic, made with Kokoro-82M by hexgrad (Apache License 2.0). They are not anyone's real voice.

## pictures

The photos in the previews and on this website are made by AI. No real people, places or brands.

## fonts

Nunito, by the Nunito Project Authors, and Plus Jakarta Sans, by the Plus Jakarta Sans Project Authors, both under the SIL Open Font License 1.1: [Nunito licence](/fonts/Nunito-OFL.txt), [Plus Jakarta Sans licence](/fonts/PlusJakartaSans-OFL.txt).

## trademarks

Apple, the Apple logo, iPhone, App Store and TestFlight are trademarks of Apple Inc., registered in the U.S. and other countries.
```

Each blockquote is a `--fill` tile, radius 12, padding 16, `.t-read`, 12 apart. The URL line is a link.

### 10.5 `404.html` (by hand)

- Nav row.
- H1 (`.t-say`, `--step-6`): **nothing here.** (its stop `data-dot`)
- Line: **The page you wanted isn't on rushes.day.**
- `.btn-grey` link: **Back to RUSHES** (`/`).
- Footer.
- `<meta name="robots" content="noindex">`. No JSON-LD.
- The dot drops onto the stop at load (as everywhere), then `roll-off` takes it away.

---

## 11. Asset commands (`_src/assets.sh`, run from the repo root)

Tools present on this Mac: `avifenc`, `cwebp`, `ffmpeg`, `sips`, `node`, Chrome. Missing: `qrencode`, fontTools. Use
`brew install qrencode` and a venv for fontTools. Run the browser shots through a local HTTP server: on `file://` the
fonts don't load and the shot shows fallback type (found 2026-12-10).

### 11.1 Fonts
```sh
python3 -m venv "$TMPDIR/ft" && "$TMPDIR/ft/bin/pip" install fonttools brotli
U='U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
F=mobile/assets/fonts; O=site/fonts; mkdir -p $O
sub() { "$TMPDIR/ft/bin/pyftsubset" "$F/$1" --flavor=woff2 --unicodes="$U" --layout-features='kern,liga,calt,tnum' --output-file="$O/$2"; }
sub Nunito-Black.ttf nunito-black.woff2
sub PlusJakartaSans_800ExtraBold.ttf jakarta-800.woff2
sub PlusJakartaSans_700Bold.ttf jakarta-700.woff2
sub PlusJakartaSans_600SemiBold.ttf jakarta-600.woff2
```
Copy the two OFL texts from `mobile/assets/fonts/` to `site/fonts/Nunito-OFL.txt` and `site/fonts/PlusJakartaSans-OFL.txt`.
The subset includes U+2022 (•, for "•••" on the support page) through the U+2000–206F range.

### 11.2 Screens
```sh
S=docs/app-store/screenshots/screens; I=site/img; T=$(mktemp -d); mkdir -p $I
for pair in home:rushes-home-daily-three board:rushes-board-photo-contest profile:rushes-profile-your-reels; do
  s=${pair%%:*}; n=${pair#*:}
  for w in 400 800; do
    sips --resampleWidth $w "$S/$s.png" --out "$T/$s-$w.png" >/dev/null
    avifenc -q 60 -s 6 "$T/$s-$w.png" "$I/$n-$w.avif"; cwebp -q 78 "$T/$s-$w.png" -o "$I/$n-$w.webp"
  done
done
for pair in home:rushes-home-daily-three board:rushes-board-photo-contest reel:rushes-reel-of-your-day; do
  sips --resampleWidth 800 "$S/${pair%%:*}.png" --out "$I/${pair#*:}-800.png" >/dev/null
done
```
`style.png` and `friends.png` are never used.

### 11.3 Stills (checked by eye on 2026-12-10: no captions in these frames)
```sh
P=mobile/assets/previews; I=site/img; T=$(mktemp -d)
cut() { ffmpeg -loglevel error -y -i "$1" -vf "select=eq(n\,$2)" -fps_mode passthrough -frames:v 1 "$T/$3.png"; }
cut $P/recap.mp4 148 judge-something-red     # slushie (recap frames 148–151 are clean; 104 has "started at 3")
cut $P/roast.mp4 72 vote-something-red       # hot dog
cut $P/tiktokvoice.mp4 216 vote-a-window     # rain on a bus window
cut $P/recap.mp4 106 vote-your-3-pm          # sneakers on a skateboard (105–106 clean)
crop() { ffmpeg -loglevel error -y -i "$T/$1.png" -vf "crop=540:675:0:$2" "$T/$1-c.png"; }
crop judge-something-red 150; crop vote-something-red 140; crop vote-a-window 140; crop vote-your-3-pm 180
for n in judge-something-red vote-something-red vote-a-window vote-your-3-pm; do
  avifenc -q 60 -s 6 "$T/$n-c.png" "$I/$n-540.avif"; cwebp -q 78 "$T/$n-c.png" -o "$I/$n-540.webp"
  sips --resampleWidth 400 "$T/$n-c.png" --out "$T/$n-400.png" >/dev/null
  avifenc -q 60 -s 6 "$T/$n-400.png" "$I/$n-400.avif"; cwebp -q 78 "$T/$n-400.png" -o "$I/$n-400.webp"
done
```
Look at every output. If a caption shows, step one frame either way. The crop offsets keep the subject: the
slushie's cup, the whole hot dog, the window and the lamp, and the sneakers with the board's nose.

### 11.4 Video and posters
```sh
P=mobile/assets/previews; V=site/video; mkdir -p $V
for s in nature roast recap story oneline; do cp $P/$s.mp4 $V/$s.mp4; cwebp -q 75 $P/$s.jpg -o $V/$s.webp; done
cp $P/tiktokvoice.mp4 $V/robot.mp4; cwebp -q 75 $P/tiktokvoice.jpg -o $V/robot.webp
```
No re-encode: the files are already faststart H.264, and re-encoding saves only ~16%.

### 11.5 Icons
```sh
A=mobile/assets/images/icon.png; T=$(mktemp -d)
sips -Z 32 $A --out $T/i32.png >/dev/null && ffmpeg -loglevel error -y -i $T/i32.png site/favicon.ico
sips -Z 180 $A --out site/apple-touch-icon.png >/dev/null
sips -Z 192 $A --out site/icon-192.png >/dev/null
sips -Z 512 $A --out site/icon-512.png >/dev/null
```
Write `site/icon.svg` by hand (9.4).

### 11.6 QR
```sh
qrencode -l H -t SVG -m 0 -o site/img/get-qr.svg 'https://rushes.day/get'
```
Then, by hand: modules `#14110F` and no background (the tile is cream). Add one circle in the centre, `fill
#FF6A13`, 18% of the code's width across, on a `#F6EFE4` disc 24% across. Scan it with an iPhone from a laptop screen
at the size it shows (96 px). It encodes only the URL. No QR service, no QR library on the page.

### 11.7 Share image
`_src/og.html` is 1200 x 630, ink `#14110F`, with the site's fonts and everything centred in the middle 630 x 630:
- the wordmark and logo row, 44 tall, at y 150;
- 48 below it, "Three shots." / "Every day." in PJS 800 76/76 at -0.035em, cream, with the last stop the orange dot;
- 24 below that, "A daily photo challenge for iPhone." in PJS 700 28, `#A69E94`.

There is no phone and no screenshot. Shoot it:
```sh
python3 -m http.server -d site 8765 &   # stop it afterwards
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --window-size=1200,630 --screenshot=site/og.png http://127.0.0.1:8765/_src/og.html
```
Check it is under 300 KB and that the fonts are the real ones.

---

## 12. Performance budget

| what | budget (compressed) |
|---|---|
| `index.html` with JSON-LD | <= 25 KB |
| `style.css` | <= 20 KB |
| `site.js` + `day.mjs` | <= 12 KB |
| fonts on the first screen (`jakarta-800`, `jakarta-700`, preloaded) | ~20 KB; all four ~44 KB |
| hero screen | 400w AVIF ~24 KB on phones, 800w ~58 KB on desktop |
| **first screen, phone** | **<= 150 KB** |
| **first screen, desktop** | **<= 170 KB** (with the QR tile) |
| whole page before any video plays | <= 700 KB |
| each video | ~550–680 KB, fetched only when it plays |

Targets on a mid-range phone on Slow 4G: **LCP <= 2.5 s, CLS <= 0.1, INP <= 200 ms**. Lighthouse mobile: Performance
>= 95, Accessibility 100, Best Practices 100, SEO 100.

- LCP is the hero phone on phones and the H1 on desktop. The phone is `loading="eager" fetchpriority="high"`. Neither
  fades in from opacity 0. Everything else is `loading="lazy"`.
- CLS: `width`/`height` on every `img` and `video`, size-matched fallback fonts, explicit line heights on display text,
  fixed-width digit boxes, no banners, nothing inserted above content.
- INP: small handlers, transforms only, observers instead of scroll listeners, native `<details>`.
- Posters: two load with the page (`recap.webp` and `nature.webp`, ~38 KB each). The other four load only when chosen.

---

## 13. Accessibility checklist

- [ ] `<html lang="en">`. Skip link first in `<body>`: `<a class="skip" href="#main">Skip to content</a>`, visible on
      focus. Landmarks `header`, `nav`, `main#main`, `footer`.
- [ ] One `h1` per page, then one `h2` per section, with no skipped levels. Sayings that are headings are real `h2`s.
- [ ] Focus ring `outline: 3px solid var(--focus); outline-offset: 3px` on `:focus-visible` (#B8430A on light, 5.15:1;
      #FF6A13 on ink). Never removed.
- [ ] Every control is at least 44 x 44 (chips through `::after`). Buttons are `<button>`, links are `<a>`.
- [ ] Contrast: body 17.7:1 / 16.5:1. Muted 5.57:1 (cream) / 7.11:1 (ink). Orange words use `--accent-text`. Button
      words are ink on orange (6.56:1), never white. Orange stops on cream (2.71:1) are decoration over a real ".".
      Unselected style names are 4.1:1 at 29 px and up (large text).
- [ ] Star row: `role="group"`, each star a button with its full name. The result goes to a polite live region.
- [ ] Styles: `role="radiogroup"` with `role="radio"` buttons, `aria-checked`, roving `tabindex`, Arrow, Home and
      End keys.
- [ ] Clock digits `aria-hidden`, with a static sentence for screen readers. The reel line is in a polite live
      region. The stamp and all flyers are `aria-hidden`.
- [ ] Video: `aria-label` on each. Pause and sound buttons with `aria-pressed` or swapping labels. Nothing plays
      sound without a tap. Every moving thing longer than 5 s can be paused (videos) or is information (the clock).
- [ ] FAQ in `<details>`/`<summary>`, which works with keyboard and screen readers as is.
- [ ] Reduced motion: section 7.2. Reduced transparency: a solid pill. Forced colours: stops in `CanvasText`, and
      buttons get `1px solid ButtonText`.
- [ ] Text in `rem`. 200% zoom works, and there is no horizontal scroll at 320 px wide.
- [ ] Alt text as written in section 4. The QR: **"QR code that opens rushes.day/get on your iPhone."** Logos and
      decorative SVGs are `aria-hidden`, with a text name on their link.
- [ ] Light and dark both checked, and every night section in light mode too.

---

## 14. Test checklist (user flows)

Run each at 390 x 844, 768 x 1024 and 1440 x 900, in light and dark, unless it says otherwise. Use Chrome DevTools
and Safari, and a real iPhone for the items marked (iPhone).

**Load and first screen**
- [ ] Phone: the H1, sub, lede, microcopy and the top of the phone show without scrolling. The pill sits at the
      thumb. There is no second orange button on screen.
- [ ] Desktop: the H1 and button on the left and the whole phone on the right show in one screen. The QR shows only
      with a mouse or trackpad (DevTools: emulate `pointer: coarse` and it goes).
- [ ] The dot leaves the nav logo and lands on "day." once. Reloading mid-page means no flight and a correct "now"
      stop. (iPhone) The flight is smooth in Safari.
- [ ] Throttle to Slow 4G with 4x CPU: LCP <= 2.5 s, CLS <= 0.1, no font jump that rewraps the H1.

**Scroll through**
- [ ] One section stop is orange at a time, and it follows the reading line both ways.
- [ ] Light mode: cream ends and ink begins at `#reel`, a hard edge. `theme-color` turns with it (iPhone Safari bar).
- [ ] Desktop pill: appears when the hero button leaves, turns dark over night sections, hides while `#get`'s button
      is visible, and returns after.
- [ ] Phone pill: hides while `#get`'s button is visible and never covers the footer's last line. (iPhone) The glass
      blurs, and the bar sits above the home indicator.

**Toys**
- [ ] `#judge`: scroll the card in, and it runs "judging." (one hop), then the count to 342, then the line. "Again"
      replays it. It doesn't run again on scrolling back.
- [ ] `#board`: tap stars on three cards. Check the bonus goes +34, +67, +100, then "all caught up.", then "Vote again"
      resets. (iPhone) Slide a finger across the stars and release on one; vertical scrolling that starts outside the
      64 px row is never blocked. Keyboard: Tab and Enter work.
- [ ] `#reel`: the digits tick once a second without width jitter. Skip to 9 PM rolls them to zero, then "ready.",
      then Post. Post squeezes and flies, then POSTED lands at -8deg and the line says "Posted. Your friends can see it."
      "Back to now" restores the live clock. Leave the tab for a minute and come back: the time is right.
- [ ] Time states with `?now=`:
  - `?now=2026-12-10T20:59:50-05:00` flips to ready at 21:00 with the page open.
  - `?now=2026-12-10T21:30:00-05:00` opens ready, with "Tonight's reels are out." and "see you tomorrow."
  - `?now=2026-12-10T23:59:55-05:00` goes back to 21:00:00 and "see you at 9." at midnight.
- [ ] `#styles`: click each style, and the poster and then the video change. Arrow keys move the selection. surprise
      me. picks another style (never the same as current), shows "it picked …", and the logo winks once. Sound stays
      on across changes once turned on. Only one video plays on the page.
- [ ] Video rules: reduced motion or Save-Data shows a poster and play button, with no network request for any `.mp4`
      (check the Network panel). (iPhone) Low Power Mode: the play button shows, not a frozen poster.
- [ ] `#friends`: Nudge blue.kettle, and the ring shakes, then fills 1.4 s later, then "3 of 6 done". Nudge marbles,
      and it only says "Nudged". Invite opens the share sheet (iPhone), and on desktop Chrome it says "Link copied".
- [ ] FAQ: each opens and closes with mouse, touch and keyboard. The plus turns into a cross.

**Call to action**
- [ ] Every Join button and both QR codes go to `/get`. On the deployed preview, `/get` gives a 307 to the TestFlight
      link. (iPhone) Scanning the QR from the laptop opens it.
- [ ] The words match `data-store="beta"`. Set `data-store="live"` locally and every marked place changes.

**Other pages**
- [ ] `/privacy` and `/terms` match `docs/legal/*.md`: `node site/_src/pages.mjs --check` passes. The "On this page"
      stop follows the reading position. On phones, the list is a closed `<details>`.
- [ ] `/support` shows the app name, the email, Delete account, Report and Block, and the links to privacy and terms.
- [ ] `/credits` shows the four credit lines exactly as in `CREDITS.md`. The licence links open the OFL texts.
- [ ] `/nope` serves `404.html` with status 404 and `noindex`. The dot rolls off.
- [ ] `/privacy.html` and `/privacy/` both 308 to `/privacy`.

**No JS, a11y, search**
- [ ] With JS off, every section reads complete (8). The pill shows on phones only. The FAQ works.
- [ ] Keyboard only: the whole page in order, the focus ring always visible, and nothing trapped.
- [ ] VoiceOver (iPhone) on the hero, the star row, the style wheel and the clock: names make sense, and nothing
      reads twice.
- [ ] Reduced motion on: nothing hops, rolls or flies. Presses dim. Colour swaps remain.
- [ ] 320 px wide and 200% zoom: no horizontal scroll.
- [ ] The view source has the title, description, canonical and og tags. validator.schema.org shows no errors. The
      FAQ JSON-LD text equals the page text (a script compares them, or check by eye).
- [ ] The console has no CSP errors on any page.
- [ ] `grep -ri tiktok site/` finds nothing. `grep -n '!' site/*.html site/_src/*.md | grep -v -e '<!' -e '!important'`
      finds no exclamation marks in copy.
- [ ] Lighthouse mobile on every page: Performance >= 95, Accessibility, Best Practices and SEO 100.
- [ ] `node --test site/_src/` passes.

---

## 15. Licensing, launch steps, and Konrad's calls

### 15.1 Licensing (repo rule, `CLAUDE.md`)

Before building, answer the six questions in `docs/licensing/README.md`:
1. Third-party things: Plus Jakarta Sans and Nunito (OFL). The six previews (Kevin MacLeod CC BY 4.0 music, Grieg
   public domain, Kokoro Apache-2.0 voices, AI stills). Four frames cut from those previews. The three app screens
   (the same pictures as the App Store screenshots row). Apple's names. Vercel hosting.
2. Owners and licences: as listed.
3. Commercial public use: OFL yes, with the licence files. CC BY yes, with the credit lines on `/credits` and the
   footer line. Apple's names as words only; the badge only after launch, under Apple's rules.
4. Copies a person, show or brand: no. The name "TikTok" appears nowhere on the site (the style is "robot voice.",
   and the file is `robot.mp4`). The previews' burned-in captions are pixels of an OFL font (row 55); the site doesn't
   name it.
5. Credit lines: the four Kevin MacLeod lines on `/credits`, word for word.
6. Public repo: fonts, previews, clips and the icon are already committed. The screens follow row 58.

Then add this row to `docs/licensing/assets.md`, in the pictures and video table:

```
| rushes.day landing site, 2026-12-10 | `site/` (static, Vercel) | Nunito Black and Plus Jakarta Sans 600/700/800 subset to woff2 (OFL 1.1, licence files served beside them); the six style previews copied as they are, `tiktokvoice` served as `robot` (music CC BY 4.0 with the four credit lines on /credits and a footer line, Grieg public domain, Kokoro Apache-2.0 voices); four AI stills cut from the previews (recap 148 and 106, roast 72, tiktokvoice 216); the app icon and brand SVGs (ours); three raw app screens (home, board, profile; reel only in structured data), the same AI house pictures and made-up names as the App Store screenshots, labelled on the page as samples made by AI; a QR code and UI icons drawn for the site; Apple's names as words only; the word "TikTok" nowhere | ok for fonts, previews, stills, brand, QR and icons; screens follow the App Store screenshots row (Konrad's look); Apple's badge gets its own row on launch day |
```

### 15.2 Before it goes live (not part of this build)

- DNS: rushes.day has no nameservers or records yet. Add `rushes.day` and `www.rushes.day` to the Vercel project,
  set `www` to redirect to the apex, and put Vercel's records in at the registrar.
- App Store Connect today lists `https://www.konradfischer.com/rushes/support` as the Support URL. It serves a working
  support page right now (checked 2026-12-10, status 200), so leave it alone while build 12 is in review. After review:
  Privacy Policy URL `https://rushes.day/privacy`, Support URL `https://rushes.day/support`, Marketing URL
  `https://rushes.day`. Optionally, redirect `konradfischer.com/rushes/*` to rushes.day on his personal site.
- Search Console (Domain property, then submit the sitemap) and Bing Webmaster (import from Google), as in
  `research-seo.md` section 13.

### 15.3 Konrad's calls (defaults in bold, the build goes ahead on them)

1. **The raw app screens on the site** (home, board, profile, and reel in structured data). Row 58 is "unknown until
   Konrad looks". He has since submitted the composed slides with these screens to the App Store. Default: **use them,
   with the footer's "samples made by AI" line**. If he says no: the hero phone shows `video/nature.webp`, the board and
   profile phones are dropped, and `screenshot` leaves the JSON-LD.
2. **Listen to all six previews** (nobody has; `CREDITS.md`). Until then they are muted by default (they already are).
   The roast and robot voice previews use stand-in voices.
3. **"robot voice."** as the site's name for the tiktokvoice style.
4. **A website section in `privacy.md`** (10.2): **not added** until he approves the words. It changes the app's text
   too.
5. **FAQ 11, naming other apps**, for searches like "apps like BeReal". Default: **left out**. Ready if wanted:
   "**Is it like BeReal or 1 Second Everyday?** A bit of both. Like BeReal, your friends post on the same day. Like 1
   Second Everyday, your days add up. But in RUSHES everyone gets the same three shots, photos go up against each
   other on the Board, and every night you get your day back as a reel."
6. **The contact address:** **konrad@konradfischer.com** (as in the privacy policy), or a `hello@rushes.day` forward
   later.
7. **The voting bonus numbers** in the toy (+34, +67, +100) are a simplified picture. Default: **keep, under the
   "samples" line**.

---

## 16. Build order

1. Licensing row (15.1). Then `assets.sh` (11), and look at every image.
2. `style.css` tokens, type and shared pieces. `index.html` as static HTML for all nine sections and the footer, at
   1440, 1024, 768, 390 and 320, light and dark, with no JS. Everything readable, every section stop orange.
3. `_src/pages.mjs`, `page.html`, `support.md`, `credits.md`, and run it. Then `404.html`. Then `vercel.json`, the
   head, the small files and `og.png`. `/privacy` and `/support` are the pages that matter first for the App Store.
4. `day.mjs` and its test. `site.js` in the order of section 8: clock, stops and `dot-drop`, pill, then the acts and
   toys, then the videos.
5. Reduced motion, keyboard, VoiceOver, no-JS, Lighthouse, then section 14 in full, including a real iPhone in
   Safari over `npx serve site` on the LAN or a Vercel preview. Fix and pass again until every box is ticked.

**Never:** "TikTok" anywhere; an exclamation mark; a superlative or buzzword of our own; gradient blobs, grain, glow,
sparkles or emoji; stock photos or real people; a card grid of features; testimonials, ratings, user counts or press
logos; a cookie banner (there are no cookies); `style.png` or the composed slides as page images; a second orange
button on screen; `style=""` or inline `<script>`; scroll listeners; anything that hides content until JS runs.
