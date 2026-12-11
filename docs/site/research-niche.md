# rushes.day: what the niche's landing pages do

Written 2026-12-10 for the RUSHES marketing site (`site/`, static HTML/CSS/JS on Vercel).
Read with `mobile/DESIGN.md`: where a pattern here fights the app's rules, the app's rules win.

## How this was done

- 20 live sites loaded in headless Chrome (desktop at 1440x900, iPhone at 390x844), scrolled top to
  bottom with a screenshot every 900 px, plus the page's title, meta tags, headings, fonts, button labels,
  scripts and a motion inventory (CSS animations, easing curves, scroll timelines, reduced-motion rules)
  read from the DOM. Screenshots were kept in the session scratchpad only, not in the repo.
- Read properly: BeReal, Locket, Retro, Lapse, Dispo, 1 Second Everyday, Partiful, Howbout, Glass,
  Daylio, Amo, Flighty, Opal, (Not Boring) Software, Captions, Mojo, VSCO, Lux (Halide), a Dribbble search
  for "photo app landing page", and Airbuds (now redirects straight to its App Store page as Tunesimo).
- Tried and failed: Zenly and Poparazzi (both dead; the Wayback Machine page rendered blank, then was
  offline), noplace.com (renders only its logo), Day One (bot check), Yope (certificate error),
  Shuffles (WordPress error). Not counted.
- Direct rivals (same prompt for everyone, every day): pov, dibil, RivalReel, Daily Photo Mission,
  Kapmo. Search found them only as App Store or Product Hunt listings, no real websites. Nobody owns
  "daily photo challenge app" on the web yet.

## At a glance

| Site | What it is | Hero says (short) | Product shown as | Main CTA | Length |
|---|---|---|---|---|---|
| BeReal | daily photo, random time | "Your daily dose of real life." | full-bleed video of real moments | one text link "Get the app" | 4 screens |
| Locket | friends' photos on Home Screen | "Best Friends First" | Home Screen with widget, stickers around | desktop: QR. phone: big pill | 2 screens |
| Retro | weekly photo recap | "Your friends, week to week" | the app's week strip itself, no phone | store badges, bottom right | 1 screen |
| Lapse | film-style camera + journal | "friends not followers" | lifestyle photo of a hand holding a phone | App Store badge inside the art | 1 screen |
| Dispo | disposable camera app | wordmark + "live in the moment" | two tilted 3D phones | two stacked pills | 2 screens |
| 1 Second Everyday | 1 s a day into a film | "Remember & Relive Years In Minutes" | wall of date-stamped tiles, one video in the middle | yellow pill, repeated 15 times | 6 screens |
| Partiful | party invites | "Parties are back" | party photo with chat bubbles typing | "Create event" + "Get the app" | 12 screens |
| Howbout | shared calendar | long sentence headline | frameless screen, face stickers | desktop badges, phone one pill | 1 screen |
| Glass | paid photo community | "Fall in love with photography again" | members' photos, masonry | "Sign Up" | 7 screens |
| Daylio | mood journal | app icon + name | tilted phone render | huge store badges | 7 screens |
| Flighty | flight tracker | "Get the truth when you travel" | phone in a real hand, notification cards around | "Get the app" with QR on desktop | 15 screens |
| Opal | screen time | "Attention on autopilot." | cinematic cave render | three store badges | 18 screens |

Style references outside the niche (Not Boring, Captions, Mojo, VSCO, Lux) are in their own section below.

## Site by site

### BeReal (bereal.com) — the ritual, said once
- **Hero:** black nav, then a full-screen video that cycles real, messy moments (friends in a car, a cat
  in a fisheye). Wordmark, two-line headline, one text link with an arrow. No subhead, no badges.
- **Sections:** three alternating rows (phone left, words right, then swapped): the daily notification,
  the front-and-back photo, seeing what friends really do, ending with a small "(P.S. no AIs allowed)".
  The headline repeats at the bottom as a bookend. Footer is mostly for advertisers.
- **Phone:** small, flat, upright phones showing the lock screen with the app's own notification. The
  notification tells the ritual better than any paragraph.
