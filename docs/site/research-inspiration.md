# rushes.day: visual and interaction inspiration

Written 2026-12-10 for the RUSHES marketing site (`site/`, plain HTML/CSS/JS, Vercel). Companion to
`research-niche.md` (what rival apps' pages say and sell); this one is about **how a page looks and moves**.
`mobile/DESIGN.md` is law: where an idea here fights it, the app's rules win, and each idea says which way it falls.

## How this was done

- 30 live sites loaded in headless Chrome at 1440x900 (five screenshots spread over the page) and four of them again
  at 390x844, plus the H1 font, size and tracking, body colours, and a motion inventory read from the DOM (GSAP,
  Lenis, Framer, `animation-timeline`, `view()`, `linear()`, view transitions). Screenshots stayed in the session
  scratchpad, not in the repo.
- Consumer apps and brands: family.co, amie.so, cosmos.so, daylightcomputer.com, teenage.engineering, arc.net,
  posthog.com, linear.app, bereal.com, lapse.com, gentler.app, mymind.com, rabbit.tech, nothing.tech,
  headspace.com, lux.camera, rive.app, honk.me, culturedcode.com/things, Wordle, partiful.com, locket.com,
  retro.app, flighty.com, notboring.software, 1se.co, opal.so, and Framer's sticky-phone demo.
- Galleries: Dribbble searches "app landing page", "mobile app website", "minimal landing page orange",
  "playful app website", "iphone app landing page minimal"; lapa.ninja/category/app; land-book.com
  (mobile-app category); onepagelove.com (app and fun genres); landingfolio.com (mobile-app); godly.website.
- Could not read: Awwwards (returns 403 to an automated browser), Mobbin (login wall). godly.website now 301s to
  recent.design, which is mostly component shots, not whole sites.
- Also read the app's own motion code, because the best ideas turned out to be the app's: `mobile/src/components/brand.tsx`
  (Launch), `components/making/Stage.tsx` (the dot hopping between scenes), `lib/notify.ts` (the real notification words).

## What the galleries say, in one paragraph

The galleries are mostly SaaS and AI templates. Dribbble's top "app landing page" shots are the exact look Konrad
rules out: a hand holding a phone over a purple-to-pink gradient, 3D blobs, laurels, stat rows ("10x", "65%").
lapa.ninja and land-book's mobile-app filters are 80% fintech and AI dashboards. The useful material came from
real consumer apps' own sites, and from a handful of Dribbble shots that share one look: cream ground, very big
black type, one orange pill, the product cropped tight (the closest is the editorial "Tiny bites. Big firsts."
style that surfaced in the "playful app website" search, and the tilted-phone fan in
[Ghia](https://dribbble.com/shots/26413800-Ghia-Casual-Bold-Editorial-Beverage-Mobile-App-Website-Design)).
Treat the galleries as a list of what not to do.

## One caution before using any picture

The photos in the app screens and previews (the cat on the chair, the pepper, the skateboards) are AI-made house
pictures and AI demo clips, not users' photos (`docs/licensing/assets.md`, the "house players' pictures" and "App
Store screenshots" rows). They are fine labelled as what they are and never passed off as someone's photo; the
screenshots row is still **unknown** until Konrad looks. Ideas 6, 10, 15, 16 and 17 use them: put a quiet
"Sample pictures" line near them, and add a row for the site to `assets.md` before building, as `CLAUDE.md` asks.

## The ideas

Each idea: where it was seen, what it would be on rushes.day, how to build it with no framework, whether it
**fits** the rules (two colours, no gradient behind content, nothing a tap starts runs past 300 ms, one count per
screen, the dot means something), and how hard it is (**S** an hour or two, **M** half a day, **L** a day or more).

### Brand and the dot

**1. Play the app's Launch as the hero's first second.**
Seen in: the app itself. `brand.tsx` winds the logo up, morphs the dot into the R and the wink into the first S,
rushes H, E and the last S in from the left, and lands on the wordmark, 840 ms. `brand-data.ts` already holds every
shape as point lists with matching point counts (`MORPH.dot/r/wink/s`, `LETTERS`, `ARMS`).
On the site: the page opens on the logo, it turns into RUSHES, and the headline settles under it. Once per visit
(`sessionStorage`), static wordmark under `prefers-reduced-motion`.
Build: inline SVG; one `requestAnimationFrame` clock; port `between()`, `seg()`, `outBack()` line for line (they are
plain math). Copy the arrays into a small `brand-data.js`, do not hand-redraw them.
Fits: yes. It is the app's own motion and is not started by a tap. **M**.

**2. The orange full stop is the dot.**
Seen in: RUSHES' own App Store screenshots ("Three shots. Every day." with orange stops); rabbit.tech colours whole
headlines orange, which is one step too far for RUSHES.
On the site: every section title ends in an orange stop that pops in (scale 0 to 1, one small overshoot) as the
title enters the screen. Titles stay ink.
Build: `<span class="stop">.</span>`; `animation-timeline: view(); animation-range: entry 40% cover 30%;` with the
`object` spring as a `linear()` curve; inside `@supports (animation-timeline: view())`, plain visible stop otherwise.
Fits: yes. **S**.

**3. One dot hops from section to section.**
Seen in: the app's making screen (`Stage.tsx`: the dot hops to each new scene in 450 ms); arc.net's section tracker
does the same job with a pill.
On the site: a single fixed orange dot leaves the logo and lands on the full stop of whichever section title is
nearest the middle of the screen, so "the dot is now" literally follows you down the page.
Build: IntersectionObserver picks the active title; read the stop's `getBoundingClientRect()`; move one fixed dot
with `transform` and the `object` spring (`linear()`), 450 ms like the app; hide the per-title stops while it sits
on them. Recompute on resize. Under reduced motion, use idea 2 only.
Fits: yes, and it is the most "RUSHES" idea on this list, but it can feel busy: keep it to the four or five main
titles. **M** to **L**.

**4. The wink blinks.**
Seen in: headspace.com (the smiling mark beside "Stay in the loop" and the eyes in its word strip); the app logo.
On the site: the arc squeezes shut and opens (scaleY 1 to 0.15 to 1, 180 ms) when you hover or focus the logo, when
the CTA is hovered, and once when the footer wordmark comes into view.
Build: CSS keyframes on the `<path>` with `transform-box: fill-box; transform-origin: center`.
Fits: yes, under 300 ms. **S**.

**5. The dot follows the cursor.**
Seen in: custom-cursor studio sites (cuberto.com is the usual reference); none of the app sites above do it.
On the site: on a desktop mouse only (`@media (pointer: fine)`), the hero's dot trails the cursor with a spring lag
and goes home when the pointer stops.
Build: `pointermove` + rAF lerp; off for touch and reduced motion.
Fits: bends rule 4 (the dot means something or it is not there). If used at all, hero only, as an easter egg. **S**.

### Hero and headline

**6. Photos inside the sentence.**
Seen in: cosmos.so ("Find your next go-to outfit" with a small photo chip set into the line); mymind.com (the
words "notes", "bookmarks", "images" as outlined pills inside the sub-line).
On the site: "Every day, the same three shots: a thing [photo], a place [photo], a moment [photo]." The chips are
12 px-radius crops of the app's own sample photos (the cat on the chair, the pepper, the skateboards).
Build: inline `<img>` with `height: 0.8em; border-radius: 12px; vertical-align: -0.1em`, `alt=""`.
Fits: yes (photos bring their own colour, rule 1). **S**.

**7. One word that changes.**
Seen in: cosmos.so (the H1 cycles "lamp with character", "go-to outfit").
On the site: "Your day, cut into a [roast / nature doc / recap / story]." swapping every 2.4 s, 140 ms slide
(`motion.swapMs`). Ideally the word changes in step with the video in idea 8.
Build: a stack of spans, translateY swap; pause on hover and when off screen; static and full sentence for screen
readers (`aria-hidden` on the moving part).
Fits: yes. **S**.

**8. Style chips under a playing phone.**
Seen in: flighty.com (a segmented control under the hero phone, "Preflight / At the airport / After landing",
swaps what the phone shows); honk.me cycles its phone screen on its own.
On the site: a phone frame playing the six 8-second previews in `mobile/assets/previews/*.mp4` (posters as the
`poster`), with the chips Roast, Nature doc, Recap, Story, One line, TikTok voice under it. The selected chip is
orange with ink words, the rest `fill` with ink words, exactly rule 8. Tap swaps the video with a 240 ms cross-fade.
Muted autoplay, a glass unmute button over the video, credit lines from `previews/CREDITS.md` under it.
Build: one `<video muted playsinline loop preload="metadata">` per style, only the visible one playing;
IntersectionObserver pauses it off screen; chips are real `<button aria-pressed>`.
Fits: yes, and it is the one thing that shows what the app makes. **M**.

**9. A live countdown to 9 pm.**
Seen in: the app's Home ("Your reel in 07:09:28"); Wordle's "next puzzle in"; arc.net's hero ("Arc is shutting
down in 12 days").
On the site: "Tonight's reels in 07:09:28" in Nunito Black with tabular figures, ticking each second, worked out
from the visitor's own clock (`mobile/src/lib/time.ts` has the rule: 21:00 local). After 9 pm it reads "Tonight's
reels are out."
Build: `setInterval` 1 s, `font-variant-numeric: tabular-nums`, `aria-live="off"` with a static label.
Fits: yes. One count on that screen only (rule 5). **S**.

**10. A three-card fan instead of a single phone.**
Seen in: locket.com and cosmos.so scatter tilted photos around the hero; Partiful fans its invite cards in 3D.
Full scatters are clutter; a fan of three is not.
On the site: the THING, PLACE and MOMENT cards from Home, slightly fanned (-6, 0, 6 degrees); on hover they
spread; on a phone they become a swipeable row with `scroll-snap`, like Home's carousel.
Build: CSS transforms and `scroll-snap-type: x mandatory`.
Fits: yes (cards are things you tap as one unit, and here they are the shots). Do not add stickers. **S** to **M**.

### Showing the app

**11. Phones cropped by their card.**
Seen in: family.co (each phone sits in a warm cream card and is cut off by the card's bottom edge: no hand, no
table, no full device).
On the site: the raw screens (`docs/app-store/screenshots/screens/*.png`) in a thin phone frame inside a
`surface` card, radius 24, `overflow: hidden`, the bottom third cut off.
Build: CSS only. Use the raw screens, not the composed App Store PNGs (those already carry a headline).
Fits: yes. **S**.

**12. A sticky phone whose screen changes as you scroll.**
Seen in: Framer's Sticky Phone Scroll (stickyphonescroll.framer.website: text on the left, the phone fixed in the
middle, the screen swaps per step, pager dots under it); Apple's product pages.
On the site: Shoot, Score, Vote, Reel as four steps of words; the phone holds still and swaps Home, the score card,
the Board, the reel. Skip the Framer demo's per-step background colours and its pager dots (two colours; one count).
Build: `position: sticky`; IntersectionObserver with `rootMargin: "-50% 0px"` picks the step; 240 ms cross-fade.
On phones, no sticking: each step gets its own cropped phone (idea 11).
Fits: yes. **M**.

**13. The lock screen with the real notification.**
Seen in: bereal.com ("It's Time to BeReal" over a 9:41 lock screen with the notification); flighty.com (live-looking
notification cards fade in round the hero phone: "Mom landed in New York").
On the site: a lock screen built in HTML (not a picture), 9:41, with the app's own words from `lib/notify.ts`:
"today's three." with the day's three shots, then "results are in.", then "your reel is ready." stacking in one by
one as the section scrolls into view.
Build: three glass rows, `@starting-style` or a class added by IntersectionObserver, `object` spring.
Fits: yes. Keep it to these three. **S** to **M**.

**14. The Board, with a vote you can cast.**
Seen in: flighty.com's Passport leaderboard (podium cards for 1st to 3rd, rows under it; it uses a 3D trophy, which
rule 10 rules out); the app's own Board.
On the site: the top three cards and four rows from `screens/board.png`, rebuilt in HTML, and one Vote button. Tap
it and "You" climbs from 4 to 3: the rows swap places and the rank numbers change.
Build: same-document View Transitions (`document.startViewTransition`, Baseline since October 2025) with a 240 ms
`::view-transition-group` duration; without support, swap instantly.
Fits: yes. Ranks are numbers; your row gets the orange wash like the app. **M**.

**15. Scores that count up.**
Seen in: the app's shot card ("711 PTS #4"); stat sections on most SaaS pages (where it is slop, because the numbers
are made up; here the number is the product).
On the site: one card's score counts from 0 to 711 when it enters view, in Nunito Black, tabular figures.
Build: rAF over 500 ms with the ease curve; the final number in the HTML for no-JS and screen readers.
Fits: yes (not started by a tap). One per page. **S**.

