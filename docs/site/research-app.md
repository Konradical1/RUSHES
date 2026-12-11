# RUSHES landing site: what the app is, how it looks, what we may say

Inventory for the people building rushes.day (static HTML/CSS/JS in `site/`, Vercel). Written 2026-12-10 from main at
eb88ca1 plus the uncommitted working tree. Every number below comes from the code or docs named next to it. If the
app and this file disagree later, the app wins: `mobile/src/theme.ts`, `mobile/DESIGN.md`, `docs/legal/*.md`.

---

## 0. The ten things to know first

1. **The premise changed on 2026-12-09.** RUSHES is now first a daily photo game (three shots, an AI judge, a public
   Board, votes) and second the nightly reel. `README.md` (four styles, "35–45 s", "2–6 cents a reel") and the first
   lines of `mobile/README.md` are out of date. Do not take copy from them.
2. **Everything runs on New York time.** New three at midnight NY, board final and reel ready at 9 PM NY
   (`mobile/src/lib/contest.ts` CONTEST_TZ, CLOSE_HOUR 21; `reelTime()` in `data/store.tsx`).
3. **Points:** AI judge up to 400 + votes up to 500 + voting fair up to 100 = 1,000 a shot, 3,000 a day overall.
4. **Six styles have previews** (nature documentary, roast, tiktok voice, recap, storytime, one line) plus "surprise
   me". The server also runs six more styles with blocked or unknown voices and sounds. Show only the six.
5. **Never write "TikTok"** on the site (licensing row for the tiktokvoice voice). Call it "the flat robot voice".
6. **Orange is not a text colour on light backgrounds** (2.71:1 on #FAF8F5). Use `--accent-text` #B8430A for orange
   words by day; button labels are ink on orange, never white (2.87:1).
7. **The App Store screenshots' licensing row is "unknown until Konrad looks"** (`docs/licensing/assets.md`). The board
   and Home cards show AI house-player pictures under made-up names. Get his yes before they go public on the site.
8. **The preview videos carry CC BY 4.0 music** (Kevin MacLeod). Any page that plays one needs the credit lines (§7).
9. **Contact everywhere is konrad@konradfischer.com** (privacy, terms, Profile > Contact us). There is no
   rushes.day mailbox yet; do not invent one.
10. **Before building, the repo's own rule applies:** answer the check in `docs/licensing/README.md` for the site and
    add a row to `docs/licensing/assets.md` (draft in §9).

---

## 1. Features, in the app's own words

Screenshot names: `1`–`6` are the composed 6.9" slides in `docs/app-store/screenshots/` (1320 x 2868; the same six at
1206 x 2622 in `6.3/`), `home`, `reel`, `style`, `board`, `friends`, `profile` are the raw captures in `screens/`
(1170 x 2532). "none" means no picture of it exists yet.