- **Motion:** Framer; the video and phones fade in. Calm.
- **Tone:** short declarative lines, a wink at the end.
- **Fresh:** one idea per row; the notification as the hero of a section; the bookend line.
- **Tired:** cookie banner covers the headline on iPhone; paragraphs of "authentic", "global ritual" talk.
- **SEO:** title is just "BeReal", description equals the headline, no structured data.

### Locket (locket.camera) — device-aware CTA, warm cream
- **Hero:** a 2-second intro (the slogan in jittery stop-motion letters), then a Home Screen with the
  Locket widget, ringed by stickers, small friend photos and a QR card ("scan with your phone").
  Under it: logo + one line about friends moving onto your Home Screen.
- **CTA:** desktop gets the QR code and a nav "Download"; iPhone gets one fat orange pill with the logo
  inside the words. The page knows which device you are on.
- **Sections:** after the hero, four cards (help, parents, partners, careers) and a footer with the slogan
  as a giant faded wordmark. That's all.
- **Look:** cream background `#FFFBF1`, SF Pro Rounded everywhere, one yellow-orange. Very close to
  RUSHES' cream and orange.
- **Motion:** stickers float in; transitions on `cubic-bezier(0.4,0,0.2,1)`; respects reduced motion.
- **Fresh:** QR for desktop, pill for phone; brand colour carried by real objects, not gradients.
- **Tired:** sticker pile (hearts, megaphone, "I ♥ LOCKET") is busy; splash intro delays the page.
- **SEO:** good title ("Locket - Best friends first"), clear description, WebSite JSON-LD, animated GIF
  as the share image.

### Retro (retro.app) — the product is the hero
- **Hero:** a short intro (logo on black, then one photo card labelled with a year and a name flips in,
  then unfolds into the week). Then: chrome logo, a tight condensed serif headline, and a strip of four
  real photos from someone's week with a fifth grey tile holding a big "+". The "+" is the whole pitch:
  this is your week, add to it.
- **CTA:** two store badges in the bottom-right corner. Nothing else asks for anything.
- **Sections:** none. One screen. On iPhone the strip becomes an accordion (one photo open, others slivers).
- **Motion:** native CSS scroll-driven animation (`animation-timeline`), no library.
- **Fresh:** no phone frame at all, just the app's own object (the week strip) at poster size. Real,
  good, unstaged photos.
- **Tired:** nothing, but there's no description meta and nothing for search to read.

### Lapse (lapse.com) — one card, one badge
- **Layout:** split screen. Left: an elegant serif-italic slogan, three short paragraphs about the pressure
  of posting, social icons. Right: a rounded card with a hand holding a phone over warped psychedelic
  type, App Store badge sitting inside the card. On iPhone the card is the whole screen.
- **Motion:** a film-grain overlay animation.
- **Fresh:** the badge living inside the artwork; one-screen honesty.
- **Tired:** emoji in the nav ("FAQs 🙋", "press 📢"); the paragraphs argue rather than show.

### Dispo (dispo.fun) — a link page with a phone on top
- Two tilted 3D phones on a starfield, wordmark + "live in the moment", two big pills ("Get the app",
  "Get the merch"), then FAQ/guidelines/terms/privacy as a list with film-roll icons, gradient footer.
- **Fresh:** legal pages treated as first-class, friendly links.
- **Tired:** 3D phone render on space dust; gradient footer. No meta description.

### 1 Second Everyday (1se.co) — date stamps sell "every day"
- **Hero:** a wall of rounded photo/video tiles, each stamped with a day ("FRI 1", "SAT 14", "FEB"),
  drifting slowly (CSS `slideFadeContinuous`, ~5 s, staggered), one portrait video in the middle with a
  "Play Full Video" pill, yellow "Download App For Free" pill on top, star row and "10 Million+".
- **Sections:** press logos → use-case carousel (new year, pets, pregnancy...) → three features with
  calendar screenshots ("Today" cell in orange) → the TED talk → repeat CTA → email form → QR + badges.
- **Fresh:** the date stamp on each tile. It says "a day" without words. The calendar grid with today in
  orange is exactly RUSHES' profile.