**16. Every day, kept.**
Seen in: 1se.co (a cloud of day tiles, "FRI 1", "SAT 14", around the hero video, and a calendar grid with today's
cell in orange); teenage.engineering (its home page is now a 25-door advent calendar of numbered tiles).
On the site: a month grid of reel posters (the six `previews/*.jpg` reused across days), today's cell with an orange
ring and the dot, empty days in `fill`. Hover lifts a tile. Teenage Engineering's date-locked doors are charming but
too much build for one section.
Build: CSS grid, `aspect-ratio: 9 / 16`, lazy images.
Fits: yes. **M**.

**17. Words over a reel.**
Seen in: partiful.com (the hero photo carries two chat bubbles, "what's happening friday???" and "nothing yet lol").
On the site: the skateboard reel poster with its own line ("nobody landed it") and one friend's comment bubble under
it, the way Friends shows a day.
Build: absolutely placed bubbles in `surface` / `fill`, no gradient behind them.
Fits: yes. **S**.

### Page furniture and motion

**18. From day to night.**
Seen in: bereal.com (all dark, the photos carry the colour); daylightcomputer.com (switches from a bright page to a
black section lit only by amber for "Goodbye, blue light").
On the site: the page is cream while it talks about the day (shoot, score, vote) and turns ink at the section that
says the reel comes at 9 pm, then stays dark through the styles and the reel. The story of the app is the scroll.
Build: a wrapper whose CSS variables flip to the dark set; either scroll-linked (`animation-timeline: view()` on
`background-color` over a short range) or an IntersectionObserver class with a 240 ms transition. A flat colour
change, never a gradient band.
Fits: yes (cream and ink are the two greys of the two colours). **S** to **M**.

