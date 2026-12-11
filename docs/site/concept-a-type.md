# rushes.day, concept A: type and the dot lead

Written 2026-12-10 for whoever builds `site/` (plain HTML/CSS/vanilla JS, no build step, Vercel, `cleanUrls`).
Law, in order: `mobile/DESIGN.md` and `mobile/src/theme.ts`, then this file. Facts and limits come from
`docs/site/research-app.md` (what may be claimed), `research-seo.md` (head, JSON-LD, `/get`, images, fonts),
`research-inspiration.md` and `research-niche.md`. Nothing here has been built or rendered yet: every size below is
computed, not measured in a browser.

---

## 0. The idea

**The dot is now.** A page of big words in the app's own faces, where the only thing that moves is the orange dot.
It hops off the logo into the first full stop, lands on each section's sentence as you read down, judges a photo,
climbs the Board, walks the day line to this minute while the clock counts down to 9 PM, picks your style, and at
the bottom flies home into the footer logo, which winks.

One rule makes it buildable and calm: **words stand still, the dot moves.** No heading, paragraph, card or row
fades or rises on scroll. The hero's entrance on load is the one exception.

Phones appear twice (a style preview and a friend's reel). Everything else is type, four of the app's own demo
photos, and the dot.

## 1. The rules of this concept

1. **One orange dot per section.** Each section has exactly one `[data-dot]` target: where "now" is on that
   screen. Every other full stop on the page is drawn in the text colour. The dot sits on the target of the section
   you are reading; the target turns orange when the dot lands. (DESIGN.md rule 4: the dot means something.)
2. **Two voices in type.** Plus Jakarta Sans is the page talking: the H1, every section heading, buttons, caps
   labels. Nunito Black, always lowercase, is the dot talking: only app strings and digits ("judging." "4th."
   "pick a style." "ready." "see you at 9." the countdown, the score, the legal page titles, which the app already
   writes as "privacy policy."). Body text is the system font. Never Nunito for a sentence the app would not say.
3. **One section per screen** at 1440x900 and 390x844 (`min-height: 100svh`), one idea each. Two sections in a
   row never share a composition.
4. **Day, then night.** The first four sections follow the visitor's light or dark setting. From "Your day, cut
   into a reel" to the footer the ground is always the dark set, as the app keeps its reels, camera and style pick
   dark. In light mode the page turns from cream to ink at 9 PM, as a hard cut at the section edge (content cuts).
5. **One orange button per screen.** The hero's button, the floating glass pill's button and the goodbye button
   never show on the same screen (the pill hides while either of the other two is in view).
6. **Nothing a click or tap starts runs past 300 ms.** Acts that scrolling starts may run longer, at most 2.7 s,
   and run once per page view.
7. **Works without the motion.** Every stop is a real "." character in the HTML, every number is written in its
   final state, every section reads in full with no JS and under `prefers-reduced-motion`.
8. **The app's copy rules** (`research-app.md` 5.2): plain words, "you", short sentences, no superlatives, no
   exclamation marks, no emoji, never "TikTok", "about 20 seconds", "9 PM New York time", "our server".

---

## 2. Tokens

The values are `theme.ts`'s. The site adds only what a page needs and the app has no screen for: big sizes, four
larger spacing steps, a reading line height. Copy the `linear()` spring strings verbatim from `research-app.md` 2.5.

```css
/* ---- colour ---- */
:root {
  color-scheme: light dark;
  --bg: #FAF8F5; --surface: #FFFFFF; --fill: #EFECE7; --text: #14110F; --text-muted: #6B635A;
  --line: rgba(20, 17, 15, 0.10); --accent: #FF6A13; --on-accent: #14110F; --accent-text: #B8430A; --red: #C62828;
  --shadow: 0 8px 32px rgba(20, 17, 15, 0.08);       /* the one shadow; iOS's radius 24 reads like CSS 32 */
  --focus: #B8430A;
  --glass: rgba(250, 248, 245, 0.72); --glass-edge: rgba(20, 17, 15, 0.08);
  --stop: var(--text);                               /* a full stop that is not the dot right now */
  --cream: #F6EFE4; --ink: #14110F; --bezel: #0B0908;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #14110F; --surface: #211C19; --fill: #2C2622; --text: #F6EFE4; --text-muted: #A69E94;
    --line: rgba(246, 239, 228, 0.14); --accent-text: #FF6A13; --red: #FF3B30; --shadow: none; --focus: #FF6A13;
    --glass: rgba(33, 28, 25, 0.60); --glass-edge: rgba(246, 239, 228, 0.14);
  }
}
/* Night sections, photo cards, video and the phone: always the dark set (theme.ts videoChrome). */
[data-ground="night"], .on-video {
  color-scheme: dark;
  --bg: #14110F; --surface: #211C19; --fill: #2C2622; --text: #F6EFE4; --text-muted: #A69E94;
  --line: rgba(246, 239, 228, 0.14); --accent-text: #FF6A13; --red: #FF3B30; --shadow: none; --focus: #FF6A13;
  --glass: rgba(33, 28, 25, 0.60); --glass-edge: rgba(246, 239, 228, 0.14);
  background: var(--bg); color: var(--text);
}
::selection { background: rgba(255, 106, 19, 0.28); }   /* what you select is orange, as in the app */

/* ---- faces (self-hosted woff2, research-seo.md 10.4, with its size-matched fallbacks) ---- */
--font-display: "Nunito", "Nunito Fallback", ui-rounded, sans-serif;           /* weight 900 only */
--font-title: "Plus Jakarta Sans", "Jakarta Fallback", system-ui, sans-serif;  /* 600, 700, 800 */
--font-body: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;

/* ---- type: the app's scale, unchanged ---- */
hero 800 34/40 -0.8px · heading 800 28/34 -0.5px · title 700 22/28 -0.3px · button 700 17/22
label 600 13/18 +1px CAPS · body 400 17/22 · subhead 400 15/20 · caption 400 13/18

/* ---- type: the site's big sizes (390 → 1440, clamp lower bound is the phone size) ---- */
--t-mega:     800 clamp(48px, 8.9vw, 128px)/1.04 var(--font-title);   letter-spacing: -0.035em;  /* the H1 */
--t-headline: 800 clamp(40px, 6.7vw, 96px)/1.04 var(--font-title);    letter-spacing: -0.03em;   /* section H2 */
--t-shots:    800 clamp(44px, 8.4vw, 120px)/1.0 var(--font-title);    letter-spacing: -0.035em;  /* today's three */
--t-sub:      700 clamp(22px, 1.94vw, 28px)/1.2 var(--font-title);    letter-spacing: -0.01em;   /* H1 second line */
--t-say:      900 clamp(48px, 7.8vw, 112px)/1.0 var(--font-display);  letter-spacing: -0.0156em; /* the dot's words */
--t-say-xl:   900 clamp(64px, 13.3vw, 192px)/0.98 var(--font-display);                          /* see you at 9. */
--t-clock:    900 clamp(72px, 13.9vw, 200px)/1.0 var(--font-display);                           /* countdown */
--t-rank:     900 clamp(80px, 11.1vw, 160px)/1.0 var(--font-display);                           /* 4th. */
--t-score:    900 64px/1.0 var(--font-display);                                                 /* 342 */
--t-wheel:    900 clamp(30px, 3.6vw, 52px)/1.15 var(--font-display);                            /* style names */
--t-lede:     400 clamp(17px, 1.39vw, 20px)/1.45 var(--font-body);
--t-read:     400 17px/26px var(--font-body);                         /* FAQ answers, legal pages */

/* ---- space ---- */
--space-xs: 4px; --space-s: 8px; --space-m: 12px; --space-l: 16px; --space-xl: 24px; --space-xxl: 32px;  /* app */
--space-3xl: 48px; --space-4xl: 64px; --space-5xl: 96px; --space-6xl: 128px;                            /* site */
--side: clamp(20px, 5.5vw, 80px);                     /* 20 on a phone, as the app; 80 at 1440 */
.wrap { width: min(1200px, 100% - 2 * var(--side)); margin-inline: auto; }   /* 1440: edges at x 120 and 1320 */
section { min-height: 100svh; padding-top: clamp(72px, 8.9vw, 128px);
          padding-bottom: max(96px, 88px + env(safe-area-inset-bottom)); }   /* clears the phone's glass bar */
grid: 12 columns, gap 24 at >= 1024; 6 columns, gap 16 at 768-1023; one column under 768.

/* ---- shape and controls ---- */
--r-tile: 12px; --r-card: 24px; --r-pill: 999px;
--h-main: 56px; --h-pill: 48px; --h-chip: 36px; --hit: 44px;   /* chips get a 44px hit area: ::after inset -4px */

/* ---- motion ---- */
--ease: cubic-bezier(0.22, 1, 0.36, 1); --ease-fly: cubic-bezier(0.45, 0, 0.2, 1);
--dur-press: 80ms; --dur-swap: 140ms; --dur-screen: 240ms;
--spring-snap: linear(...) 380ms; --spring-object: linear(...) 590ms; --spring-ready: linear(...) 800ms;
```

**The stop.** Every full stop that can be the dot is drawn, not typed, so the dot that flies is the same circle it
lands on (the app's `STOP` box from `ui.tsx`):

```html
<span class="stop" data-dot><span>.</span></span>
```
```css
.stop { display: inline-block; position: relative; width: 0.272em; }
.stop > span { color: transparent; }                        /* the real "." stays for copy, search, screen readers */
.stop::before { content: ""; position: absolute; left: 0.038em; bottom: -0.006em;
                width: 0.195em; height: 0.195em; border-radius: 50%; background: var(--stop); }
.stop.is-now { --stop: var(--accent); }
html:not(.js) .stop[data-dot] { --stop: var(--accent); }    /* no JS: each section's target is orange */
@media (forced-colors: active) { .stop::before { background: CanvasText; } }
```

Stops that are never the dot ("Three shots." in the H1, FAQ question marks) are plain characters in the text colour.

---

## 3. The page, top to bottom

Ten blocks. Each says its id, its ground, its dot target, the desktop layout at 1440x900 (the wrap runs x 120 to
1320), the phone layout at 390x844 (the wrap runs x 20 to 370), every word, the pictures, and what moves.

The day: `#top` cream, `#today` cream, `#judge` cream, `#board` cream. The night: `#reel`, `#styles`, `#friends`,
`#questions`, `#get`, footer, all ink. (In dark mode all of it is ink; see section 7.)

### 3.1 `#top`, the hero. Ground: day. Dot target: the H1's last stop.

Desktop:

```
 y 0   ┌ RUSHES ●◠ ─────────────────────────────────────────────── YOUR REEL IN  07:09:28 ┐ nav row, 72 tall
 y 200 │ Three shots.                                                                     │ --t-mega 128/133
       │ Every day●                                                                       │
 y 490 │ A daily photo challenge for iPhone.                                              │ --t-sub 28, ink
 y 534 │ Shoot the same three things as everyone else, see how they score                 │ --t-lede 20/29,
       │ on the Board, and get your day back as a reel every night.                       │ muted, max 34em
 y 626 │ [  Join the beta on TestFlight  ]   Free. iPhone only.                           │ main 56; caption
       │                                     Opens in Apple's TestFlight app.             │ 13/18 muted
 y 900 └──────────────────────────────────────────────────────────────────────────────────┘
```

- Content starts 128 below the nav row. H1 to `--t-sub` line: 24. Sub to lede: 12. Lede to button: 40. Button to
  its caption: 16 to the right, vertically centred (two lines).
- Everything is left-aligned on the wrap's left edge. The right half stays empty on purpose: the words carry it.
- The H1 holds both lines so it names the category (SEO, and the taste skill's rule):
  `<h1><span class="mega">Three shots. Every day<span class="stop" data-dot><span>.</span></span></span>
  <span class="sub">A daily photo challenge for iPhone.</span></h1>` with `.mega` and `.sub` as `display: block`.
  Only the second stop is the dot, as on App Store slide 1.

Phone: nav row 60 (44 + 8 top + 8 bottom); content starts 48 below it. H1 48/50 on two lines ("Three shots." is
about 300 wide at 48). Sub 22/26. Lede 17/25, three lines. Button full width (350 x 56), caption under it, 8 below,
one line: "Free. iPhone only. Opens in Apple's TestFlight app." The button's bottom lands near y 470: well inside
the first screen.

Copy, all of it: "Three shots. Every day." / "A daily photo challenge for iPhone." / "Shoot the same three things as
everyone else, see how they score on the Board, and get your day back as a reel every night." / button "Join the
beta on TestFlight" (an `<a href="/get">`) / "Free. iPhone only. Opens in Apple's TestFlight app."

Pictures: none. The LCP element is the H1 text, so the first screen is about 40 KB.

Moves: `hero-rise` then `dot-drop` (section 5).

### 3.2 `#today`, today's three. Ground: day. Dot target: the stop after the third shot.

The day's real three, as the app shows them, set as large as the page allows. It changes at midnight New York time.

Desktop:

```
 y 128  TODAY'S THREE   THURSDAY, DECEMBER 10                                 h2, label 13 caps, muted
 y 178  THING    something red                                                --t-shots 120/120, ink
 y 310  PLACE    a window
 y 442  MOMENT   your 3 pm●
 y 626           The same three shots for everyone,      No faces, please. Hands, backs,
                 new every midnight, New York time.      shadows and pets are fine.
                 Tap for a photo, hold for a clip.
```

- Rows are a grid: column 1 to 2 for the caps label, 3 to 12 for the words, `align-items: baseline`, row gap 12.
  Long days wrap ("something taped together" goes to two lines; `text-wrap: balance`).
- The two short paragraphs sit 64 under the last row, in columns 3 to 7 and 8 to 12, `--t-read`, `--text`.

Phone: the H2 row, then each shot as its caps label (13) with the words under it (44/44, gap 4 between label and
words, 20 between shots), then the two paragraphs stacked 24 apart.

Copy: H2 "Today's three" (in the HTML in sentence case, shown in caps by CSS) with the date as a `<time>` beside it
in the same style. Labels "Thing", "Place", "Moment". Shot words from the list (below). "The same three shots for
everyone, new every midnight, New York time. Tap for a photo, hold for a clip." / "No faces, please. Hands, backs,
shadows and pets are fine."

The words: the static HTML carries 10 December 2026 (something red / a window / your 3 pm). `site.js` keeps the 30
rows of words from `mobile/src/lib/shots-list.ts` (words only) and picks today's row with the app's own rule
(`dayIndex` in `mobile/src/lib/shots.ts`: days since 2026-01-01 UTC, mod 30) for the New York date. At New York
midnight with the page open, the three swap (`shots-swap`).

### 3.3 `#judge`, the AI judge. Ground: day. Dot target: the stop at the end of the judge's line.

Desktop: words left (columns 1 to 6), the card right (columns 8 to 12, the card 440 wide, right edge on the wrap).

```
 y 128  An AI judge                                   ┌──────────── 440 x 550, radius 24 ┐
        scores every                                  │ THING                            │
        photo.                                        │ something soft                   │
 y 452  Out of 400, with one line about it.           │        (dog asleep on a sofa)    │
        Then everyone votes on the Board.             │                                  │
                                                      │ 342 OF 400                       │ score 64, label 13
                                                      │ That dog has clearly earned      │ body 17/22, cream 80%
 y 678                                                │ this nap●                        │
                                                      └──────────────────────────────────┘
```

- H2 `--t-headline` 96/100, three lines (300). Paragraph 24 under it, `--t-read`, max 30em.
- The card's top is level with the H2's top. Photo `object-fit: cover`, 4:5 crop of the 9:16 still. Inside: 24
  padding; top: caps label (cream, 13) and the shot words (title 22, cream); bottom: the score row (Nunito 64 digits,
  "OF 400" label baseline-aligned 8 to the right), then the judge's line 8 under it. Under the bottom 55% a photo
  shade for legibility, the same job as the app's card shade: `linear-gradient(to top, rgba(20,17,15,.72),
  rgba(20,17,15,0) 55%)`. It is a shade on a photo, not a background decoration. `--shadow` under the card, light
  mode only. All text on the card uses the dark set (`.on-video`).
- The card is not a link and does not move on hover.

Phone: H2 40/42 (three lines), paragraph, then the card full width (350 x 438) 32 below.

Copy: H2 "An AI judge scores every photo." / "Out of 400, with one line about it. Then everyone votes on the Board." /
card label "Thing", words "something soft", score "342", "of 400", line "That dog has clearly earned this nap."
(the onboarding Judge's own score and line). While the act runs, the score slot reads "judging." first.

Picture: `mobile/assets/clips/clip1.jpg` (AI demo still, cleared in `assets.md`). Alt: "A golden retriever asleep
on its back on a sofa."

Moves: `act-judge` (section 5).

### 3.4 `#board`, vote. Ground: day. Dot target: the stop of the rank line ("4th●").

A toy: rate three photos with the app's five star words and watch your rank climb.

Desktop: the toy left (columns 1 to 5), words right (columns 7 to 12). The mirror of `#judge`.

```
 y 128  ┌────── 440 x 550 card ─────┐           Vote on
        │ MOMENT                    │           everyone's
        │ before the first bite     │           photos.
        │      (pancakes)           │   y 452   Photos come with the shot's words, never a
        │                           │           name. Voting fair adds up to 100 points to
        └───────────────────────────┘           each of yours. At 9 PM New York time the
          └ two cards peek under it ┘           Board is final.
 y 734  (not for me) (okay) (nice) (great) (love it)   y 600  YOU, ON THE BOARD
                                                              4th●                    --t-rank 160
                                                              Rate these three to climb.
```

- The stack: the front card 440 x 550; the second card behind it at `translateY(16px) scale(0.95)`, the third at
  `translateY(32px) scale(0.90)`, both visible only as two bottom edges. Same card anatomy as the judge's, minus the
  score. Light-mode shadow under the front card only.
- Under the stack, 48 below the last peeking edge: a `role="radiogroup"` labelled "Rate this photo" of five chips,
  36 tall, padding 0 16, PJS 700 15, `--fill` with ink words; the pressed one goes orange with ink words (DESIGN
  rule 8). Gap 8, one row.
- Right column: H2 `--t-headline` three lines, paragraph 24 under it, then 48 down the rank block: label (13 caps,
  muted), the rank in Nunito 160 with the dot as its stop, and one body line under it, 8 below.

Phone: H2, paragraph, rank block (rank at 80), then the stack full width (350 x 438), then the chips, which wrap to
two rows (three, then two), gap 8, each with its 44 hit area.

Copy: H2 "Vote on everyone's photos." / "Photos come with the shot's words, never a name. Voting fair adds up to 100
points to each of yours. At 9 PM New York time the Board is final." / label "You, on the Board" / rank "4th." then
"3rd." "2nd." "1st." / line under the rank: "Rate these three to climb." and, at 1st, "You won this one. Take a bow."
(the app's own words) / chips "not for me", "okay", "nice", "great", "love it" (the app's star words) / card 1
"Moment" "before the first bite" / card 2 "Thing" "what's on your desk" / card 3 "Place" "under your feet" / after
the third rating the stack's place shows "all caught up." (Nunito 48, its stop in the text colour: it is not the
dot) and a quiet button (orange words, 44 tall) "Rate them again", which resets the toy to 4th.

Live region (polite, visually hidden): "You're 3rd." and so on.

Pictures: `mobile/assets/clips/clip2.jpg` (alt "A stack of pancakes on a plate."), `clip3.jpg` (alt "Feet in white
socks up on a desk in front of a monitor."), `clip4.jpg` (alt "A bedroom floor with clothes, a laundry basket and a
guitar."). All AI demo stills, cleared. The FAQ says the page's photos are made by AI (3.8, question 6).

Moves: `vote` (section 5).

### 3.5 `#reel`, 9 PM. Ground: night (always ink from here). Dot target: the "now" dot on the day line.

The page turns to night. The dot leaves the headings and becomes the clock.

Desktop:

```
 y 128  Your day, cut                                                          --t-headline 96, cream
        into a reel.
 y 352  At 9 PM New York time, RUSHES cuts your photos and clips into a reel of about 20 seconds.
        Or make it early, any time before.                                     --t-read, muted
 y 452  YOUR REEL IN
 y 476  07:09:28                                                               --t-clock 200, cream
 y 724                                  NOW
        ●━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━●─────────────────────────────────────○ 2px line, 1200 wide
        MIDNIGHT                                                          9 PM
        new three.                                                        results are in.
```

- The day line is today in New York from midnight (left end) to 9 PM (right end). The walked part, from the left
  end to the dot, is 2px `--accent`; the rest is 2px `rgba(246,239,228,0.32)` (the app's `edge.cream`). Ends are 8px
  circles in the same colours (the left end orange once the day has started, the right end hollow until 9 PM).
- The "now" dot: a 24px circle (`data-dot`, `.day-now`) at `left: calc(var(--day) * 100%)`, centred on the line;
  `--day` = seconds since New York midnight / 75,600, clamped 0 to 1, updated every minute. "NOW" (label 13 caps,
  `--accent-text`) sits 8 above it, centred.
- Labels under the ends, 12 below the line: a caps label (13, muted) over one line in the body face (subhead 15/20,
  cream, lowercase with its period, as the app's notifications are). Left-aligned under the left end, right-aligned
  under the right end.
- The countdown: label "YOUR REEL IN" (13 caps, muted), 8 above the digits. Digits are Nunito 900 in fixed boxes,
  each 0.62em wide, colons 0.28em (the app's `Countdown`), `font-variant-numeric: tabular-nums` as a backup.
- Between 9 PM and midnight New York time: the label reads "TONIGHT'S REEL", the digits are replaced by "ready."
  (Nunito, same size), the dot sits on the right end, "NOW" stays over it, and the 9 PM end fills orange. The dot
  target moves to "ready."'s stop and the line's dot becomes a plain orange end.

Phone: H2 40 (two lines), paragraph, countdown at 72 (about 308 wide), the day line 350 wide with the two end
labels in two lines each and "NOW" over the dot; when "NOW" would touch an end label (the dot within 64px of an
end) it moves above the line on the other side of the dot.

Copy: H2 "Your day, cut into a reel." / "At 9 PM New York time, RUSHES cuts your photos and clips into a reel of about
20 seconds. Or make it early, any time before." / "Your reel in" / "Tonight's reel" / "ready." / "Now" / "Midnight"
"new three." / "9 PM" "results are in." (the app's 9 PM notification title). Screen-reader text in place of the
ticking digits (visually hidden, static): "Reels are made at 9 PM New York time." The digits carry
`aria-hidden="true"`.

Moves: `act-day`, `clock-tick`, `ready` (section 5).

### 3.6 `#styles`, pick a style. Ground: night. Dot target: the bullet of the selected style.

The app's style wheel, set as type, with the real previews.

Desktop: words left (columns 1 to 7), the preview right (columns 9 to 12, a 9:16 card 320 x 569, vertically centred
on the list).

```
 y 128  pick a style.                                                 ┌── 320 x 569, radius 24 ┐
 y 264  Each style has its own voice, music and pace.                 │                        │ (o)(||) glass
        Pick one, or let RUSHES pick.                                 │   recap preview,       │ 44px, 12 in
 y 340     surprise me.                                               │   playing, muted       │
           nature documentary.                                        │                        │
           roast.                                                     │                        │
           robot voice.                                               │                        │
        ●  recap.                                                     │                        │
           your day cut to music, with a few small captions.          │                        │
           storytime.                                                 └────────────────────────┘
           one line.
```

- The H2 is "pick a style." in `--t-say` (the app's own heading, its stop in the text colour: the dot is the
  bullet below, not the heading).
- The list: seven `<button role="radio">` in a `role="radiogroup"` labelled "Reel styles". Names `--t-wheel` 52/60.
  Names are indented 0.62em from the wrap edge; the bullet (the dot, 0.32em across) sits in that gutter at the wrap
  edge, centred on the name's x-height. Unselected names: `rgba(246,239,228,0.45)` (about 4.1:1 on ink, enough for
  text this large); selected: cream. Hover (fine pointer): unselected names to 0.70. The selected style's one line
  shows under its name (body 17/22, cream 80%, 4 above, 12 below), pushing the names under it down; no other line
  shows.
- Up and down arrows move the selection (and wrap), Home and End jump, as a wheel would.
- The preview card: two stacked `<video muted playsinline loop preload="none">` (the showing one and the incoming
  one), `poster` set, radius 24, `object-fit: cover`. Over it, top right, 12 in from the edges, two glass buttons
  44 x 44 (round, `backdrop-filter: blur(20px) saturate(1.6)` on `rgba(20,17,15,0.4)`, cream icons drawn as inline
  SVG, 2px strokes): sound (`aria-pressed`, labels "Turn sound on" / "Turn sound off") and pause ("Pause preview" /
  "Play preview"). Gap 8 between them.
- Default selection: recap (music only, no stand-in voice; the skateboarder still is not used elsewhere).

Phone: H2 48, the line, then the preview at 4:5 (350 x 438, `object-fit: cover`: the burned-in captions sit in the
middle of the frame and survive the crop), then the list at 30/35. The section runs a little over one screen.

Copy: H2 "pick a style." / "Each style has its own voice, music and pace. Pick one, or let RUSHES pick." / the
names and lines, from the app's picker:

| name | line under it | preview |
|---|---|---|
| surprise me. | nothing picked: RUSHES chooses from your day. | all six in turn |
| nature documentary. | an old british narrator follows your day like it is rare wildlife. | nature |
| roast. | a friend roasts your day to its face, with love. | roast |
| robot voice. | the flat robot voice reads out the best bits of your day. | robotvoice (the tiktokvoice file, renamed) |
| recap. | your day cut to music, with a few small captions. | recap |
| storytime. | a friend tells your day out loud, like a story they could not wait to tell. | story |
| one line. | one line up top, then your day plays to music. | oneline |

Video labels (`aria-label`): "Recap style, 8-second preview" and so on.

On "surprise me.": the bullet grows its wink and becomes the logo (the app's wheel does this), the preview plays
the six in turn, one per 8-second loop, and the logo winks at each change.

Moves: `style-pick`, `surprise`, `preview` (section 5). Credits: none on this screen (no captions); the footer line
and `/credits`.

### 3.7 `#friends`, friends' days. Ground: night. Dot target: the H2's stop.

Desktop: the phone left (columns 1 to 5, the phone 300 wide), words and list right (columns 7 to 12). The mirror of
`#styles`.

```
 y 131  ┌─ phone 300 x 638 ─┐        See your
        │ reel.png:         │        friends' days●
        │ two skateboards,  │ y 360  Who got all three today, who needs a nudge, and their
        │ "nobody landed it"│        reels once they post them. Yours line up on your profile.
        │                   │ y 460  (ring p) paper.boat     all three today
        │                   │        (ring n) night.owl      all three today
        │                   │        (ring b) blue.kettle    2 of 3 today         (Nudge)
        └───────────────────┘        (ring m) marbles        none yet today       (Nudge)
```

- The phone: the custom bezel from `docs/app-store/screenshots/screenshots.html`, scaled: outer 300 x 638, padding
  4.6 (1.53% of width), radius 45.6 (15.2%), fill `--bezel` #0B0908, `box-shadow: 0 0 0 3px #3A332E` (on ink). The
  screen inside: radius 41 (14.1% of the screen's width), the image `object-fit: cover`. Vertically centred.
- The list: plain rows, a `--line` hairline between them, row height 72. Each row: the ring (48 across, three arcs,
  stroke 3, gap between arcs 2.3x the stroke, round caps, starting at 12 o'clock; lit arcs `--accent`, unlit cream at
  35%: the app's `Ringed`) round an initial on `--fill` (Nunito 900 22, cream); 16 gap; name (title 22 PJS 700) over
  status (subhead 15, muted); a Nudge chip at the right edge for the two behind (36 tall, `--fill`, PJS 700 15,
  padding 0 16). Tap: the chip reads "Nudged" and dims to `--text-muted` (140 ms swap). The initials circles are
  `--fill`, not the app's per-user colours (two colours only).

Phone: H2 40, paragraph, the list (rows full width), then the phone 260 wide centred, 32 below.

Copy: H2 "See your friends' days." / "Who got all three today, who needs a nudge, and their reels once they post
them. Yours line up on your profile." / rows: "paper.boat" "all three today"; "night.owl" "all three today";
"blue.kettle" "2 of 3 today"; "marbles" "none yet today" / chip "Nudge", after a tap "Nudged". Rings: 3, 3, 2, 0 lit.

Picture: `docs/app-store/screenshots/screens/reel.png` (needs Konrad's look, see risks; fallback below). Alt: "A
friend's reel in RUSHES: two skateboards against a fence, captioned nobody landed it."

### 3.8 `#questions`, questions. Ground: night. Dot target: the H2's stop.

Desktop: the H2 in columns 1 to 4, `position: sticky; top: 128px`; the list in columns 5 to 12 (about 790 wide).
Closed, the ten rows fit one screen; the section grows as answers open.

- Each question is a `<details>`: `<summary>` PJS 700 22/28, cream, padding 20 0, min-height 68, a `--line`
  hairline above each row and under the last. At the right edge a plus drawn with two 2px bars, 20 across, cream;
  open, it turns 45 degrees into a cross (140 ms `--ease`). The answer: `--t-read`, `--text-muted` (7.1:1 on ink),
  max 40em, padding 0 0 24. The answer appears at once, no height animation (content cuts).
- Hover (fine pointer): the summary's words go to `--accent-text`.

Phone: H2 40, not sticky; summaries 19/24, min-height 56.

Copy: H2 "Questions." Then, word for word (the same words go into the `FAQPage` JSON-LD):

1. **What is RUSHES?** An iPhone app. Every day everyone gets the same three shots to take: a thing, a place, a
   moment. An AI judge scores each photo, everyone votes on the Board, and at night RUSHES cuts your day's photos and
   clips into a reel of about 20 seconds, in a style you pick.
2. **When do the three shots change?** At midnight, New York time. You can swap a photo up to three times a day. At
   9 PM New York time the Board is final.
3. **How is my photo scored?** An AI judge scores it out of 400 and writes one line about it. Votes add up to 500,
   and voting fair adds up to 100. Nobody sees whose photo they are voting on.
4. **Who can see my photos?** A photo you enter for one of the day's three is public: everyone signed in to RUSHES
   can see it and vote on it. Photos with faces can't be entered. Your reel is yours until you post it; then your
   friends can watch it. Every photo, reel, comment and profile can be reported.
5. **Do my photos and videos leave my phone?** You choose where your reel is made. On our server, the photos and
   videos in it go up, become a reel, and are deleted once it's made. With Words only, just a few words about each
   one leave your phone. With Your phone, your phone makes the whole reel and only the words it says go out to be
   voiced. Words only and Your phone need iOS 26. A photo you enter for the day's three is always uploaded.
6. **What are house players?** House players enter every day, so the Board is never empty. Their photos are made by
   AI, and so are the photos on this page.
7. **Is RUSHES free?** Yes. No ads and no tracking. Points are just for fun: there are no prizes, points have no money
   value, and Apple is not a sponsor.
8. **Is there an Android version?** Not yet. RUSHES is for iPhone.
9. **How do I get it?** Join the beta on TestFlight: open rushes.day/get on your iPhone. It installs Apple's
   TestFlight app first, then RUSHES.
10. **How do I delete my account?** In the app, go to Profile, then Delete account. It asks twice, then removes your
    account and everything in it. You can also email konrad@konradfischer.com.

Question 8 says "for iPhone" without a version on purpose: `research-seo.md` says iOS 16.4 but `research-app.md`
does not confirm it; add the version once checked in `app.config.js`.

### 3.9 `#get`, goodbye. Ground: night. Dot target: the stop of "see you at 9".

Desktop:

```
 y 128  see you                                                    --t-say-xl 192, cream
        at 9●
 y 536  Free, for iPhone. Today's three are waiting.                --t-read, muted
 y 600  [  Join the beta on TestFlight  ]  Opens in Apple's            ┌ 136 x 136 ┐  Scan with your
                                           TestFlight app.             │  QR code  │  iPhone camera.
                                                                       └───────────┘
```

- The QR (desktop with a fine pointer only, `@media (min-width: 1024px) and (pointer: fine)`): a `--cream` tile,
  radius 12, padding 12, holding `img/get-qr.svg` (112 x 112, ink modules, the logo dot in the centre, error
  correction H; made once with `qrencode`, never a QR service). Its right edge on the wrap's right edge, its top
  level with the button's top; the line "Scan with your iPhone camera." (caption 13, muted) sits to its left, 16
  away, vertically centred. Alt: "QR code that opens rushes.day/get on your iPhone."
- Between 9 PM and midnight New York time "see you at 9." reads "see you tomorrow." (140 ms swap).

Phone: "see you / at 9." at 64, line, button full width, caption under it. No QR.

Copy: "see you at 9." (or "see you tomorrow.") / "Free, for iPhone. Today's three are waiting." / button "Join the
beta on TestFlight" / "Opens in Apple's TestFlight app." / "Scan with your iPhone camera."

### 3.10 The footer. Ground: night. Dot target: the footer logo's dot (the dot goes home).

Desktop:

```
 y +96   RUSHES ●◠                    the wordmark and logo as one SVG row, 1200 wide (162 tall)
 y +306  Privacy  Terms  Support  Credits                              konrad@konradfischer.com
 y +354  © 2026 Konrad Fischer.
         Music in the style previews by Kevin MacLeod (incompetech.com), CC BY 4.0, and Grieg, public domain. Credits
         Apple, iPhone and TestFlight are trademarks of Apple Inc.
```

- The big mark: `wordmark.svg` (482.4 x 100) then a gap of 0.29 of its height, then `logo.svg` (230 x 100), all in
  one inline SVG scaled to the wrap's width: ratio 7.41:1, so 1200 x 162 at 1440 and 350 x 47 on a phone. Wordmark
  and dot `--accent`; the wink stroke `--text` (cream here).
- Links row 48 under it: PJS 600 15, cream, gap 24, each 44 tall; the email at the right edge, same style. Links
  underline on hover (the underline draws, 240 ms). Under it, 24 down, three caption lines (13/18, muted), 4 apart;
  "Credits" at the end of the second line is a link to `/credits`.
- Padding bottom 48, plus the phone bar's height on phones.

Phone: the mark 350 wide; links as a 2 x 2 grid (44 tall each), the email under them; the caption lines wrap.

Copy: "Privacy" "Terms" "Support" "Credits" / "konrad@konradfischer.com" / "© 2026 Konrad Fischer." / "Music in the
style previews by Kevin MacLeod (incompetech.com), CC BY 4.0, and Grieg, public domain." + link "Credits" / "Apple,
iPhone and TestFlight are trademarks of Apple Inc."

Moves: `home` (section 5).

---

## 4. Nav

**The row** (top of every page, not sticky): the wrap, min-height 44, padding 14 top and bottom on desktop (72
tall), 8 on a phone (60 tall). Left: one link to `/` (label "RUSHES, home") holding the wordmark 132 x 27.4, a gap of
8, and the logo 63 x 27.5 (the app's `Header` proportions, the same size on every width). Right: the mini clock,
label "YOUR REEL IN" (13 caps, muted) over the digits (Nunito 22/24, ink), right-aligned, stacked, `aria-hidden`
with the same visually hidden sentence as `#reel`. After 9 PM New York time: "TONIGHT'S REEL" over "ready."

**The glass pill** (the app's Home drops one when you leave page 1):

- Desktop (>= 768): fixed, top 16, its right edge on the wrap's right edge; height 64, padding 8 8 8 20, radius
  pill, `--glass` with `backdrop-filter: blur(20px) saturate(1.6)`, 1px `--glass-edge`. Inside, left to right: the
  logo 20 tall (a link to `#top`, "Back to the top"), 16 gap, the mini clock (label 13 over digits 17), 20 gap, the
  orange button "Join the beta on TestFlight" at 48 tall (the pill control height: the one place the main button is
  48, because it sits inside a 64 pill).
- Phone (< 768): fixed, bottom `12px + env(safe-area-inset-bottom)`, left and right 12, height 64, padding 8; the
  orange button full width, 48 tall, same label. No clock (no room, and `#reel` has it).
- It shows when the hero's button has left the screen, and hides while `#get`'s button is on screen (one orange
  button per screen). It never fades: it drops in from `translateY(-120px)` (desktop) or `+120px` (phone) on
  `--spring-snap` and leaves the same way in 140 ms `--ease` (glass is never faded, `research-app.md` 2.3).
- The clock inside hides (`visibility`, 140 ms) while `#reel` is on screen: one countdown per screen.
- Over night sections the pill takes the dark set: an IntersectionObserver on `[data-ground]` sections under the
  pill's position toggles `.on-video` on it. Without `backdrop-filter` support: solid `--bg` instead of `--glass`.
- `meta[name="theme-color"]` follows the ground under the top edge (#FAF8F5 or #14110F), so Safari's bar turns
  with the page.

No menu, no other links: the page is one scroll, and the footer holds the rest.

---

## 5. Motion

Every name below is a CSS class or a function in `site.js`. All of it is `transform` and `opacity` only (and one
`background-color` on the stop). Under `prefers-reduced-motion: reduce` each line's fallback applies, and the app's
rule holds: presses dim to 0.6 instead of shrinking, nothing hops, rolls or flies.

### 5.1 The traveller

One element moves between targets: `<div class="traveller" aria-hidden="true">`, `position: fixed; top: 0; left:
0; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; background: var(--accent);
pointer-events: none; z-index: 50; visibility: hidden; will-change: transform`.

- **Which target is "now":** one IntersectionObserver on the sections with `rootMargin: "-35% 0px -64% 0px"` (a
  thin band 35% down the screen). The section crossing it is current; its `[data-dot]` is the target. The footer
  counts as a section.
- **`fly(target, { ms, lift })`:** start from the traveller's current spot, or if hidden from the current target's
  circle (from the nav logo's dot for the very first flight). Each frame (rAF), read the target's
  `getBoundingClientRect()` (it moves while you scroll) and place the traveller: progress `t` over `ms`, eased `e`
  (use easeInOutCubic as the stand-in for `--ease-fly`; ponytail: no bezier solver), position `a + (b - a) * e`, lift
  `-4 * h * t * (1 - t)` with `h = lift ?? min(120, 0.25 * distance)`, size `d = da + (db - da) * e` as `scale(d /
  40)`, stretched in the air by `scaleX(1 - 0.08 sin(pi t)) scaleY(1 + 0.10 sin(pi t))`. Default `ms` 450 (the app's
  making-screen hop), 280 when the distance is under 200px. A new target mid-flight starts a new flight from where
  it is (no queue).
- **`land(target)`:** hide the traveller, add `.is-now` to the target (and remove it from the old one, whose stop
  goes back to `--stop`), and play `.land` on it once: `scale(1.25, 0.75)` to `scale(1)` on `--spring-object`, 300
  ms, `transform-origin: 50% 100%` (it squashes onto the baseline).
- **Reduced motion:** no traveller. The current target gets `.is-now`, the old one loses it, with a 140 ms
  `background-color` transition on the stop. Loading mid-page (a `#questions` link, a reload) does the same with
  motion on: no flight, just `.land` on the current target.
- **Switch:** `const DOT_TRAVEL = true` at the top of `site.js`. False gives the reduced-motion behaviour to
  everyone, in case the flights feel busy on a real phone.

### 5.2 The moves

| name | what moves | trigger | duration, easing | reduced motion |
|---|---|---|---|---|
| `hero-rise` | H1 lines up 16px, the sub, lede and button row up 12px (no opacity: the H1 is the LCP) | load, after `document.fonts.ready` or 300 ms, whichever first | 600 ms `--ease`, 60 ms stagger | none |
| `dot-drop` | the traveller leaves the nav logo's dot, arcs down to the H1's stop, lands | 420 ms after load | `fly` 520 ms, lift 80, then `land` | the H1 stop is orange from the first paint |
| `dot-travel` | the traveller to the current section's target | current section changes | `fly` 450 (280 short), `land` 300 | colour swap 140 ms |
| `dot-tap` | the stop under the dot hops: `translateY(-0.45em) scale(0.9, 1.12)`, down, `scale(1.3, 0.65)`, round | click or tap on the current target (an easter egg; the stop is not focusable and needs no label) | 280 ms total, `--ease` | none |
| `wink` | the logo's wink: the arc goes to `scale(0.4)` and out in 135 ms `--ease` while a round eye 0.72x the dot springs open beside it (225 ms `--spring-object`), holds 180, closes 180 `--ease`, and the arc springs back 225 (`Wheel.tsx` WINK and EYE) | hover or focus on the nav logo (fine pointer), `surprise`, `home` | about 765 ms | the arc fades out and in, 140 ms each |
| `act-judge` | the traveller lands on the score slot, which reads "judging." with the traveller hopping (the app's `dot-hop` keyframes, `research-app.md` 3.4, one 1.5 s loop); then "judging." swaps to "0 OF 400" and counts to 342 (ease-out cubic `1-(1-k)^3`); meanwhile the traveller flies 280 ms to the judge's line and lands | `#judge` becomes current, once a page view | hop 1,500 + swap 140 + count 900 = 2.54 s | "342 OF 400" and the line's orange stop from the start |
| `vote` | the pressed chip goes orange (press 80 ms, colour 140); the front card leaves `translate(-24px, -16px) scale(0.92)` and opacity to 0; the next card moves up to the front (`translateY(0) scale(1)`); the rank's digit rolls (old one down 45% and out, new one in from -45%) and the rank's stop hops (`dot-tap`) | a chip press | card 280 ms `--ease`, next card 240 ms `--ease`, digit 140 ms, hop 280 ms (all under 300) | swaps at once |
| `act-day` | the traveller lands on the line's left end, then runs along the line to now; the walked part of the line grows with it (`scaleX` on an orange 2px bar, `transform-origin: left`) | `#reel` becomes current, once a page view | `fly` 450, then 900 ms `--ease` along the line | dot and bar at now |
| `clock-tick` | each digit that changes drops in from `translateY(-45%)` with opacity 0 to 1 while the old one leaves to `+45%` and out (the app's `Countdown`) | every whole second (one `setTimeout` aimed at the next second, not `setInterval` drift); paused while the page is hidden | 120 ms `--ease` | digits change in place |
| `ready` | the countdown lifts away (`translateY(-12px)`, opacity 0, 240 ms), "ready." lands from `scale(0.4) translateY(30%)` | New York time passes 21:00 with the page open | `--spring-ready` 800 ms, 260 ms after the lift | "ready." stands |
| `shots-swap` | the three shot words: old up 8px and out, new in from 8px below | New York midnight with the page open | 140 ms each, 60 ms stagger | swap at once |
| `style-pick` | the traveller flies from the old bullet to the new (lift 0.52em of the name size), the names' colours change, the line under the old name goes and the new one comes (8px rise), the incoming video starts and fades over the old one | a style press or arrow key | fly 280, colour 140, line 140, video 240 `--ease` | bullet and line swap at once; the poster shows, no autoplay |
| `surprise` | the bullet grows its wink into the logo (`wink` in reverse: the arc springs out from behind the dot), and the preview steps through the six, one per loop, winking at each change | "surprise me." selected | 225 ms, then per loop | logo shown, no cycling: one poster |
| `preview` | the selected video plays when at least half of it is on screen and pauses off screen; only one video plays on the page | IntersectionObserver, threshold 0.5 | none | no autoplay; the poster and the play button |
| `home` | the traveller flies from "see you at 9" into the footer logo's dot, growing to its size; the logo's dot squashes (`scale(1.12, 0.88)` to 1, `--spring-snap`), then `wink`; the "see you at 9" stop goes back to cream | the footer becomes current, once a visit (`sessionStorage`) | fly 450, squash 300, wink 765 | the wink's fade only |
| `pill-drop` | the glass pill | see section 4 | in: `--spring-snap` 380 ms; out: 140 ms `--ease` | appears and goes at once |
| `press` | every button, chip and link button: `scale(0.96)` | `:active` | 80 ms `--ease` in; out on `--spring-snap` | opacity 0.6 |
| `hover` (fine pointer only) | main button up 2px; grey chip background to `color-mix(in srgb, var(--fill), var(--text) 6%)`; text links' underline draws (`background-size` 0 to 100%); FAQ summary words to `--accent-text`; style names to 0.70 | hover | 140 ms `--ease` (underline 240) | colour changes only |
| `faq` | the plus turns into a cross | `<details>` toggle | 140 ms `--ease` | at once |

Nothing else moves: no section fade-ins, no parallax, no smooth-scroll library, no cursor effects, no marquee, no
loop that runs for ever except the clock (which is information) and the preview video (which has a pause button).

---

## 6. `site.js`, in order

One deferred file, no libraries, about 8 KB compressed. Only IntersectionObserver, no scroll listeners.

1. `document.documentElement.classList.add('js')`; read `REDUCED` (and listen for changes).
2. **Constants:** `STORE_LIVE = false` (sets `<html data-store="beta|live">`; CSS shows the elements marked
   `data-beta` or `data-live`: the button labels, the microcopy, FAQ 9, so launch day is this one line plus the
   `/get` destination in `vercel.json`, `research-seo.md` 7); `DOT_TRAVEL = true`; `WORDS` (the 30 days of shot
   words); `EPOCH = Date.UTC(2026, 0, 1)`.
3. **New York time:** one `Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year,
   month, day, hour, minute, second, weekday: 'long' })`; from its parts: the date (for `WORDS`), seconds since
   midnight, `--day`, seconds to 21:00. Ponytail: on the two days a year the clocks change, the line is an hour off
   until midnight.
4. **Clock:** writes every countdown (nav, pill, `#reel`), flips to `ready` at 21:00 and back at midnight (with
   `shots-swap`, the date label and "see you tomorrow." / "see you at 9.").
5. **Today:** writes the three words and the date from `WORDS[dayIndex(nyDate)]`.
6. **Traveller:** section observer, `fly`, `land`, `dot-drop` on load.
7. **Acts:** `judge`, `day`, `style` (also wires the radiogroup and videos), `home`, each guarded to run once.
8. **Vote toy:** chips, stack, rank, live region, "Rate them again".
9. **Nudge chips**, **pill** (observers on the hero button and `#get`'s button), **theme-color**.

The FAQ needs no JS (`<details>`). Without JS the page is complete: the 10 December words, every section's stop
orange, "342 OF 400", "4th.", the recap poster, and the clock's static sentence.

---

## 7. Light and dark

| | light (system light) | dark (system dark) |
|---|---|---|
| `#top` to `#board` | cream `#FAF8F5`, ink words, cards with `--shadow` | ink `#14110F`, cream words, no shadows |
| `#reel` to the footer | ink, always (`data-ground="night"`) | ink, always |
| the turn at 9 PM | a hard cut from cream to ink at `#reel`'s top edge | no visible cut; `#reel`'s day line and the countdown carry the change |
| dot, wordmark, buttons | `#FF6A13`; button words ink | the same |
| orange words ("NOW", FAQ hover) | `#B8430A` on cream | `#FF6A13` |
| the wink | ink stroke | cream stroke (it follows `--text` of its ground, so the footer's is cream in both) |
| photo cards, video, phone | always the dark set over the picture | the same |
| glass pill | cream glass over day sections, ink glass over night ones | ink glass throughout |
| focus ring | 3px `#B8430A`, offset 3 | 3px `#FF6A13`, offset 3 |
| QR tile | cream tile, ink code | the same (a code must stay dark on light) |

There is no theme switch, as in the app. Check both before calling a screen done (DESIGN.md rule 12).

---

## 8. The other pages

`/privacy`, `/terms`, `/support`, `/credits` and `404.html` share one layout, follow the system scheme (no night
sections), and end in the same footer (the `home` act and its wink included).

**Layout.** The nav row (logo left, mini clock right; no glass pill: nothing to sell here). Then, 96 below on
desktop (48 on a phone): the H1 in `--t-say` lowercase with its stop as the page's only dot target (`dot-drop` from
the nav logo on load, nothing else travels); 16 under it "Last updated 10 December 2026." (caption 13, muted; the
date from the `.md`). Then 64 down, two columns on desktop: an "On this page" list in columns 1 to 3, `position:
sticky; top: 32px`, and the text in columns 5 to 11 (max 680 wide). On a phone the list is a `<details>` "On this
page" above the text.

**The "On this page" list:** each entry is the section's heading written as a sentence with a stop ("who can see
what."); the entry of the section you are reading has its stop orange (an IntersectionObserver on the `h2`s, the
same band as the home page, colour swap only). The dot as "you are here", as a full stop, never in front of a label.

**Text:** `h2` PJS 800 28/34 (`heading`), 48 above, 16 below, in the `.md`'s own lowercase. Paragraphs
`--t-read`, `--text`, 16 apart. Lists: `list-style: "–  "` with a `--text-muted` marker (no round bullets: no dots
in front of words). Links `--accent-text`, underlined. Email addresses are `mailto:` links.

**Words.** `/privacy` and `/terms` carry the text of `docs/legal/privacy.md` and `terms.md` word for word, from the
committed files (the app shows the same text and `mobile/src/lib/legal.test.ts` checks it). H1s "privacy policy."
and "terms of use." The site's own privacy (static site on Vercel, no cookies, no analytics, Vercel's short
technical logs) needs a new section in `privacy.md` itself, which changes the app's text too: proposed words for
Konrad, not to be added without him: "## this website / rushes.day is a static website hosted by Vercel. It sets no
cookies and runs no analytics, ads or tracking scripts. Vercel keeps short technical logs, such as IP addresses, to
run and protect the service."

`/support`, H1 "support.", then:

- "Something not working, or a question this page doesn't answer? Email konrad@konradfischer.com and say what
  happened."
- **get the app.** RUSHES is in beta on TestFlight. On your iPhone, open rushes.day/get. It asks you to install
  Apple's TestFlight app first, then RUSHES. A beta build stops working after 90 days, and TestFlight offers the next
  one before that.
- **signing in.** Sign in with Apple or Google, then pick a username: your name on the Board, and how friends find
  you. RUSHES is for people 13 and older.
- **the daily three.** Three new shots at midnight, New York time. Enter one photo for each and swap it up to three
  times until 9 PM New York time. Photos with faces can't be entered, and only photos taken that day count.
- **your reel.** At 9 PM New York time RUSHES makes your reel, about 20 seconds long. Tap Make it early to make it
  sooner. Reels are made with AI, so watch yours before you post it. On a busy night a reel can slip to the next day.
- **report and block.** Every reel, comment and profile has Report and Block, and every photo in the daily three has
  Report. Reports are looked at within 24 hours.
- **delete your account.** In the app, go to Profile, then Delete account. It asks twice, then removes your account
  and everything in it. This can't be undone. You can also email konrad@konradfischer.com and ask.
- **contact.** konrad@konradfischer.com, set in PJS 800 28, a `mailto:` link whose underline draws on hover.

`/credits`, H1 "credits.", then:

- "RUSHES is made with the work of these people. Thank you."
- **music in the style previews.** The four Kevin MacLeod lines from `mobile/assets/previews/CREDITS.md`, word for
  word, each in a `--fill` tile (radius 12, padding 16, `--t-read`), 12 apart; then "Each track is shortened and
  faded for its 8-second preview."; then "The nature documentary preview uses Edvard Grieg's Peer Gynt Suite No. 1,
  Op. 46, I. "Morning Mood", played by the Musopen Symphony. Public domain."
- **voices.** "The voices in the previews are synthetic, made with Kokoro-82M by hexgrad (Apache License 2.0). They
  are not anyone's real voice."
- **pictures.** "The photos in the previews and on this website are made by AI. No real people, places or brands."
- **fonts.** "Nunito, by the Nunito Project Authors, and Plus Jakarta Sans, by the Plus Jakarta Sans Project Authors,
  both under the SIL Open Font License 1.1." with links to the two licence files served from `/fonts/`.
- **trademarks.** "Apple, the Apple logo, iPhone, App Store and TestFlight are trademarks of Apple Inc., registered
  in the U.S. and other countries."

`404.html`: no "On this page". H1 "nothing here." and "This page isn't here." with a link "Back to RUSHES" (to
`/`). Its act: the dot drops onto the stop as usual, then rolls off: `translateX(0.6em)` and drops `translateY(2em)`
with opacity 0 (600 ms `--ease-fly`), leaving the stop in the text colour. There is nothing here, dot included.
Reduced motion: the stop is orange.

Head tags for all five: `research-seo.md` 3 and 4 (titles, descriptions, canonical, `noindex` on the 404).

---

## 9. Search, in this concept

Everything in `research-seo.md` applies; this concept only fixes the words:

- Title: "RUSHES: Daily photo challenge. Your day, cut into a reel."
- Description: "The same three shots for everyone, every day. An AI judge scores, everyone votes, and at night RUSHES
  cuts your day into a reel. For iPhone."
- H1: "Three shots. Every day. A daily photo challenge for iPhone." (one element, two visual lines, 3.1)
- H2s: "Today's three", "An AI judge scores every photo.", "Vote on everyone's photos.", "Your day, cut into a reel.",
  "pick a style.", "See your friends' days.", "Questions.", "see you at 9." Keywords land in the H1, the friends
  paragraph ("nudge", "friends"), the FAQ and the alt text.
- og:title "RUSHES: Three shots. Every day." og:description "Shoot the same three things as everyone today. Tonight
  you get your day back as a reel."
- **The share image** (`og.png`, 1200 x 630, under 300 KB), type only like the page: ink ground; centred in the
  middle 630 x 630: the wordmark and logo 40 tall, then 48 below "Three shots. / Every day." in PJS 800 84/88, cream,
  centred, its last stop the orange dot. Made as a small HTML page and shot at 1200 x 630, as
  `docs/app-store/screenshots/render.sh` does.
- JSON-LD: the `@graph` in `research-seo.md` 5, with the ten FAQ items of 3.8 word for word; `featureList` names the
  styles without "TikTok".

---

## 10. Assets, and where each goes

| file in the repo | becomes | where on the page |
|---|---|---|
| `mobile/assets/fonts/Nunito-Black.ttf`, `PlusJakartaSans_{600SemiBold,700Bold,800ExtraBold}.ttf` + OFL texts | `site/fonts/*.woff2` (subset, `research-seo.md` 10.4) + the two licence files | everywhere; preload Nunito and PJS 800 |
| `mobile/assets/brand/logo.svg`, `wordmark.svg` | inline SVG (wink stroke `currentColor`) | nav, pill, footer, favicons |
| `mobile/assets/images/icon.png` | favicons and `icon-512.png` (`research-seo.md` 8) | head |
| `mobile/assets/clips/clip1.jpg` | `site/img/judge-dog-{400,800}.{avif,webp}`, 4:5 crop | `#judge` card |
| `mobile/assets/clips/clip2.jpg`, `clip3.jpg`, `clip4.jpg` | `site/img/vote-{1,2,3}-{400,800}.{avif,webp}`, 4:5 | `#board` stack |
| `mobile/assets/previews/{nature,roast,recap,story,oneline}.mp4` and `tiktokvoice.mp4` | `site/video/*.mp4` as they are; `tiktokvoice` renamed `robotvoice` (no "TikTok" in any URL) | `#styles` |
| `mobile/assets/previews/*.jpg` | `site/video/*.webp` posters (same renaming) | `#styles` posters |
| `docs/app-store/screenshots/screens/reel.png` | `site/img/rushes-friends-reel-{400,800}.{avif,webp}` | `#friends` phone (after Konrad's look) |
| made once with `qrencode -l H -t SVG` | `site/img/get-qr.svg`, the dot put in its centre | `#get`, desktop only |
| made once from a small HTML page | `site/og.png` | share image |

Not used: the composed App Store slides (their words are baked in), `home.png`, `board.png`, `style.png` (it shows
the tester-only switch), `friends.png`, `profile.png`, the house players' pictures, `glow.png`, `grain.png`, League
Gothic, any icon set (the three icons on the page, sound, pause and plus, are drawn in inline SVG), anything stock.

**Licensing** (`CLAUDE.md`): before building, answer the check in `docs/licensing/README.md` for the site and add its
row to `docs/licensing/assets.md` (draft in `research-app.md` 9). This concept needs: fonts (OFL, ship the licence),
brand (ours), demo clips (ok in `assets.md`), previews (CC BY credit lines on `/credits` and the footer line), and
one screenshot, `reel.png`, whose row is still "unknown until Konrad looks". If he says no, the `#friends` phone
shows the `oneline` preview poster instead (cleared), with the alt "A friend's reel in RUSHES."

---

## 11. What makes it fun

- **The dot has a job on every screen.** It is thrown out of the logo into the first full stop, judges a photo,
  sits on your rank, walks the day to the minute you are reading in, picks your style, and goes home and winks at
  the end. It is the same character as in the app (hops, squashes, winks), so the site feels like the app before
  you have seen a phone.
- **It is live.** Today's real three shots, a clock ticking to tonight's 9 PM, a dot on the day line at this
  minute, "ready." after 9, "see you tomorrow." at night, new words at midnight. Come back tomorrow and the page is
  different.
- **Three toys, ten seconds each.** Rate three photos with the app's star words and climb from 4th to "You won this
  one. Take a bow."; flick through the styles and hear them; nudge a friend.
- **Small jokes in the app's voice.** "That dog has clearly earned this nap." "all caught up." The 404's dot rolls
  off the page. Tap the dot and it hops. Hover the logo and it winks.
- **Big, quiet type.** One sentence a screen, set huge, with room around it. Nothing pops up, nothing covers
  anything, no cookie banner (there are no cookies).

---

## 12. Risks, and calls for Konrad

1. **The flights could feel busy or gimmicky**, and iOS Safari may lag a fixed element during momentum scrolling.
   Check on a real iPhone first. `DOT_TRAVEL = false` turns every flight into a colour swap with no other change.
2. **Type-only screens can read as bare** next to the phone-led concepts, the hero most of all (its right half is
   empty at 1440). That is the bet of this concept; if Konrad wants a picture in the hero, this is the wrong concept,
   not one to patch.
3. **Today's three can drift.** The site keeps a copy of the app's 30 days of words; Studio edits the server's list.
   The page would then show yesterday's wording. A short check comparing `site.js`'s `WORDS` with
   `mobile/src/lib/shots-list.ts` (or the newest shots migration) would catch it; until then, a change to the list
   means a change to `site.js`.
4. **Time zones.** The clock counts to 9 PM New York time, which is 6 PM in San Francisco. Every label says New
   York; a visitor in Europe still sees a reel time in the small hours. The words are true either way.
5. **The vote toy simplifies.** In the app you rate others' photos and voting fair adds points to yours; the toy
   turns that into "rate three, climb to 1st". The paragraph beside it says what really happens. Konrad may prefer
   the toy without the climbing rank.
6. **"robot voice."** is a new name for the tiktokvoice style, because the site may never say "TikTok" (licensing).
   The app still calls it "tiktok voice". Konrad names it.
7. **Preview audio has not been listened to** (`CREDITS.md`), and the roast and robot voice previews use stand-in
   voices. Videos are muted until a tap and the default is recap (music only). Konrad listens to all six before
   launch.
8. **`reel.png`** is a screenshot whose licensing row is "unknown" (fallback in section 10). The four demo stills
   and six previews are cleared.
9. **Orange stops on cream** are 2.71:1. They are decoration on a real "." that is in the text, so no meaning is
   lost, but an automated contrast check may flag them. The "NOW" label and every orange word use `--accent-text`.
10. **Unselected style names** at 45% cream are about 4.1:1 on ink: fine for text this large (3:1), not for the
    smaller phone size if it ever drops under 24px. Keep `--t-wheel` at 30 or more.
11. **Legal headings in lowercase** ("who can see what") follow the `.md` files and the app, not DESIGN.md's "Title
    Case for titles". Copying the files word for word wins.
12. **The taste skill's checker** will flag the traveller (an element that moves with scroll outside a dealt
    moment) and the night ground. Waive both in `.taste-skill/waivers.json` with the reason "the brief's angle: the
    app's dot, DESIGN.md rule 4" rather than removing them.
13. **The site's own privacy line** needs Konrad's words in `privacy.md` (section 8), which also changes the app's
    text and its test.
14. **iOS version in the FAQ** is left out until `app.config.js` confirms it.

---

## 13. Build order

1. Tokens, fonts, favicons, `vercel.json` (`research-seo.md` 12), the head, the footer: a page that shows the H1.
2. All sections as static HTML and CSS at 1440, 1024, 768 and 390, light and dark, with no JS: everything readable,
   every target orange.
3. `site.js` steps 1 to 5 (New York time, clock, today's words, the pill).
4. The traveller and `dot-drop`, `dot-travel`, `home`; then the acts (judge, day, style); then the vote toy and
   nudges.
5. `/privacy`, `/terms`, `/support`, `/credits`, `404.html`.
6. Reduced motion, keyboard (radiogroups, focus ring, skip link "Skip to content"), screen reader pass, Lighthouse
   mobile, a real iPhone in Safari for the flights and the glass.