- **Tired:** the same CTA 15 times; Title Case on every line; generic feature names; the calendar
  thumbnails look generated or stock, which undercuts a memories app. Title is "1se.co", no description.

### Partiful (partiful.com) — the best long page in the set
- **Hero:** black, a huge hand-cut condensed caps headline, one-line subhead, two buttons (web "Create
  event", "Get the app"). Right: a real party photo with two chat bubbles; the second one types ("...")
  and then lands. On iPhone the headline sits on one line and the photo follows.
- **Sections:** press quotes → 3 steps ("one link, everyone's in", with "Takes 30 seconds" under the
  button) → a fanned 3D carousel of real user invites → city links (SEO) → a pinned phone in the middle
  of the screen while the headline (left) and a short line + button (right) swap per feature → more
  products → App Store reviews carousel → final CTA → footer.
- **Closing:** a spiral of hundreds of real invite covers swirling around a black "GET THE APP" pill with
  "Your social life will thank you". Then a dark rounded footer card with a giant wordmark.
- **Motion:** Framer + Lenis smooth scroll, plus CSS scroll timelines. The pinned phone and the spiral
  are the two big moments; everything else is quiet.
- **Fresh:** real user content as decoration (invites, not stock); the typing bubble; pinned phone with
  swapping screens; microcopy under the button; content-ringed final CTA; wordmark footer.
- **Tired:** smooth-scroll hijack; press-logo strip.
- **SEO:** keyword title ("Free Online Invitations with RSVP Tracking"), full description, city pages.

### Howbout (howbout.app) — one screen, one sentence
- Dark, a big bold sentence headline with a warm second line, store badges (desktop) or one gradient
  "Get the app" pill (iPhone). Right: a frameless app screen with face cutouts and emoji stickers
  (lips, a dancer, sparkles). Rive for animation. Footer links to "use cases" pages (couples, roommates,
  shift workers...) and literally a link called "SEO stuff".
- **Fresh:** the device-aware CTA again; use-case pages for long-tail search.
- **Tired:** ✨ sparkle emoji, gradient logo and gradient button.

### Glass (glass.photo) — let the photos do it
- Centered headline and grey subhead, a search field, a row of category chips, then a full-width
  masonry of members' photographs. Then a wall of member quotes, "Explore" by category/camera/lens,
  two small value blocks, sign-up. A discount bar floats over the photos.
- **Fresh:** the content is the hero; chips double as navigation and as proof of range.
- **Tired:** the discount bar on top of the best part of the page.

### Daylio (daylio.net) — the 2018 app page
- App icon, name, keyword subtitle, a promise line, two huge store badges, laurel wreaths ("Apps We
  Love", "Editors' Pick"), a tilted 3D phone, star emoji and "TRUSTED BY 20 000 000 M+". Then steps
  ("select your mood", "select activities"), a long feature list, press quotes, ratings, a
  **"Truly Private and Secure"** section with privacy and FAQ, final CTA, cookie banner.
- **Fresh:** a plain privacy section on the landing page itself. For a photo app that's worth copying.
- **Tired:** everything else: laurels, tilted phone, stat soup, keyword-stuffed title.

### Amo (amo.co) — a studio page, not an app page
- A handwritten logo draws itself, then a paper-cutout collage (palm trees, beach umbrellas, a giant
  cursor) frames two product cards. Meta description is two words about friends.
- **Fresh:** the logo drawing itself. RUSHES' dot-and-wink could do the same in 400 ms.
- **Tired:** intro you have to wait through; no explanation of anything.

### Flighty (flighty.com) — the day as a story
- **Hero:** centered bold headline, one long subhead, two award chips, then a phone in a real hand with
  notification cards fanned around it ("Mom landed", "Gate changed"...). At the bottom of the hero a
  pill bar: **Preflight / At the airport / After landing / Download**. Each tab swaps the phone screen;
  the last one shows a QR code. The page's spine is the timeline of your trip.
- **Sections:** press marquee → a dark bento of feature cards → import → share with family → Flighty
  Passport ("a hall of fame for your flying history", lifetime stats) → airports → reviews → final
  "Have a nice flight!" with a one-line promise and the CTA → footer with "Compare" pages (vs each rival).
- **Motion:** Framer + three.js; nav shrinks into a floating pill on scroll; sticky sections.
- **Fresh:** time-of-day chapters; notifications as storytelling; a sign-off in the product's own voice;
  the look-back payoff (Passport) given a whole section.
- **Tired:** announcement bar + cookie card + floating nav all on screen at once; "the only app" talk.
- **SEO:** best title in the set (brand + category + promise), comparison pages.

### Opal (opal.so → opalapp.com) — numbers that move
- Cinematic 3D cave behind a two-line headline, three store badges, Apple Design Award laurel + 4.8 stars,
  "watch the launch video". Below: a live odometer pill ("700,942,1xx hours saved"), a manifesto line
  that lights up word by word as you scroll, then features, each with a ® name ("Opal Score: your day in
  one score"), gems carousel, testimonials, press, pricing.
- **Fresh:** the ticking counter; scroll-lit manifesto; "your day in one score" (RUSHES scores photos too).
- **Tired:** a "mystery discount" modal blocks the page within seconds of scrolling; ® on feature names.
- **SEO:** Smart App Banner meta (`apple-itunes-app`), Organization JSON-LD with alternate names.

### Airbuds (airbuds.fm)
- The domain now 301-redirects to the App Store page (renamed Tunesimo). No site at all. Fine for a
  known brand, useless for search and for anyone on a laptop. RUSHES should not do this.

## Style references outside the niche

- **(Not Boring) Software:** playful 3D (Spline) objects and app icons, "Let's Play" grid, skins. Proof
  that fun can be minimal if every object is the product's own. Too heavy to copy; the lesson is
  "the toy is the product".
- **Captions:** the hero is the live product (an upload box), with **style chips** under it ("Make it
  punchy", "Vox-Style", "Cozy"...). Closest to RUSHES' style pick. Background is a grainy pastel
  gradient blob: the cliché.
- **Mojo:** headline with a rotating word (posts / reels / ideas), "It's free." under each badge.
  Rotating words are fine only when the picture changes with them.
- **VSCO / Lux (Halide):** content-led. Lux is a journal of camera reviews that ranks in search and sells
  Halide on the side. Later idea for RUSHES: one page per style or per day's three.
- **Dribbble ("photo app landing page"):** a catalogue of what to avoid: phones tilted at 30 degrees in
  stacks, laptops on rocks, emoji inside headlines, glass cards, generated landscapes. One good idea
  (scattered prints with handwritten notes) and it belongs to a scrapbook brand, not RUSHES.

## What the good ones share

**Hero.** Name the ritual in 3 to 6 words (BeReal, Retro, Lapse, Partiful). Show the product's real
output at poster size, not a device render (Retro's strip, Glass's photos, 1SE's tiles, BeReal's video,
Partiful's photo with chat). One action. The long-sentence headlines (Howbout, Flighty) work only because
the subhead stays short.

**Showing the phone.** The fresh pages either drop the frame (Retro, Glass, Howbout's frameless screen)
or use a flat upright phone with a real screen (BeReal, Partiful's pinned phone) or a phone in a real
hand (Flighty). The tired ones tilt a glossy 3D phone (Daylio, Dispo, Dribbble).

**CTA.** Three patterns: (1) device-aware: QR on desktop, one pill on iPhone (Locket, Howbout,
Flighty's "Download" tab); (2) a short microcopy line under the button ("Takes 30 seconds", "It's free.");
(3) the closing CTA restates the hero. Repeating the same pill 15 times (1SE) reads as desperate.

**Section order.** Every long page that works runs the same arc (detailed below): the ritual, how a day
goes, one deep-dive per feature, the look-back payoff, friends, trust, goodbye.

**Motion.** The best pages have one or two big moments and calm everywhere else: Partiful's pinned phone
and closing spiral, Flighty's chapter tabs, Opal's scroll-lit line, Retro's card-to-strip unfold. The
rest is short fades and rises. Libraries seen: Framer (BeReal, Partiful, Flighty), Webflow (Lapse, 1SE,
Opal, Not Boring), GSAP (Opal), three.js (Flighty, VSCO), Rive (Howbout, VSCO), Spline (Not Boring),
Lottie (Mojo), Lenis smooth-scroll (Partiful). Retro and Partiful already use **native CSS scroll-driven
animations**; Locket and Opal ship `prefers-reduced-motion` rules. None of this needs a library for
RUSHES: CSS transitions on the app's curve `cubic-bezier(0.22,1,0.36,1)`, IntersectionObserver reveals,
`animation-timeline` with a static fallback, and real video.

**Tone.** The fresh ones speak like a friend in short lines (Retro, Lapse, Partiful's lowercase chat,
Flighty's "Have a nice flight!"). The tired ones speak like a brochure ("Effortlessly Organized",
"everything you need", "powerful", "stunning", "has never been easier", "the only app", "most advanced").

**Search.** Titles that rank are "Brand: what it is + promise" (Partiful, Flighty, Opal). Bare-name titles
(BeReal, Retro, "1se.co") and missing descriptions (Retro, 1SE, Dispo, Mojo) waste the page. Structured
data seen: Organization (Opal, Captions), FAQPage (Captions), WebSite (Locket). Smart App Banner on
Opal and Captions. Long-tail pages: Partiful's cities, Howbout's use cases, Flighty's comparisons,
Lux's journal.

## 8 patterns worth stealing for RUSHES

1. **The output is the hero, not a phone.** (Retro, Glass, 1SE, BeReal.) Put today's three as three tall
   app cards, styled exactly like Home (24 radius, caps label THING / PLACE / MOMENT, title, score), with
   the middle card playing an 8-second reel preview. A phone frame can come later, in the walkthrough.
2. **Say the ritual once, then bookend it.** (BeReal, Retro, Lapse.) "Three shots. Every day." with the
   orange full stop being the dot from the logo. The same line, or its answer, closes the page.
3. **The day is the page's spine.** (Flighty's chapter pill + Partiful's pinned phone.) One sticky phone
   in the middle; a pill bar of four beats under it: Shoot → Scored → Board → 9 pm reel. Scrolling or
   tapping swaps the screen (the raw screens in `docs/app-store/screenshots/screens/`). One count only:
   the pill shows where you are, nothing else does.
4. **A style toy that plays the real thing.** (Captions' style chips, Mojo's rotating word, done
   honestly.) "Your day as a [roast]": chips for the six styles swap the six preview videos in
   `mobile/assets/previews`, with their credit lines. This is the fun moment of the page.
5. **Let the clock and the pings tell the time.** (BeReal's lock-screen notification, Flighty's
   notification cards, Opal's ticking counter.) A live "Your reel in 07:09:28" counting to 9 pm local
   time, and two notification cards ("Today's three are in", "Your reel is ready"). Real numbers only:
   no invented user counts.
6. **Date stamps for "every day saved".** (1SE's FRI 1 / SAT 14 tiles and calendar with today in orange.)
   A month grid of past days on the profile beat, today's cell in orange. It's the app's own profile.
7. **Device-aware CTA with microcopy.** (Locket, Howbout, Flighty; Partiful's "Takes 30 seconds".)
   iPhone: one orange pill "Join the beta" straight to TestFlight, with "Free. Opens in Apple's TestFlight."
   under it. Desktop: a QR code to the same link plus the link. Android: "iPhone only for now." One
   constant swaps all of it to the App Store badge on launch day.
8. **A goodbye, not a fourth pitch.** (Flighty's "Have a nice flight!", Partiful's content spiral,
   Locket's giant faded slogan.) Close on one line in the app's voice (for example "See you at 9."), the
   CTA, a ring of real shots from the reel previews around it, then a footer with RUSHES as a huge
   wordmark and the dot and wink.

Also worth a line each: a short plain-words privacy block on the landing page itself (Daylio), since
this is an app about your photos; and an inline logo moment (Amo's drawn logo, Retro's card flip) that
never blocks the page.

## 8 cliches to avoid

1. **Gradient blobs and grain meshes** behind content (Captions, Howbout's gradient pill, Dispo's footer,
   half of Dribbble). The app has one orange and ink; the site has the same.
2. **Tilted glossy 3D phones and device stacks** (Daylio, Dispo, Dribbble). Flat, upright, or no frame.
3. **Emoji as icons and sparkles** (Howbout's ✨, Lapse's nav emoji, Dribbble headlines with emoji
   inside, Not Boring's smiley). DESIGN.md rule 10 already bans them in the app.
4. **Laurels, star rows, "10 Million+", press-logo walls** (1SE, Daylio, Opal, Mojo, Partiful). RUSHES
   has none yet and must not fake them. Add real ones after launch, small.
5. **Anything that covers the page:** cookie banners over the headline (BeReal on iPhone, Daylio, VSCO,
   Flighty), discount modals (Opal), offer bars (Glass), announcement bars. No tracking cookies means no
   banner. Nothing pops up, ever.
6. **Splash intros that hold content back** (Retro, Locket, Amo all make you wait 2 to 3 s). Any intro
   plays inside the hero, under ~600 ms, and is skipped under reduced motion.
7. **Brochure words and feature-card grids** ("Effortlessly Organized", "Everything you need",
   "powerful", "stunning", "the only", "most advanced", Title Case on whole sentences; 1SE, Mojo, VSCO,
   Captions, Daylio). As in the app: Title Case for titles only, sentences in sentence case, "you",
   one idea per screen.
8. **Stock or generated people and life-stage carousels** (1SE's calendar thumbnails, Mojo's collage,
   1SE's eight use cases). Only RUSHES' own screens, previews and reels.

Honourable mention: smooth-scroll hijacking (Partiful's Lenis). Scroll stays native.

## The section order the best pages share

Observed (Partiful, Flighty, 1SE, Opal, Daylio, BeReal):

1. **Hero:** the ritual in a few words + the real output + one action.
2. *(Proof strip: press or awards. Skip until real.)*
3. **How it works:** three or four steps of one day / one loop.
4. **One deep-dive per feature**, alternating or on a pinned phone.
5. **The look-back payoff** (Flighty Passport, 1SE calendar, Daylio Year in Pixels).
6. **Friends** (sharing, seeing each other).
7. **Trust:** privacy, FAQ.
8. **Closing CTA** that echoes the hero.
9. **Footer** with legal links, often a giant wordmark.

Suggested for rushes.day, one idea per screen:

1. **Hero:** "Three shots. Every day." / a thing, a place, a moment / today's three cards with the reel
   playing / Join the beta (device-aware) / live countdown to 9 pm.
2. **Your day, in four beats** (pinned phone, pill bar): shoot the three, each gets a score, vote on the
   Board, your reel lands at 9 pm.
3. **Pick a style:** six chips, six real previews, credit lines.
4. **The Board:** today's ranks (rank is a number), your row in orange.
5. **Friends' days:** the friends screen.
6. **Every day, kept:** the month grid, today in orange.
7. **Your photos, plainly:** who sees what, what the AI does with a photo, delete anytime. Three or four
   FAQ lines (also as FAQPage JSON-LD).
8. **Goodbye:** "See you at 9." + CTA ringed by shots, then the wordmark footer (privacy, terms,
   support, credits).

## Search notes for the build

- Title: brand + what it is + promise, e.g. "RUSHES: three photos a day, cut into a reel" (keep under
  60 characters). Description: one plain sentence naming the daily three, the score, the Board and the
  nightly reel, iPhone.
- Words people search for that no rival owns on the web: daily photo challenge, photo prompt of the day,
  day recap video, highlight reel of your day.
- JSON-LD: `MobileApplication` (operatingSystem iOS, applicationCategory PhotographyApplication, free
  offer), `Organization`, `FAQPage` for the privacy block. Real 1200x630 share image from the app's own
  screens.
- Smart App Banner (`<meta name="apple-itunes-app" content="app-id=6842667731">`) only after the App
  Store release, flipped by the same constant as the CTA.
- Later, if search matters: one page per style ("your day as a nature documentary") with its preview,
  in the spirit of Howbout's use cases and Lux's journal. Not for launch.