**19. A floating glass pill for the call to action.**
Seen in: gentler.app (its nav is a glass pill floating at the bottom like an iOS tab bar); partiful.com (glass pill
nav at the top, also on phones); daylightcomputer.com (a pill top right with an orange "Order now").
On the site: on phones, a glass pill pinned to the bottom with the orange "Join the beta" button; on desktop, a pill
top right. It is the only thing that floats (rule 9).
Build: `position: fixed; backdrop-filter: blur(20px) saturate(1.4)` with a solid fallback; respect
`env(safe-area-inset-bottom)`.
Fits: yes. **S**.

**20. A QR code for people on a computer.**
Seen in: cosmos.so (a small floating "Get the app" card with a QR, bottom right); locket.com (the QR sits on the
phone in the hero).
On the site: RUSHES is iPhone only, so a desktop visitor gets a small card with a QR to the TestFlight link (later
the App Store); an iPhone visitor gets the button. One constant switches both.
Build: generate the QR as SVG once with a local script and commit the file, never a third-party QR API; ink on
cream, the dot in the middle (keep high error correction so the dot does not break it).
Fits: yes. **S**.

**21. A huge wordmark at the bottom.**
Seen in: partiful.com (the logo fills the footer's width); daylightcomputer.com (a giant amber "daylight" cut off
at the top); locket.com (a faint "BEST FRIENDS FIRST" at the foot).
On the site: "RUSHES" with the dot and wink, Nunito Black, orange, sized to the page width, the wink blinking once
(idea 4) as it comes into view. The last thing on every page, including privacy and terms.
Build: inline SVG wordmark (`mobile/assets/brand/wordmark.svg`) at `width: 100%`.
Fits: yes. **S**.