| # | Feature (app's words) | One plain sentence | Picture |
|---|---|---|---|
| 1 | **Three Shots a Day** | "A thing, a place, a moment. The same three for everyone, new every midnight, New York time." | `1`, `home` |
| 2 | **Shoot** (empty card's ink pill) and the **Camera** tab | Tap for a photo, hold for a clip up to 15 s, slide to the lock for up to 60 s; flash, flip, pinch to zoom, "Add photos" from any day. Clips save to your Photos. | none |
| 3 | **Today's camera roll** (grid button under the cards) | The roll opens in place on Home: the three cards shrink into a row and today's photos and videos come up below; hold a clip and drop it on a shot. | none |
| 4 | **Pick a frame** ("Enter it") | From a video you scrub to the moment you want and that frame goes in. | none |
| 5 | **Meet the Judge** | "An AI judge scores each photo out of 400 and says one line about it." It weighs fit to the shot, creativity, humour and craft (`aiScore` 14/12/6/8). | `home` (711 PTS, #4, "a cat, a window, good light.") |
| 6 | **No faces, please** | The phone checks for faces before a photo goes in. "Hands, backs, shadows and pets are fine." Only photos taken that day; no screenshots or memes. | none |
| 7 | **Swap** (pencil on a card) | Pick another photo for a shot, up to three times a day; its votes start over. | `home` (pencil icon) |
| 8 | **Climb the Board** | Overall plus one board per shot, live all day, "At 9 PM New York time the board is final." Top three as photo cards, then plain rows with points. | `4`, `board` |
| 9 | **Vote** | Photos come with the shot's words only, never whose they are. Hold, slide up through five stars ("not for me / okay / nice / great / love it"), let go to send. | `4` (Vote button only) |
| 10 | **Your voting bonus** | "Up to 100 points on each of your photos today. It grows as you vote: take a proper look, use all five stars, and be fair." | none |
| 11 | **House players** (theatre-masks mark) | "House players enter every day, so the board is never empty. Their photos are made by AI." | `board` (masks beside three names) |
| 12 | **Your reel** | Tonight at 9 RUSHES cuts your day into a short reel, built around your three. "Make it early" or "Make now" any time before. About 20 seconds. | `2`, `reel` |
| 13 | **Pick a Style** | A wheel of big words: "surprise me." then each style with its one line; the centred one is picked. "Go with Roast". | `3`, `style` |
| 14 | **Where It's Made** | Our server ("The best looking. A few minutes."), Words only ("Good looking. About a minute."), Your phone ("The plainest. Half a minute."). The last two need iOS 26 and make only Recap and Roast. | none |
| 15 | **Making your reel** | The dot and the wink act out each step: "getting your clips ready." "looking at your day." "writing the script." "recording the voice." "putting it together." "almost there." You can leave the app. | none |
| 16 | **Play while you wait** | Two small games while the reel is made: Cut it (tap as each cut mark reaches the dot) and Keep rolling (the dot hops the gaps between your clips). | none |
| 17 | **Post** | One tap shows your reel to your friends; the button turns into the dot, which flies up and lands as a POSTED stamp. "posted. your friends can see it." | none |
| 18 | **Your reel's options** | Share, Save to Photos, Edit caption, Unpost, Delete reel; Remake in another style (twice a day). | `reel` (rail) |
| 19 | **Friends' days on Home** | Under your day, friends' posted reels play full screen, one per flick. Double-tap to like, comments, "seen by". | `reel` |
| 20 | **Friends tab: Today's Three** | Who got all three today ("2 of 6 done"), a three-part ring round each face, **Nudge** anyone behind, search by username, suggestions, **Invite friends**. | `5`, `friends` |
| 21 | **Someone's page** | Their Today's Three, their reels from the last two weeks, their best photos; add, remove, mute, report, block. | none |
| 22 | **Profile** | Your reels, Best Photos (six best judged), your streak ("N days in a row"), points, "#N of M friends"; settings for style, voting style, notifications, where it's made, Photos to AI. | `6`, `profile` |
| 23 | **9 AM, 9 PM** | "A nudge at 9 AM with today's three, and one at 9 PM when the results are in." Also: reel ready, a friend's nudge, friend requests, comments, "{friend} got all three." | none |
| 24 | **Report and block** | "Every reel, comment and profile has Report and Block, and every photo in the daily three has Report." Reports are looked at within 24 hours. | none |
| 25 | **Sign in** | Sign in with Apple or Google, then a username ("Your name on the board, and how friends find you."). 13 and up; birthday never shown. | none |
| 26 | **Delete account** | Profile > Delete account, asked twice, removes everything. | none |
| 27 | **Light and dark** | Every screen in both; the camera, style pick, making screen and reels are always dark. | `home` (light), `style` (dark) |

### The six styles (seed `supabase/migrations/20261201000000_init.sql`, names from `engine/lib/genres/*.mjs`)

| id | name in the picker | line under it | voiced | preview |
|---|---|---|---|---|
| nature | nature documentary | "an old british narrator follows your day like it is rare wildlife." | yes | `nature.mp4` |
| roast | roast | "a friend roasts your day to its face, with love." | yes | `roast.mp4` |
| tiktokvoice | tiktok voice (**do not name on site**) | "the flat robot voice reads out the best bits of your day." | yes | `tiktokvoice.mp4` |
| recap | recap | "your day cut to music, with a few small captions." | no | `recap.mp4` |
| story | storytime | "a friend tells your day out loud, like a story they could not wait to tell." | yes | `story.mp4` |
| oneline | one line | "one line up top, then your day plays to music." | no | `oneline.mp4` |

Plus "surprise me." at the top: "nothing picked: RUSHES chooses from your day." The App Store slide sums it up as
"Roast, recap, nature doc and more."

### Real shot words (the launch week, `mobile/src/lib/shots-list.ts` rows 13–19)

Dec 10: something red / a window / your 3 pm. Dec 11: something taped together / a way up / the weekend starting.
Dec 12: your shoes / a quiet corner / something loud. Dec 13: the oldest thing here / somewhere green / the last light.
Dec 14: what's on your desk / where you wait / your first step outside. Dec 15: something out of place / a doorway / a
boring minute. Dec 16: a lazy holiday decoration / where you eat / the sky. Others in the list: "something tiny",
"a happy accident", "one second of nothing", "noon, exactly", "before the first bite".

---

## 2. Design tokens as CSS

Source: `mobile/src/theme.ts` (values), `mobile/DESIGN.md` (rules), `docs/app-store/screenshots/screenshots.html`
(the marketing headline and phone frame Konrad already approved for the store). 1 iOS pt = 1 CSS px.

### 2.1 Colour

```css
:root {
  color-scheme: light dark;
  /* light (theme.ts `light`) */
  --bg: #FAF8F5;            /* the page */
  --surface: #FFFFFF;       /* a card on it */
  --fill: #EFECE7;          /* grey pill, unselected chip, empty track */
  --text: #14110F;          /* ink */
  --text-muted: #6B635A;    /* 5.57:1 on bg */
  --line: rgba(20, 17, 15, 0.10);   /* hairlines between rows */
  --accent: #FF6A13;        /* THE orange: main button, what is selected, the dot */
  --on-accent: #14110F;     /* words on orange: ink, never white */
  --accent-text: #B8430A;   /* orange WORDS on light: 5.15:1 on bg, 4.63:1 on fill */
  --red: #C62828;           /* errors and deleting only */
  --shadow: 0 8px 24px rgba(20, 17, 15, 0.08);  /* the one shadow, under a floating card, light only */

  /* fixed, both modes */
  --ink: #14110F;
  --cream: #F6EFE4;         /* the App Store slides' cream band and the dark text colour */
  --orange: #FF6A13;
  --edge-cream: rgba(246, 239, 228, 0.32);  /* hairline round a poster, or a card on the dark */
  --edge-ink: rgba(20, 17, 15, 0.30);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #14110F; --surface: #211C19; --fill: #2C2622;
    --text: #F6EFE4; --text-muted: #A69E94; --line: rgba(246, 239, 228, 0.14);
    --accent-text: #FF6A13;  /* 6.56:1 on bg */
    --red: #FF3B30;
    --shadow: none;          /* surfaces get lighter instead */
  }
}
/* Over video, photos and phone screens: always the dark set (theme.ts videoChrome = dark, <OnVideo>). */
.on-video { --bg: #14110F; --surface: #211C19; --fill: #2C2622; --text: #F6EFE4; --text-muted: #A69E94;
  --line: rgba(246, 239, 228, 0.14); --accent-text: #FF6A13; --shadow: none; }
/* Second line over a photo: cream at 80%, never muted grey (Shots.tsx `line`). */
.on-photo-line { color: rgba(246, 239, 228, 0.8); }
```

Measured contrast (WCAG): orange on #FAF8F5 2.71, on #F6EFE4 2.51, on white 2.87 (all fail for text); orange on ink
6.56; ink on orange 6.56; cream on ink 16.46; #A69E94 on ink 7.11; #6B635A on #F6EFE4 5.17. The wordmark and logo
are orange on cream, which is fine for a logo.

Do not use (theme.ts keeps them for old screens): `channel` per-style hues (#7FC46B, #FF5A4D, #5CB8FF, #FF8A3D,
#B79CFF), `bulb` yellow #FFD23F / #8F5F00, `velvet` #5A0F1C, `glow.png`, `grain.png`. DESIGN.md rule 1: two colours
and their greys, no gradients behind content. They still show inside the style and reel screenshots; that is fine.

### 2.2 Type

| Face | File (`mobile/assets/fonts/`) | Weight | Job |
|---|---|---|---|
| Nunito Black | `Nunito-Black.ttf` (132 KB) | 900 | The brand only: big lowercase words, countdown and score digits |
| Plus Jakarta Sans | `PlusJakartaSans_800ExtraBold.ttf` (95 KB) | 800 | Hero, heading, the App Store headlines |
| Plus Jakarta Sans | `PlusJakartaSans_700Bold.ttf` (95 KB) | 700 | Title (card / row name), button |
| Plus Jakarta Sans | `PlusJakartaSans_600SemiBold.ttf` (95 KB) | 600 | Caps label; the App Store sub-line |
| SF Pro (system) | none (web: system stack) | 400 / 600 | Everything you read |
| League Gothic | `LeagueGothic-Regular.ttf` (45 KB) | 400 | Legacy poster caps only (the POSTED stamp, VOICED tag). Avoid on the site |

All SIL OFL 1.1; licence files beside them (`Nunito-OFL.txt`, `PlusJakartaSans-OFL.txt`, `LeagueGothic-OFL.md`).
Serving a font file is distributing it: put the OFL text next to the fonts on the site. Self-host (no Google Fonts
request: the privacy story is "no tracking"). No woff2 tool is installed here (`pyftsubset` / fonttools absent);
TTF works, or convert if a tool is added.

```css
@font-face { font-family: "Nunito"; font-weight: 900; font-display: swap; src: url("/fonts/Nunito-Black.ttf") format("truetype"); }
@font-face { font-family: "Plus Jakarta Sans"; font-weight: 600; font-display: swap; src: url("/fonts/PlusJakartaSans_600SemiBold.ttf") format("truetype"); }
@font-face { font-family: "Plus Jakarta Sans"; font-weight: 700; font-display: swap; src: url("/fonts/PlusJakartaSans_700Bold.ttf") format("truetype"); }
@font-face { font-family: "Plus Jakarta Sans"; font-weight: 800; font-display: swap; src: url("/fonts/PlusJakartaSans_800ExtraBold.ttf") format("truetype"); }
:root {
  --font-display: "Nunito", ui-rounded, system-ui, sans-serif;           /* always font-weight: 900 */
  --font-title: "Plus Jakarta Sans", system-ui, sans-serif;
  --font-body: system-ui, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
```

The app's scale (theme.ts `type`), size / line / tracking:

```css
:root {
  --t-hero:    800 34px/40px var(--font-title);  --ls-hero: -0.8px;     /* a page's title, Title Case */
  --t-heading: 800 28px/34px var(--font-title);  --ls-heading: -0.5px;  /* a tab's or section's title */
  --t-title:   700 22px/28px var(--font-title);  --ls-title: -0.3px;    /* a card's or row's name */
  --t-button:  700 17px/22px var(--font-title);                         /* sentence case */
  --t-label:   600 13px/18px var(--font-title);  --ls-label: 1px;       /* CAPS, over a group */
  --t-body:    400 17px/22px var(--font-body);
  --t-subhead: 400 15px/20px var(--font-body);
  --t-caption: 400 13px/18px var(--font-body);
  /* display: Nunito Black, lowercase, tracking -size/64 (= -0.0156em) */
  --t-display:   900 64px/1 var(--font-display);
  --t-display-m: 900 48px/1 var(--font-display);
  --t-display-s: 900 34px/1 var(--font-display);
  --ls-display: -0.0156em;
}
```

- On iOS the display line is set at 1.37 em with a -0.39 em top margin because UIKit clips glyph tops (`displayType`);
  stacked lines land about 0.98 em apart. On the web `line-height: 1` (0.98 for stacks) is the equivalent; check that
  Nunito's tops are not clipped inside any `overflow: hidden`.
- Every Nunito Black digit is 0.6 em wide, so digits never shuffle; the countdown boxes each at 0.62 em, colon 0.28 em.
- Dynamic Type caps: display text stops growing at 1.15x, text on fixed screens at 1.5x. Web: clamp display sizes.
- **The marketing headline** (approved App Store slides): Plus Jakarta Sans 800, 124 px / 1.04 on a 1320 px slide
  (9.4% of the width), tracking -0.035em, `text-wrap: balance`, centred, ending in an orange full stop
  (`<span class="dot">.</span>`). Sub-line: PJS 600, 50 px / 1.2, tracking -0.01em, muted colour. A web H1 in this
  style: `font: 800 clamp(44px, 7.5vw, 112px)/1.04 var(--font-title); letter-spacing: -0.035em;`.
- Case: Titles in Title Case ("Pick a Style", "Today's Three"), sentences in sentence case, big Nunito words in
  lowercase with an orange full stop ("pick a style.").

### 2.3 Space, shape, controls

```css
:root {
  --space-xs: 4px; --space-s: 8px; --space-m: 12px; --space-l: 16px; --space-xl: 24px; --space-xxl: 32px;
  --space-side: 20px;                    /* page margin on a phone */
  --r-tile: 12px;   /* thumbnails, fields, the back button */
  --r-card: 24px;   /* cards and sheets */
  --r-pill: 999px;  /* buttons, chips */
  --r-poster: 8px;  /* legacy: the POSTED stamp only */
  --h-main: 56px;   /* the one orange button, full width */
  --h-pill: 48px;   /* grey pill, field, Shoot */
  --h-chip: 36px;   /* chips (Nudge, Add, Accept), the Swap disc */
  --hit: 44px;      /* smallest tap target */
}
```

- "The space round a group is bigger than the space inside it." The app has no step above 32; the site needs section
  rhythm, so extend with 48 / 64 / 96 / 128 and keep the rule.
- Buttons: `main` orange pill 56 tall, padding 0 24, ink label PJS 700 17. `grey`: `--fill` pill 48 tall, `--text`
  label. `quiet`: orange words (`--accent-text`), 44 tall, padding 0 12. One orange button per screen.
- Chips: selected orange with ink words, unselected `--fill` with ink words.
- Cards only for things you tap as one unit; lists are plain rows with a `--line` hairline. No card in a card.
- Board track (the "Overall 1 2 3" control): a `--fill` pill track, the selected part an orange pill.
- `--shadow` only under a card that floats, only in light mode. iOS draws `shadowRadius: 24` softer than CSS blur 24;
  compare against `screens/home.png` (0 8px 32–40px reads closer).
- Glass (Liquid Glass in the app) only for what floats over content: the tab bar, controls over video, a pinned pill.
  Web: `backdrop-filter: blur(20px) saturate(1.6)` on a translucent fill, for the sticky nav and controls over video
  only. Never on content cards. Glass is never faded (transform only).

### 2.4 Phone frame (from screenshots.html, a custom bezel, not Apple device art)

Outer 1047 x 2228 at slide scale: `padding: 1.53%` of width (16/1047), `border-radius: 15.2%` of width (159/1047),
fill `#0B0908`. Screen radius 14.1% of its width (143/1015). On ink: `box-shadow: 0 0 0 3px #3A332E`. On cream:
`box-shadow: 0 0 0 3px #CFC7BC, 0 40px 90px rgba(20,17,15,0.16)`. Slides alternate ink and cream (#F6EFE4)
backgrounds: 1 ink, 2 cream, 3 ink, 4 cream, 5 ink, 6 cream.

### 2.5 Motion

"Content cuts; objects spring." Nothing a tap starts runs longer than 300 ms. Transforms and opacity only.

```css
:root {
  --ease: cubic-bezier(0.22, 1, 0.36, 1);   /* the one ease-out curve (motion.ease / easeCss) */
  --dur-press: 80ms;     /* press-in: scale to .96 */
  --dur-swap: 140ms;     /* words, labels, counts */
  --dur-screen: 240ms;   /* screen-level changes */
  --dur-tap-max: 300ms;

  /* motion.snap: stiffness 420, damping 34, mass 1. zeta 0.83, 0.8% overshoot, 99% at 208 ms.
     Press-out, snaps, a page settling. */
  --spring-snap: linear(0, 0.048, 0.155, 0.278, 0.414, 0.54, 0.651, 0.739, 0.815, 0.874, 0.918, 0.949, 0.972, 0.988,
    0.998, 1.004, 1.007, 1.008, 1.008, 1.008, 1.007, 1.005, 1.004, 1.003, 1);
  --spring-snap-dur: 380ms;

  /* motion.object: stiffness 260, damping 20, mass 1. zeta 0.62, 8.2% overshoot, 99% at 173 ms.
     Objects landing: a photo into its card, the stamp, a card coming forward. */
  --spring-object: linear(0, 0.071, 0.225, 0.419, 0.603, 0.769, 0.895, 0.987, 1.043, 1.073, 1.082, 1.077, 1.064,
    1.049, 1.034, 1.02, 1.009, 1.002, 0.997, 0.994, 0.993, 0.994, 0.995, 0.996, 1);
  --spring-object-dur: 590ms;
  /* The app's own one-curve stand-in for an object spring (Wheel.tsx SPRING), for older browsers: */
  --ease-overshoot: cubic-bezier(0.34, 1.56, 0.64, 1);

  /* "ready." at 9 PM: scale spring stiffness 260, damping 14 (zeta 0.43, 22% overshoot). */
  --spring-ready: linear(0, 0.123, 0.405, 0.71, 0.973, 1.139, 1.212, 1.209, 1.161, 1.095, 1.03, 0.984, 0.959, 0.952,
    0.959, 0.973, 0.987, 0.999, 1.007, 1.01, 1.01, 1.007, 1.004, 1.001, 1);
  --spring-ready-dur: 800ms;

  --ease-fly: cubic-bezier(0.45, 0, 0.2, 1);   /* the Post dot's flight, 460 ms: gathers, travels, arrives softly */
  --ease-rise: cubic-bezier(0.2, 0.8, 0.2, 1); /* voting sheet: rises 420 ms, sinks 320 ms */
}
@media (prefers-reduced-motion: reduce) { /* the app: presses dim to 0.6 instead of shrinking, no hops, no rolls,
  no flights or bursts; things fade in over --dur-swap. Do the same. */ }
```

The linear() lists were sampled from the spring step response (0.5% settle) with a script in the session scratchpad;
they need Chrome 113+, Safari 17.2+, Firefox 112+. Use `--ease-overshoot` / `--ease` as the fallback.

---

## 3. The brand marks

### 3.1 Files

- `mobile/assets/brand/logo.svg`: `viewBox="0 0 230 100"`. The dot: `<circle cx="50" cy="50" r="50" fill="#FF6A13"/>`.
  The wink: `<path d="M133.3 55.9A54.2 54.2 0 0 1 218.4 53.7" fill="none" stroke="#14110F" stroke-width="23"
  stroke-linecap="round"/>` (a short arc, open side down, like a closed eye). The logo is 2.3x as wide as tall.
- `mobile/assets/brand/wordmark.svg`: `viewBox="0 0 482.4 100"`, `fill="#FF6A13" fill-rule="evenodd"`, six paths
  `R0 U1 S2 H3 E4 S5`: heavy, rounded, forward-leaning capitals drawn as outlines (not a font). 4.82x as wide as tall.
- In the app both are drawn from `src/components/brand-data.ts` (generated by `scripts/brand.mjs`; do not hand-edit).
  The wink takes the text colour: ink by day, cream (#F6EFE4) in the dark. The dot and the wordmark are always orange.
- App icon: `assets/images/icon.png` (1024, cream ground, orange dot + ink wink) and `icon-dark.png` (1024, ink ground,
  cream wink). Splash: `splash.png` / `splash-dark.png` (496 x 216, transparent, the logo only; ink / cream wink).

### 3.2 The Header (`src/components/chrome.tsx`)

`RUSHES` wordmark 132 px wide (27.4 tall), then the logo at `132 / 4.8` = 27.5 px tall (63 px wide, "as tall as its
letters"), gap 8, vertically centred; your ringed avatar on the right. Row min-height 44, padding 8 top, 20 sides.
Board, Friends and Home no longer have the caps label under it. On the site: wordmark + logo top left at these
proportions, the CTA where the avatar sits.

### 3.3 The dot's rules

"The dot means something or it is not there. It is the logo, and 'now'." It is the orange full stop at the end of the
big words, the logo, the caret of the username field, and the thing that hops while something is being waited on. No
dot in front of labels, no dots as bullets or inside pills (DESIGN.md rule 4).

The full stop as a box (`ui.tsx` STOP): Nunito Black's period advance 0.272 em, the dot 0.195 em across, inset
0.038 em, sitting on the baseline (dips 0.006 em). On the web the still version is just
`<span style="color: var(--orange)">.</span>` in Nunito; the animated one is an inline-block 0.272 em wide with a
0.195 em circle at its foot.

### 3.4 How the dot moves (all off under Reduce Motion)

- **Hop** (`ui.tsx` HOP, 1.5 s loop, on "sending." / "judging." and while a profile loads). Squash, up stretched,
  down, squashed on landing, round again, rest. Lift is in em of the words:

  ```css
  @keyframes dot-hop {
    0%   { transform: translateY(0) scale(1, 1);           animation-timing-function: cubic-bezier(.3,.6,.4,1); }
    8%   { transform: translateY(0) scale(1.25, .7);       animation-timing-function: cubic-bezier(.2,.7,.3,1); }
    30%  { transform: translateY(-.62em) scale(.9, 1.12);  animation-timing-function: cubic-bezier(.7,0,.8,.4); }
    50%  { transform: translateY(0) scale(1.3, .65);       animation-timing-function: cubic-bezier(.22,1,.36,1); }
    58%, 100% { transform: translateY(0) scale(1, 1); }
  }
  ```
- **Buzz** (1.5 s): shakes ±3 px every 60 ms nine times (to 36%), rests; two 2 px orange rings grow from the dot to
  4.2x and fade from 0.9 to 0 over 675 ms with `--ease`, the second 180 ms later.
- **Launch** (`brand.tsx` Launch, every cold start, 840 ms after an 80 ms hold): the splash logo winds up (leans back
  3°), the dot morphs into the R and the wink flies in as the first S, turning orange on the way; the U squeezes out
  of the R (from 35% size with overshoot); H, E and the last S rush in from the left stretched 1.45x and leaning -14°,
  then brake; three speed lines shoot out of the H and pull back to become the E's arms; a 30% ghost trails the last S
  by 70 ms; one small rock at the end. Then RUSHES flies to the header with the object spring as the ground fades in
  240 ms. A web hero can echo it simply: logo centred, dot and wink cross-fade into the wordmark, wordmark moves to the
  nav.
- **Style wheel** (`style/Wheel.tsx`, `style/dot.ts`): the dot rides the centred style name as its bullet and hops to
  each new one (200 ms in the air, 0.52 em high, lands squashed by a third, round again in under half a second); in a
  fast swipe it chases instead of hopping. On "surprise me." the wink joins it to make the logo, and every 4.5 s it
  winks: the arc shuts (scale to 0.4 and out, 135 ms) while a round eye 0.72x the dot's size springs open beside it
  (225 ms, overshoot), holds, closes (180 ms), and the arc springs back.
- **Pull to refresh** (`Pull.tsx`): pull down and the dot grows while the wink is drawn; at the mark it pops with a
  knock; while loading, the dot and wink play leapfrog (the dot hops over the wink, the wink ducks and slides under),
  then land as the logo.
- **Making screen** (`making/Stage.tsx`): the dot and the wink act out each step on a 320 x 380 stage; the dot hops to
  each new scene in about 450 ms.
- **Post** (`home/Post.tsx`): the orange Post button squeezes (scaleX to 0.25, fades in the first fifth) into a 56 px
  orange dot that flies 460 ms on `--ease-fly` along an arc bowing 60 px up, shrinking to 0.22 of its size, and lands
  as the full stop of a POSTED stamp (see §4).

---

## 4. Signature animations and interactions worth echoing

| Moment | The numbers | Web echo |
|---|---|---|
| **Press** (`ui.tsx` Press) | Scale to 0.96 the moment a finger lands, 80 ms on `--ease`; release on the snap spring. In a scrolling list it waits 100 ms. Reduce Motion: opacity 0.6. | `:active { transform: scale(.96); transition: transform 80ms var(--ease) }`, release with `--spring-snap`. Every button and tappable card. |
| **Home's card deck** (`home/Shots.tsx`) | Front card 62% of the window wide, 24 radius; neighbours at 0.84 scale peeking in from the edges, cards two away at 0.756 tucked behind; step between centres `card*(1+0.84)/2 + 8`; snaps one step, fast deceleration, haptic per change. Three 8 px pips under it, gap 8, orange for the front one, others muted at 35%. A photo arriving lands from 0.86 on the object spring. A clip held over a card swells it 6% with an 8 px orange border and 18% orange tint. | A horizontal scroll-snap carousel of the three shots (or of the six screenshots) with scroll-driven scale on the neighbours; three pips. |
| **Countdown** (`ui.tsx` Countdown) | Nunito Black digits in fixed boxes (0.62 em, colon 0.28 em), ink height 0.74 em. Only the last digit moves: the new one drops in from -45% of its height while fading in, the old one leaves +45% downwards fading out, 120 ms `--ease`. One clock aimed at the whole second. Home: "Your reel in" over `07:09:28`. | A live countdown to 9 PM New York time ("The board closes in" / "Tonight's reel in") with the rolling seconds digit. Use `Intl` with `timeZone: 'America/New_York'`. |
| **Score count-up** (`home/Shots.tsx` Points, `lib/frames.ts` countAt) | Counts from 0 to the score in 900 ms (500 ms when a score moves on), ease-out cubic `1-(1-k)^3`, Nunito Black 34, then "PTS" in caps and the rank in a 1.5 px orange outline pill ("#4"; "TOP 12%" past ninth). Onboarding's Judge counts to "342 OF 400" in 900 ms after 250 ms, then the judge's line card lands 700 ms later. | Count up a score when its card scrolls into view, once. |
| **9 PM turn** (`home/DayPage.tsx`) | The countdown lifts away (fade-out-up 240 ms) and "ready." lands: from scale 0.4 and 30% lower, `--spring-ready` scale, object spring position, 200 ms fade, all 260 ms late. Then a ring leaves the button every 2.2 s: opacity 0.75→0, scaleX 1→1.06, scaleY 1→1.45, ease-out, forever. | The CTA's pulse ring (one ring, 2.2 s, only on the main CTA, paused off screen). |
| **The POSTED stamp** (`home/Post.tsx`) | Stamp tilted -8°, 3 px orange border, radius 8, League Gothic caps 44 px; lands from 1.35x on the object spring; 8 orange sparks (10 / 7 px, alternating) burst out on an ellipse 0.7 as tall as wide, to 104 / 88 px + 36, over 520 ms `--ease`, opacity `1-b²`, shrinking to 0.4. Then "posted. your friends can see it." | A one-off moment for the beta CTA (e.g. after "Join the beta" is pressed) or a section about posting. Use PJS caps instead of League Gothic if the stamp is new art. |
| **Home's pager** (`(tabs)/index.tsx`) | A vertical pager, one window-tall page per flick: your day first, then friends' reels newest first. Leaving page 1 drops a glass pill (countdown + streak) in from -120 px on the snap spring; it leaves in 140 ms. | Full-height scroll-snap sections, one idea per screen. |
| **Friend rings** (`home/Shots.tsx` Ringed) | A ring in three parts round each face, one part lit orange per shot entered, unlit parts muted at 35%; stroke `max(3, size/16)`, gap between parts 2.3x the stroke, round caps, starting at 12 o'clock. Home faces 56 px. | Three-part ring as the "a thing, a place, a moment" progress motif (SVG `stroke-dasharray`). |
| **Stars vote** (`board/Stars.tsx`) | Hold 140 ms and a column of five stars stands 76 px above the thumb; slide up, each star lights with a tick (34–64 px apart); let go to send; the photo flies off in 280 ms as the next springs forward; drag 40 px below the hold to cancel. | An interactive demo card: press-and-drag up to rate a sample photo. |
| **Board** (`(tabs)/board.tsx`) | One track: "Overall 1 2 3" with "6h left" beside it ("Final" after 9). Top three as photo cards, first in the middle and larger (orange ring if it is you), rank numbers big; then rows with a hairline, your row on a faint orange wash. | The podium layout for a "Climb the Board" section. |
| **Voting sheet** | Rises from the bottom 420 ms on `--ease-rise`, sinks 320 ms. | Sheets / modals. |

Haptics and sounds (tap, select, land, success, fail; shutter, pop, stamp) have no web equivalent; do not add sound.

---

## 5. The voice

### 5.1 Twenty-five real strings

1. "A quiet camera roll? Here's a reason to shoot." (the first screen)
2. "Three Shots a Day" / "A thing, a place, a moment. The same three for everyone, new every midnight, New York time."
3. "Meet the Judge" / "An AI judge scores each photo out of 400 and says one line about it. Votes add up to 500, and voting fair adds 100. No faces, please."
4. "Climb the Board" / "Enter one to see everyone's photos and vote on them, no names shown. At 9 PM New York time the board is final."
5. "9 AM, 9 PM" / "A nudge at 9 AM with today's three, and one at 9 PM when the results are in."
6. "Your reel in 07:09:28" / "Tonight's reel is ready."
7. "pick a style."
8. "a friend roasts your day to its face, with love."
9. "an old british narrator follows your day like it is rare wildlife."
10. "Go with Roast" / "Make my reel" / "Make it early" / "Film something red" / "Enter a photo to vote"
11. "sending." / "judging." (with the hopping dot)
12. "That dog has clearly earned this nap." (the judge's line in onboarding)
13. "No faces in this one, try another."
14. "That looks like a screenshot. One you took, please."
15. "The judge blinked. Try again."
16. "You won this one. Take a bow." / "Nobody yet. Be the first."
17. "all caught up." / "that's a wrap." / "enter one first."
18. Stars: "not for me", "okay", "nice", "great", "love it"
19. "posted. your friends can see it."
20. "looking at your day." / "writing the script." / "putting it together." / "almost there."
21. "won't take long. you can leave the app."
22. "hey {name}, film a bit of your day? it goes in your reel tonight at 9."
23. "{friend} got all three." / "you're on 2 of 3. there's still time today."
24. "House players enter every day, so the board is never empty. Their photos are made by AI. No reels."
25. Where it's made: "Your photos and videos go to our server. The best looking. A few minutes." / "No photo or video leaves your phone, only the words your reel says. The plainest. Half a minute."

App Store copy already approved: name "RUSHES: Three shots. Every day", subtitle "Your day, cut into a reel"; slide
headlines "Three shots. Every day." "Your day, cut into a reel." "Pick your style." "Vote on today's photos." "See
your friends' days." "Every day, saved." with lines "A thing, a place, a moment." "Ready at 9 tonight. About 20
seconds." "Roast, recap, nature doc and more." "Enter a shot, then vote on everyone's." "Who got all three today."
"One reel a day, all in one place." (Mind §8 on the last two.) Draft promo text in `listing.md`: "Shoot three things
today. Tonight RUSHES cuts your day into a 20-second reel, and your best shot goes up against everyone's."

### 5.2 Copy rules (DESIGN.md, Konrad's feedback, licensing)

1. Plain words, short sentences, talk to "you". One idea per screen; one per sentence.
2. Big words in Nunito are lowercase and end in the orange full stop. Headlines in PJS end in the orange full stop
   too, as on the App Store slides.
3. Titles in Title Case, sentences in sentence case, small labels in CAPS. Notifications lowercase with a period.
4. Buttons say what they do, in sentence case ("Join the beta"), never "Learn more" / "Get started now!". One orange
   button per screen; a button is never followed by a line that says what the button says.
5. One count per screen ("2 of 6 done" once, not twice).
6. No superlatives, no hype, no buzzwords, no exclamation marks, no emoji, no sparkles, medals or crowns. A rank is a
   number. Konrad: "no AI slop", "simple", "more human".
7. Times as the app says them: "9 PM New York time", "midnight, New York time". Numbers as digits.
8. Name the place honestly: "our server" (never "our computer", "the cloud", "best").
9. Never "TikTok" in anything people see. No real person, show, game or brand names (no Attenborough, BBC, GTA,
   SpongeBob, WWE, Family Guy, Quandale Dingle).
10. Errors say what happened and what to do, kindly. The judge's lines are jokes, never insults.
11. Shot words: two to four words, easy on a normal day, nothing you must go out for, nothing private.
12. Every privacy sentence is a promise: it must match `docs/legal/privacy.md` word for word in meaning.

---

## 6. What the legal pages say, and what the site must state

Sources: `docs/legal/privacy.md` (last updated 10 December 2026) and `docs/legal/terms.md` (last updated 9 December
2026; **it has an uncommitted edit in the working tree** adding "Apple is not a sponsor of the daily three and is not
involved in it in any way." under the daily three, the App Store rule for contests; its date was not bumped). The app
shows the same text (`src/app/privacy.tsx`, `terms.tsx`; `lib/legal.test.ts` checks they match). The site's
/privacy and /terms should carry the same words, copied from the final committed files.

### 6.1 Privacy, in short

- A photo entered for the daily three is public to everyone signed in, is voted on anonymously, and goes to Anthropic's
  AI judge. Photos with faces can't be entered (checked on the phone, nothing sent).
- Reels are made one of three ways: our server (photos and videos uploaded, made into a reel with AI services, deleted
  once made), words only (only text about each pick goes up), your phone (only the words the reel says leave, to be
  voiced). Whichever way, entries upload, and a posted reel uploads.
- Collected: Apple/Google sign-in email and name, username, profile photo, colour, time zone, birthday (13+ check, never
  shown), entries (~1280 px), votes and how long you looked, scores, reels, comments, likes, friends, blocks, reports,
  who watched a friend's reel for 2 s, today's photo/video count, style, consent times, reel feedback, push token,
  nudges, and clips you chose to share for improvement.
- Location inside photos is read only as rough labels ("place B, about 3 miles from place A"); the exact place never
  goes to AI. No contacts, nothing from other apps.
- **No ads, no analytics or tracking tools, never sold.**
- Processors: Supabase (accounts, database), Cloudflare R2 (files), our server, Anthropic (judge, writing), ElevenLabs
  and Fish Audio (voices, text only), Apple (notifications, sign-in), Google (sign-in).
- Who sees what: anyone signed in sees your username, colour, streak, points and entered photos (unless blocked); only
  friends see posted reels; nobody sees who voted what.
- Keeping: entries until account deletion; reel uploads deleted once made; notes up to a day; reels until deleted.
- Rights: copy, correction, deletion by email; GDPR / CCPA mentioned; complain to a local authority.
- Security: encrypted in transit, database access rules, photo and reel links expire after an hour.

### 6.2 Terms, in short

13+, real birthday, one account. Your content stays yours. Daily three: one photo per shot, swap up to three times
until 9 PM New York time; no faces; only photos taken that day; AI judge can be wrong; **points are just for fun, no
prizes, no money value**; house players run by RUSHES, marked, AI-made photos; no vote rings or multiple accounts.
Zero tolerance list (bullying, hate, sexual content, violence, self-harm, illegal, private info, impersonation, spam);
CSAM reported. Report and Block everywhere, reports looked at within 24 hours. "Made by AI": watch your reel before
you post it. Limits (reels per day; busy days may slip to the next day). As-is, no warranty. Account deletion in
Profile. App Store clause (Apple not responsible; third-party beneficiary). Ohio law and courts. Music credits.

### 6.3 What rushes.day itself must state

- **Contact:** konrad@konradfischer.com (footer, /support, /privacy, /terms).
- **Age:** "RUSHES is for people 13 and older."
- **Delete your account:** "In the app, go to Profile, then Delete account." It asks twice and can't be undone; or
  email. Apple requires this to be findable; put it on /support.
- **Report and block:** every reel, comment and profile has Report and Block; every photo in the daily three has
  Report; reports looked at within 24 hours.
- **AI disclosure:** reels and the judge's scores and lines are made by AI and can get things wrong.
- **Contest disclaimers** near any Board/points copy or on /terms: no prizes, points have no money value, Apple is not
  a sponsor, house players' photos are made by AI.
- **Music credits** for any preview played on the site (§7.2) on /credits, linked from the footer.
- **The website's own privacy:** the app's policy says nothing about rushes.day. Add a short section: a static site on
  Vercel, no cookies, no analytics (keep it that way, or the "no tracking" line stops being true for the brand); Vercel
  keeps short technical logs such as IP addresses to run the service. Konrad's call on exact words.
- **Trademarks** if Apple's badges or names are used: "Apple, the Apple logo, iPhone, App Store and TestFlight are
  trademarks of Apple Inc." Use Apple's official badge files unmodified, only once the app is live.
- **Copyright:** "© 2026 Konrad Fischer" (App Store copyright field). The App Store seller line shows the developer
  account holder's name instead (see `listing.md`); don't contradict it, just don't repeat it.
- After launch, App Store Connect's Privacy Policy URL and Support URL (now the repo / docs) should point to
  rushes.day/privacy and rushes.day/support, and the in-app invite link (`INVITE_URL`, §8) can point to rushes.day.

---

## 7. Assets

### 7.1 Pictures and video

| Asset | Path | Pixels | Licence / status |
|---|---|---|---|
| App Store slides, 6.9" (6) | `docs/app-store/screenshots/1-…6-….png` | 1320 x 2868, no alpha, 1.7–3.1 MB each | **unknown until Konrad looks** (assets.md row). Fonts PJS (OFL). Contents: AI house pictures, AI demo clips, AI preview stills, made-up usernames, no real person or brand. Untracked in git (local only) |
| App Store slides, 6.3" (6) | `docs/app-store/screenshots/6.3/` | 1206 x 2622, 1.5–2.6 MB | same |
| Raw screens (6) | `docs/app-store/screenshots/screens/{home,reel,style,board,friends,profile}.png` | 1170 x 2532, 1.8–4.2 MB | same. Use these inside your own phone frame; re-export as WebP/AVIF at 2x of display size |
| Slide source | `docs/app-store/screenshots/screenshots.html` + `render.sh` | renders 1320 x 2868 | ours; re-render with new words if needed |
| Style previews (6) | `mobile/assets/previews/{nature,roast,tiktokvoice,recap,story,oneline}.mp4` | 540 x 960, 8.0 s, 30 fps, H.264 + AAC stereo, -16 LUFS, 551–682 KB | footage: AI-generated stills with a slow zoom, "no real people, places or brands" (CREDITS.md; the tool that made them is not recorded). Music: see 7.2. Voices: Kokoro-82M (Apache-2.0), synthetic. **Nobody has listened to them yet** |
| Preview posters (6) | `mobile/assets/previews/*.jpg` | 540 x 960, 48–82 KB | first still of each preview, no caption, no music: no credit needed |
| Demo stills (4) | `mobile/assets/clips/clip1–4.jpg` | 540 x 960, ~80 KB | AI demo stills (assets.md): dog asleep on a sofa, pancakes, feet on a desk, a laundry floor. Used in onboarding. ok |
| Logo, wordmark | `mobile/assets/brand/logo.svg`, `wordmark.svg` | viewBox 230 x 100, 482.4 x 100 | ours |
| App icon | `mobile/assets/images/icon.png`, `icon-dark.png` | 1024 x 1024 | ours (favicon, apple-touch-icon, OG) |
| Splash logo | `mobile/assets/images/splash.png`, `splash-dark.png` | 496 x 216, transparent | ours |
| Fonts | `mobile/assets/fonts/` | – | OFL 1.1, ship the licence text with them |
| grain.png, glow.png | `mobile/assets/images/` | 256, 512 | ours, but the old "poster look": do not use |
| UI sounds | `mobile/assets/sounds/` | – | CC0; not for the site |

What each raw screen shows (all from the iPhone 17e simulator, status bar 9:41):

- `home` (light): header; deck with PLACE "a window" (a black cat on a chair, 711 PTS, #4, "a cat, a window, good
  light."), THING card (a red pepper) left, MOMENT "your 3 pm" (socks on a desk, 725) right; "Your reel in 07:09:28",
  pips, grid button; rings for You, paper.boat, night.owl, blue.kettle; "Make it early" + round "+"; glass tab bar.
- `reel` (dark, full bleed): two skateboards against a fence at sunset, caption "nobody landed it", back and mute glass
  buttons, heart 4, comments 0, share; lazy.otter, orange "recap" tag, Dec 7, "seen by 3.", "•••".
- `style` (dark): "pick a style." over the roast poster (basketball court at night); wheel with roast centred, its line
  and a red VOICED tag; "2 clips review" top right; a "let RUSHES keep these clips to improve the app" switch; "Go
  with Roast".
- `board` (light): track "Overall 1 2 3", "6h left"; podium night.owl 1,931 / You 2,226 (orange ring) / capta…
  1,898; rows 4–8 with judge lines and thumbnails (three marked as house players); "Vote".
- `friends` (light): search; "Today's Three 2 of 6 done"; six rows with three-part rings, "all three today", "2 of 3
  today", Nudge chips; "Invite friends".
- `profile` (light): "Your Reels 7", a large Nature documentary card (golden retriever asleep, "yesterday") and a grid
  (Roast Tue Dec 8, Recap Mon Dec 7, Storytime Sun Dec 6, more).

### 7.2 Credit lines the previews need (CC BY 4.0, `mobile/assets/previews/CREDITS.md`)

| Preview | Music | Credit |
|---|---|---|
| nature.mp4 | Grieg, Peer Gynt Suite No. 1, "Morning Mood", Musopen Symphony | public domain; no credit required (nice to list) |
| roast.mp4 | "Vicious" by Kevin MacLeod | required |
| tiktokvoice.mp4 | "Sneaky Snitch" by Kevin MacLeod | required |
| oneline.mp4 | "Sneaky Snitch" by Kevin MacLeod | required |
| recap.mp4 | "Scheming Weasel (faster version)" by Kevin MacLeod | required |
| story.mp4 | "Fluffing a Duck" by Kevin MacLeod | required |

The exact lines, wherever any of these files is shown (CC BY 4.0 also wants the change noted: "shortened and faded",
as terms.md says):

```
"Vicious" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/

"Sneaky Snitch" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/

"Scheming Weasel (faster version)" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/

"Fluffing a Duck" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/
```

A muted autoplaying video still contains the track: credit it anyway. The screenshots show preview stills only (no
audio), so they need no music credit. Voices: Kokoro-82M by hexgrad (Apache-2.0); the Apache licence covers the
software, not the speech, so a credit is optional. Do not credit the caption font by name on the site (it has the
brand word from rule 9 in its name; OFL asks no credit for text in a video).

### 7.3 Not usable

House players' original pictures (`supabase/house/photos/`, gitignored), anything users made, engine assets (Splice
stems, risers, light leaks, meme sounds, character art), SF Symbols outside the app (Apple's licence limits them to
apps on Apple platforms: draw or pick open-licence icons for the site; SF Symbols inside screenshots are fine), stock
photos, other brands' assets, Apple device art unless used under Apple's marketing rules.

---

## 8. What must NOT be claimed or shown

**Not shipped / not available**
- Not on the App Store yet. No App Store badge, no "Download" CTA, no `apps.apple.com/app/id6842667731` link and no
  `apple-itunes-app` smart-banner meta until it is live (that URL is not live). The CTA today is the public
  TestFlight link https://testflight.apple.com/join/jk2trFs6 ("Join the beta on TestFlight"; needs the TestFlight app;
  beta builds expire after 90 days). Note: the app's own invite and nudge messages (`INVITE_URL` in
  `components/friends/pieces.tsx`) already share the App Store URL, which is dead until release: pointing
  `EXPO_PUBLIC_INVITE_URL` at rushes.day would fix that in a future build.
- iPhone only (`supportsTablet: false`). No iPad, Android, Mac, Vision Pro or web app. Free, 174 countries, not China
  mainland.
- "Send as you go" (`PREPARE_DAY` false), the day inbox, the skeleton script and other engine switches: off, not
  shipped.
- Tester-only: the feedback card and notes, and the "let RUSHES keep these clips to improve the app" switch. **The
  `style` screenshot shows that switch** (and says "review", now "choose"): crop it out or say nothing about it.
- "This or that" voting is a second voting style kept "until one is picked" (profile.tsx). Lead with stars; don't
  promise both.
- Words only and Your phone need iOS 26 and a build with the maker; on the phone only Recap and Roast can be made.
  Checked in the simulator; not yet checked inside the app on a real iPhone (the maker itself ran on one on
  2026-12-09). If mentioned, say "on iOS 26" and keep it small.
- No levels, no nightly winners reel, no "2026: The Trailer", no weekly recap: rejected or never built.

**Styles and sounds**
- Only the six previewed styles. Not fight night, mission, time cards, reality, true crime or Quandale Dingle (live on
  the server with blocked or unknown voices and sound effects, kept for now by Konrad's call, "Look at another day" in
  assets.md), and never Family Guy (removed).
- Never "TikTok" (call the style "the flat robot voice"). Never imply a real narrator or show.
- The roast and tiktokvoice previews use stand-in voices; the real reels use other voices (the roast one's licence is
  still unknown). Don't present the preview voice as "the voice you get", and don't feature the roast voice.
- Preview audio has not been checked by ear: autoplay muted, sound only on a tap, and ask Konrad to listen first.

**Numbers and promises**
- Reel length: "about 20 seconds" (the approved slide). Timing: only the Where It's Made lines ("A few minutes",
  "About a minute", "Half a minute"). Not README's "35–45 s" or any cost per reel.
- "Every day, saved / all in one place": the app loads only **the last 14 days** of reels (`REEL_DAYS = 14` in
  `data/store.tsx`), though reels are kept until deleted. Don't claim an archive of every day.
- "Enter one to unlock voting" / "Enter a shot, then vote": the server switch `board_open` is on for App Review, so
  right now everyone sees and votes without entering. `contest_late` is on, so entries also stay open after 9 PM.
  Use wording that is true either way ("Vote on everyone's photos", "The board is final at 9 PM New York time").
- No user counts, ratings, reviews, testimonials, press logos, "#1", "best", "loved by". Don't fake an
  `aggregateRating` in structured data.
- Don't say "private by design" or "nothing leaves your phone" in general: entries always upload and go to Anthropic,
  and with our server the reel's photos and videos go up.
- No prizes. Points have no money value. Apple doesn't sponsor it.

**People and pictures**
- The board and Home pictures in the screenshots are AI house pictures under made-up names: never call them real
  users' photos. Konrad has not yet cleared the screenshots (assets.md "unknown until Konrad looks").
- No real people, no friends' content, no faces of anyone real. (The preview stills include AI-made people seen from
  behind or at a distance: basketball players, a skateboarder.)
- No per-style colours, velvet glow, film grain, gradient blobs, sparkles or SF Symbols on the site.

---

## 9. The licensing check for the site (repo rule)

`CLAUDE.md`: before building any new feature or asset, answer `docs/licensing/README.md` and add a row to
`docs/licensing/assets.md`. The site builders must do this; draft answers:

1. Third-party things: Plus Jakarta Sans and Nunito (OFL), the six preview videos (Kevin MacLeod CC BY 4.0 music,
   Grieg public domain, Kokoro Apache-2.0 voices, AI stills), the App Store screenshots, Vercel hosting, Apple's names
   (TestFlight, later the App Store badge).
2. Owners and licences: as above; the AI stills' generating tool is not recorded in CREDITS.md (ask or note).
3. Commercial use on a public website: OFL yes (ship the licence), CC BY 4.0 yes with credit, Apple badges only per
   Apple's marketing guidelines.
4. Copies a person or franchise: no, provided rule 9 of §5.2 holds (no "TikTok", no real narrators).
5. Credit lines: yes, the four Kevin MacLeod lines on /credits.
6. Public repo: fonts and previews are already committed; the App Store screenshots folder is untracked and not
   cleared, so don't commit copies under `site/` until Konrad has looked.

Draft row for "pictures and video": `rushes.day landing site, 2026-12-10 | site/ (Vercel) | serves the app's OFL
fonts with their licence files, the six style previews with their CC BY credit lines on /credits, the app icon and
brand SVGs (ours), and App Store screenshot captures; no new music, voice, font, picture or name | ok once Konrad
clears the screenshots (their row is unknown)`.

---

## 10. Facts for SEO and metadata

- Name "RUSHES"; App Store name "RUSHES: Three shots. Every day"; subtitle "Your day, cut into a reel".
- Category Photo & Video, secondary Social Networking. Age rating 13+. Price free. iPhone only. Version 1.0.0.
  App Store id 6842667731 (use in metadata only once live). Bundle id com.konradfischer.rushes.
- Draft keywords (listing.md): highlight, recap, video, editor, montage, daily, photo, contest, friends, trailer,
  vlog, camera, roll, memories.
- "Rushes" are film dailies (`docs/design-research.md` §3): the raw footage of a day's shoot. A good line for an About
  or footer note if wanted.
- JSON-LD `SoftwareApplication` (or `MobileApplication`): operatingSystem iOS, applicationCategory
  PhotographyApplication, offers price 0; no rating.