**22. A section tracker.**
Seen in: arc.net (now "A farewell to Arc": a sticky pill of tabs, Spaces / Themes / Folders / Sidebar, that follows
the section you are reading and jumps on tap).
On the site: Shoot, Score, Vote, Reel, Friends as chips; selected is orange.
Build: sticky `<nav>`, IntersectionObserver, `scrollIntoView({behavior:"smooth"})`.
Fits: only if idea 12 has no pager of its own, and not together with idea 3 (one count per screen). **S** to **M**.

**23. A word strip.**
Seen in: headspace.com (a yellow band, "find some headspace" with a pair of eyes between each); flighty.com (a
marquee of airport codes with coloured dots).
On the site: "a thing, a place, a moment" with the small logo between each, sliding slowly, once on the page.
Build: duplicated content, `@keyframes` to `translateX(-50%)`, paused on hover, still under reduced motion,
`aria-hidden` (the words are said elsewhere).
Fits: yes, but it is decoration; only if a page needs a breath between two heavy sections. **S**.

**24. Cards that stack as you scroll.**
Seen in: Bramus' scroll-driven demos (scroll-driven-animations.style/demos/stacking-cards/css/).
On the site: the six style posters stack one over another as you scroll, each scaling back a touch as the next lands.
Build: `position: sticky` with growing `top`, `animation-timeline: view()` for the scale.
Fits: yes. An alternative to idea 8 for showing the styles; do not build both. **S** to **M**.

### Seen and ruled out

| Seen on | What | Why not |
|---|---|---|
| lapse.com | a card whose background cycles pink, purple, blue; film grain over the page (`grained.min.js`) | gradient behind content, a third hue, noise |
| mymind.com, amie.so | soft glow blobs and pastel gradients behind everything | gradients behind content |
| family.co, headspace.com | multicolour mascot illustrations | other hues, stock decoration |
| honk.me, locket.com | stickers, hearts and badges round the phone | rule 10, clutter |
| notboring.software | 3D chrome letters | other hues, heavy |
| posthog.com | the whole site as a desktop with windows | a different product's joke |
| Dribbble's top shots | a hand holding a phone; laurels; "10x" stat rows | Konrad's no-AI-slop list |
| flighty.com, gentler.app, culturedcode.com/things | award laurels and a trophy | no awards yet, and rule 10 |
| rabbit.tech | headlines set in orange | orange is for the main button, the selected thing and the dot |

## What the phone versions showed

All four sites checked at 390 px (Partiful, Cosmos, Gentler, Locket) keep the main button above the fold, put the
nav in a pill, and drop desktop extras: Cosmos and Locket swap their QR for one big button ("Download app", "Get
[icon] Locket"). Most rushes.day visitors will arrive on an iPhone from a shared link, so design the 390 px page
first and treat desktop as the wide version of it.

## Notes on the techniques (support as of December 2026)

- **Scroll-driven animations** (`animation-timeline: scroll()/view()`, `animation-range`): Chrome 115, Safari 26.0
  (September 2025), Firefox 159 (October 2026, on by default), so Baseline newly available. Still wrap in
  `@supports (animation-timeline: view())`. Safari 26.5 fixed wrong progress near 0% and 100%; WebKit does not
  accelerate them yet, so animate `transform` and `opacity` only.
  [WebKit, Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/),
  [WebKit guide](https://webkit.org/blog/17101/a-guide-to-scroll-driven-animations-with-just-css/),
  [InfoQ on Firefox 159](https://infoq.com/news/2026/12/firefox-159-scroll-animations),
  [demos](https://scroll-driven-animations.style).
- **Springs in CSS** with `linear()`: turn the app's two springs (`snap` 420/34, `object` 260/20, mass 1) into
  `linear()` strings once with the [Linear() Easing Generator](https://linear-easing-generator.netlify.app/) and keep
  them as `--spring-snap` / `--spring-object` with their durations. Never on `opacity` (overshoot flickers).
  [Josh Comeau](https://joshwcomeau.com/animation/linear-timing-function),
  [Chrome](https://developer.chrome.com/docs/css-ui/css-linear-easing-function).
  The ease curve stays `cubic-bezier(0.22, 1, 0.36, 1)`.
- **View Transitions**: same-document is Baseline (October 2025), fine for idea 14. Cross-document
  (`@view-transition { navigation: auto; }`) works in Chrome 126+ and Safari 18.2+, partial in Firefox: fine as a
  progressive extra between the landing page and privacy/terms.
  [web.dev](https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available),
  [Chrome](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document).
- **Everything else** is IntersectionObserver, `position: sticky`, `scroll-snap`, `@starting-style`, `backdrop-filter`
  and `prefers-reduced-motion`. No library is needed for anything on this list. Of the 30 sites, only mymind loaded
  GSAP, and Partiful and Nothing loaded Lenis smooth scrolling; RUSHES wants neither (smooth-scroll hijacking fights
  the phone's own scrolling).

## Top 10 for RUSHES, ranked

1. **Style chips under a playing phone (8).** The only idea that shows what you get at night; real previews, real
   chips, the app's rule 8 as a web control.
2. **The app's Launch as the first second (1), with the wink (4).** The site opens the way the app opens; the
   shapes already exist.
3. **The orange full stop is the dot (2),** growing into **the dot that hops between titles (3)** if time allows.
   One small motif that ties every section to the logo.
4. **From day to night (18).** Cream for shooting and voting, ink from "at 9 pm". The page tells the app's day.
5. **A live countdown to 9 pm (9).** One real, ticking thing on the page, straight from Home.
6. **The Board with a vote you can cast (14).** Makes the contest a toy in ten seconds.
7. **Photos inside the headline (6)** with **the three-card fan (10)** under it. Says "three shots" before anyone reads.
8. **A sticky phone that changes as you scroll (12)** for Shoot, Score, Vote, with **cropped phones (11)** on mobile.
9. **A glass pill for "Join the beta" (19)** on phones, **a QR (20)** on computers, one constant for the App Store later.
10. **The huge winking wordmark at the bottom of every page (21).**

Next in line: the lock screen with the real notifications (13), every day kept (16), the changing word (7).

A page built from these, top to bottom: Launch into "Three shots. Every day." with the photo chips, the fan and the
countdown; Shoot, Score, Vote on the sticky phone; the Board toy; the turn to night at "At 9 pm, your day becomes a
reel."; the style chips and video; every day kept; the beta button; the wordmark. Each section has one idea and one
title ending in the dot.
