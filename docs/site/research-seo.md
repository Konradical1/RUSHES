# rushes.day: SEO and technical plan

Written 2026-12-10 for the landing site in `site/` (static HTML/CSS/vanilla JS, no build step, Vercel, `cleanUrls`).
Everything below has exact tags and values to paste. Numbers marked *measured* were run on this Mac against the real
assets; contrast ratios were computed with the WCAG 2.x formula. Sources are at the end.

---

## 0. The decisions, in one table

| Topic | Decision |
|---|---|
| Canonical host | `https://rushes.day` (apex). `www.rushes.day` 308-redirects to it (set in Vercel Domains). No trailing slash, no `.html`. |
| Primary keyword | **daily photo challenge** (app) + **your day as a reel** |
| Title (home) | `RUSHES: Daily photo challenge. Your day, cut into a reel.` (57 chars) |
| H1 | `Three shots. Every day.` (the store name), with the keyword sentence right under it |
| Structured data | One `@graph`: `WebSite` + `Organization` + `MobileApplication` + `FAQPage`. No ratings until real ones are on the page. |
| Rich results | None expected: Google's app rich result needs `aggregateRating`/`review`; FAQ rich results ended 7 May 2026. Markup still helps Google understand the page. |
| Call to action | Every button links to **`/get`**, a Vercel redirect. Today it points to TestFlight; at launch, change that one line to the App Store. |
| Smart App Banner | **Not before launch.** Add `<meta name="apple-itunes-app" content="app-id=6842667731">` the day the app is live. |
| Images | AVIF with WebP fallback, 400w and 800w only. Measured: a 1170×2532 screen goes from 1.2 MB PNG to 58 KB AVIF at 780w. |
| Video | The six previews as they are (already faststart H.264, re-encoding saves only ~16%). `preload="none"`, WebP poster, play only when on screen. |
| Fonts | Self-hosted woff2, Latin subset: Nunito Black 13.8 KB, Plus Jakarta Sans 10 KB per weight (*measured*). Preload two. Body text uses the system font, as in the app. |
| Orange text on cream | **Fails** (2.71:1). Orange words on light use `#B8430A` (5.15:1), the app's own `accentText`. Orange on ink is fine (6.56:1). |
| Hosting | Vercel. `.day` is HSTS-preloaded for the whole TLD, so HTTPS is required anyway; Vercel handles it. |

**Deadline that matters:** App Store Connect needs a live Privacy Policy URL and Support URL before the submission
planned for ~2026-12-15 (`docs/app-store/listing.md`). `/privacy` and `/support` should be live by then, even if the
landing page is still being polished.

---

## 1. Domain, URLs, canonical

- Pages: `/`, `/privacy`, `/terms`, `/support`, `/credits`, plus `404.html` (Vercel serves it for any missing path).
- Files are `site/index.html`, `site/privacy.html`, ... With `cleanUrls: true`, `/privacy.html` 308-redirects to `/privacy`.
  With `trailingSlash: false`, `/privacy/` 308-redirects to `/privacy`. So every page has exactly one URL.
- Every page carries its own absolute canonical, matching that one URL:
  ```html
  <link rel="canonical" href="https://rushes.day/">          <!-- home: the slash is the root -->
  <link rel="canonical" href="https://rushes.day/privacy">   <!-- others: no slash, no .html -->
  ```
- In Vercel → Project → Domains: add `rushes.day` and `www.rushes.day`, set `www` to **redirect to `rushes.day`**.
  Use the DNS records Vercel's Domains page shows.
- Preview deployments (`*.vercel.app`) get `X-Robots-Tag: noindex` from Vercel automatically, so they never compete
  with the real domain. Nothing to do.
- A new gTLD like `.day` ranks the same as `.com`. Google has said so for years.
- `<html lang="en">` on every page. English only, so no hreflang.

---

## 2. Keywords

### 2.1 What people actually type

No paid keyword tool was used. The evidence is Google's own autocomplete (US, English, queried 2026-12-10), which only
suggests phrases with real search volume. Phrases that matter for RUSHES:

| Seed | What Google suggests (real queries) |
|---|---|
| photo a day app | photo a day app free iphone, **photo a day app with friends**, one photo a day app, best photo a day app, photo a day app reddit |
| daily photo challenge app | daily photo challenge app, daily photo ideas |
| daily photo prompt | **daily photo prompt app**, daily photography prompts |
| photo challenge with friends | photo challenge with friends, picture challenge with friends, **photo a day app with friends**, funny photo challenges with friends |
| daily vlog app | **daily vlog app for friends**, daily video app, day vlog app |
| daily video diary app | daily video diary app, daily video journal app |
| video recap of my day | **recap of my day**, video of my day |
| ai reel maker | ai reel maker app, **ai reel maker from photos and videos**, ai reel maker with photos |
| ai recap video | ai recap video maker, ai highlights video maker |
| highlight reel app | highlight reel app, best highlight reel app, make highlight reel app |
| photo dump video | photo dump video app, photo dump video with music |
| photo contest app | photo contest app, photo competition app, picture contest app |
| rate my photo ai | rate my photo ai, ai rate your photo, rate my photo out of 10 ai |
| bereal alternative | bereal alternative, **apps like bereal**, apps like bereal and locket, new app like bereal |
| 1 second everyday alternative | 1 second everyday alternative, 1 second everyday alternative reddit |
| rushes app | autocomplete already has it, but the rest is "Rush" appliances and loans: the brand needs the word "app" or the domain to be found |

No suggestions at all for "daily highlight reel", "app that makes a video of your day", "make a reel from my camera roll"
or "nature documentary voice app": people don't search those words. Don't build headings around them.

### 2.2 Who ranks today, and what a new domain can win

- **Head terms are out of reach** for a new domain: "ai reel maker", "highlight reel app", "photo contest app" belong
  to CapCut, Canva, InVideo and the app stores. Mention them in body text, don't target them.
- **Winnable long-tail**, where the results are small apps, listicles and Reddit: *daily photo challenge app*,
  *photo a day app with friends*, *daily photo prompt app*, *photo challenge with friends*, *daily vlog app for friends*,
  *recap of my day*, *apps like bereal* (in an FAQ answer).
- Direct competitors seen in the results: pov, dibil, Dare, Picaday, Daily Photo Mission, 365 Lens (same-prompt photo
  apps); 1 Second Everyday, Seconds, Leap Second (daily video); BeReal, Locket, Lapse, Retro (friends' photo apps).
  None of them cuts your day into a voiced reel, and none of them puts the photos on a board with an AI judge.
  That pairing is the page's whole pitch and its keyword set.
- **The App Store is where installs come from.** The site's SEO job is: own the brand query ("rushes app",
  "rushes.day"), pick up the long-tail above, give the App Store listing its Privacy/Support/Marketing URLs (its first
  backlinks), and give AI answer engines a clear plain-text description to quote.

### 2.3 The keyword set

**Primary:** `daily photo challenge app` + `your day as a reel` (the two halves of the app).

**Secondary:**
1. `photo a day app with friends` / `photo challenge with friends`
2. `daily photo prompt` (the same three shots)
3. `recap of my day` / `video of my day` / `daily vlog app for friends`
4. `AI reel maker from photos and videos` (camera roll)
5. `photo contest with friends` / `AI photo score` (`rate my photo ai`)
6. `apps like BeReal` / `BeReal alternative` (FAQ only)
7. `1 Second Everyday alternative` / `daily video diary` (FAQ only)
8. Brand: `RUSHES app`, `rushes.day`

### 2.4 Where each one goes

| Place | Words (draft, the copy pass may reword) | Carries |
|---|---|---|
| `<title>` | `RUSHES: Daily photo challenge. Your day, cut into a reel.` | brand, primary |
| meta description | see section 3 | primary, contest, AI judge, iPhone |
| H1 (one per page) | `Three shots. Every day.` | brand line |
| Lede, first 30 words, visible text | `A daily photo challenge for you and your friends. Tonight, RUSHES cuts your day into a 20-second reel.` | primary, #1 |
| H2: the three | `The same three shots for everyone` (a thing, a place, a moment; new at midnight) | #1, #2 |
| H2: the reel | `Your day, cut into a reel` | primary, #3, #4 |
| H2: styles | `Pick how it sounds` (roast, nature documentary, recap, story, one line...) | #4 |
| H2: the Board | `Vote on today's photos` (AI judge scores it, everyone votes, final at 9 pm) | #5 |
| H2: friends | `See your friends' days` | #1, #3 |
| H2: profile | `Every day, saved` | #7 |
| H2: privacy | `You choose where your reel is made` (our server / words only / your phone) | trust |
| FAQ (section 14) | full questions as `<summary>` text | #6, #7, brand, "free", "iPhone" |
| Image `alt` | describes the screen in plain words (section 11.4) | #1, #3, #5 naturally |
| Image file names | `rushes-board-photo-contest-800.avif`, `rushes-reel-of-your-day-800.avif` | light signal |
| JSON-LD `description` | same as meta description | all |

Rules: each phrase appears once or twice in visible text, in a sentence a person would say. No "best", no keyword lists,
no hidden text. Don't use `<meta name="keywords">` (Google ignores it; Bing reads it as a spam hint). Competitor names
appear only inside a factual FAQ answer, never in the title, headings or alt text.

**Licensing flag:** `docs/licensing/assets.md` says of the `tiktokvoice` style: "never say 'TikTok' in what users see".
The site must not print "TikTok" anywhere (copy, alt text, file names, JSON-LD). Call that style by a generic name
("robot voice") or leave it out. (The app's genres table still shows "TikTok voice"; that is the app's problem, flagged
for Konrad, not the site's.)

---

## 3. Titles and descriptions per page

| Page | `<title>` | `<meta name="description">` |
|---|---|---|
| `/` | `RUSHES: Daily photo challenge. Your day, cut into a reel.` | `The same three shots for everyone, every day. Friends vote, an AI judge scores, and at night RUSHES cuts your day into a 20-second reel. For iPhone.` (148) |
| `/privacy` | `Privacy Policy · RUSHES` | `What RUSHES collects, where it goes and how to delete it. No ads, no tracking.` |
| `/terms` | `Terms of Use · RUSHES` | `The rules for using RUSHES: who can use it, what you can post, the daily three and the Board.` |
| `/support` | `Support · RUSHES` | `Get help with RUSHES: signing in, the daily three, your reel, the Board, deleting your account.` |
| `/credits` | `Credits · RUSHES` | `The music, voices and fonts in RUSHES, with the credit lines their licences ask for.` |
| `404` | `Not found · RUSHES` | none; add `<meta name="robots" content="noindex">` |

Patterns seen on apps in this space: BeReal and Retro use the bare brand ("BeReal", "Retro"), which only works once
people already search the name. Apps that still need to be found put the category in the title: "Opal: Screen Time App
and App Blocker", "Partiful - Free Online Invitations with RSVP Tracking". RUSHES is new and its name collides with
"rush", so it takes the second pattern.

---

## 4. The `<head>` (home page; other pages change title, description, canonical, og:url)

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>RUSHES: Daily photo challenge. Your day, cut into a reel.</title>
  <meta name="description" content="The same three shots for everyone, every day. Friends vote, an AI judge scores, and at night RUSHES cuts your day into a 20-second reel. For iPhone.">
  <link rel="canonical" href="https://rushes.day/">

  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#FAF8F5" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#14110F" media="(prefers-color-scheme: dark)">

  <link rel="preload" href="/fonts/nunito-black.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/jakarta-800.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/style.css">
  <script src="/site.js" defer></script>

  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.webmanifest">

  <meta property="og:type" content="website">
  <meta property="og:site_name" content="RUSHES">
  <meta property="og:url" content="https://rushes.day/">
  <meta property="og:title" content="RUSHES: Three shots. Every day.">
  <meta property="og:description" content="Shoot the same three things as everyone today. Tonight you get your day back as a 20-second reel.">
  <meta property="og:image" content="https://rushes.day/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="RUSHES. Three shots. Every day. An iPhone showing today's three shots.">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">

  <!-- Launch day only (section 7): <meta name="apple-itunes-app" content="app-id=6842667731"> -->

  <script type="application/ld+json">/* section 5 */</script>
</head>
```

Notes:
- X (Twitter) falls back to `og:title`, `og:description` and `og:image`, so `twitter:card` is the only `twitter:` tag
  needed. Add `twitter:site` only if RUSHES gets an X account.
- One CSS file, one deferred JS file, no inline `<style>` or `style=""` attributes (keeps the CSP in section 12 strict).
  JS may set `el.style.transform = ...`; it must not use `setAttribute('style', ...)`.
- `og:image` must be an absolute `https://` URL. Relative URLs break previews in iMessage, WhatsApp and Slack.

---

## 5. JSON-LD (home page only; legal pages need none)

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://rushes.day/#website",
      "url": "https://rushes.day/",
      "name": "RUSHES",
      "alternateName": ["RUSHES app", "rushes.day"],
      "inLanguage": "en",
      "publisher": { "@id": "https://rushes.day/#org" }
    },
    {
      "@type": "Organization",
      "@id": "https://rushes.day/#org",
      "name": "RUSHES",
      "url": "https://rushes.day/",
      "logo": {
        "@type": "ImageObject",
        "url": "https://rushes.day/icon-512.png",
        "width": 512,
        "height": 512
      },
      "email": "konrad@konradfischer.com"
    },
    {
      "@type": "MobileApplication",
      "@id": "https://rushes.day/#app",
      "name": "RUSHES",
      "alternateName": "RUSHES: Three shots. Every day",
      "url": "https://rushes.day/",
      "description": "The same three shots for everyone, every day. Friends vote, an AI judge scores, and at night RUSHES cuts your day into a 20-second reel. For iPhone.",
      "image": "https://rushes.day/og.png",
      "screenshot": [
        "https://rushes.day/img/rushes-home-daily-three-800.png",
        "https://rushes.day/img/rushes-reel-of-your-day-800.png",
        "https://rushes.day/img/rushes-board-photo-contest-800.png"
      ],
      "operatingSystem": "iOS 16.4 or later",
      "applicationCategory": "MultimediaApplication",
      "applicationSubCategory": "Photo & Video",
      "inLanguage": "en",
      "isAccessibleForFree": true,
      "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
      "featureList": [
        "The same three photo prompts for everyone, every day",
        "An AI judge scores every photo you enter",
        "A daily board where everyone votes",
        "A 20-second reel of your day, every night",
        "Reel styles: roast, nature documentary, recap, story, one line",
        "See your friends' days",
        "Every day saved on your profile"
      ],
      "publisher": { "@id": "https://rushes.day/#org" }
    },
    {
      "@type": "FAQPage",
      "@id": "https://rushes.day/#faq",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "What is RUSHES?",
          "acceptedAnswer": { "@type": "Answer", "text": "An iPhone app. Every day everyone gets the same three shots to take: a thing, a place, a moment. An AI judge scores each photo and everyone votes on the Board. At night RUSHES cuts your day's photos and clips into a 20-second reel, in a style you pick." }
        },
        {
          "@type": "Question",
          "name": "Is RUSHES free?",
          "acceptedAnswer": { "@type": "Answer", "text": "Yes. No ads and no tracking." }
        }
      ]
    }
  ]
}
</script>
```

- **`FAQPage`:** one `Question` per visible FAQ item, the same words as the page (section 14). If the FAQ on the page
  changes, this changes. Google stopped showing FAQ rich results on 7 May 2026, but the type is still valid schema and
  Bing and AI answer engines read it. It costs a few hundred bytes. Keep it.
- **`MobileApplication`:** `applicationCategory` must come from Google's list; `MultimediaApplication` is the one for
  photo and video (there is no "PhotographyApplication"). Google's app rich result requires `aggregateRating` or
  `review`. **Do not add either** until real App Store ratings exist *and* are shown on the page. Made-up or
  off-page ratings break Google's review-snippet rules.
- `screenshot` and `image` use PNG/JPEG copies, not AVIF, so every parser can read them. 800w PNGs are fine;
  they are only fetched by crawlers.
- `email`: the address the privacy policy already publishes. If Konrad sets up `hello@rushes.day` (email forwarding
  at the registrar or Cloudflare Email Routing; Vercel does not do mail), swap it in both places.
- No `sameAs` yet: it lists other profiles of the same thing (App Store page, Instagram, X). Add the App Store URL at
  launch and any social accounts when they exist.
- No `author` person. The App Store shows the developer account's seller name; naming a person here that differs from it
  confuses the entity. The brand alone is enough.
- No `VideoObject` for the six previews: video rich results need a page whose main content is the video. Skip.
- Check with https://validator.schema.org (Google's Rich Results Test won't show anything for these types now).

**At launch, add to `MobileApplication`:**
```json
"downloadUrl": "https://apps.apple.com/app/id6842667731",
"installUrl": "https://apps.apple.com/app/id6842667731",
"sameAs": ["https://apps.apple.com/app/id6842667731"]
```

---

## 6. Open Graph image

- **One file, `site/og.png`, 1200×630**, under 300 KB (WhatsApp and some chat apps drop larger preview images;
  every major platform takes 1200×630: Facebook, LinkedIn, iMessage, Slack, Discord; X shows it at 2:1 with a slight crop).
- PNG or JPEG only. No AVIF/WebP for `og:image`: several crawlers still can't read them.
- Design: ink `#14110F` background, "Three shots. Every day." in Nunito Black, cream, with the orange dot; one raw
  screen (`home.png`) in a phone frame on the right. Keep the words and the dot inside the centre 630×630, because
  some apps crop previews to a square. No baked-in URL (the app shows the domain itself).
- Build it as a tiny HTML page at 1200×630 and screenshot it, like `docs/app-store/screenshots/render.sh` does for the
  store screenshots.
- The same image for every page. Per-page images are not worth it for five pages.
- After it's live, check: paste the URL into an iMessage to yourself, LinkedIn Post Inspector, and
  https://www.opengraph.xyz. LinkedIn and Facebook cache the first fetch; their inspectors refresh it.

---

## 7. Smart App Banner and the pre-launch call to action

**The banner.** `<meta name="apple-itunes-app" content="app-id=6842667731">` makes Safari on iPhone show Apple's own
"Open / View" banner. Apple's docs: the banner doesn't appear if the app is unavailable in the visitor's region, inside a
frame, or in the iOS Simulator. Before release the app is unavailable everywhere, so the tag does nothing at best;
developer forums report empty or broken banners. **Leave it out until the app is live**, then add it to every page.
Optional at that point: `app-argument=https://rushes.day/` (the app receives that URL when opened from the banner; only
useful once the app handles rushes.day links).

**The call to action today: `/get`.** Every "Join the beta" button and any QR code links to `https://rushes.day/get`,
and `vercel.json` redirects it:

```json
{ "source": "/get", "destination": "https://testflight.apple.com/join/jk2trFs6", "permanent": false }
```

- That line is the one constant. On launch day change `destination` to the App Store link. `permanent: false` (307)
  so no browser caches the old target.
- It works without JavaScript, crawlers see a normal link, and `rushes.day/get` is a short link for posters,
  bios and QR codes that never has to be reprinted.
- At launch, use an App Store campaign link so installs from the site show up in App Store Connect → App Analytics →
  Sources, with no analytics on the site: App Store Connect → Apps → RUSHES → App Analytics → **Campaign Link
  Generator**, campaign `rushes.day`, which gives `https://apps.apple.com/app/apple-store/id6842667731?pt=XXXXXX&ct=rushes.day&mt=8`.
- Button copy today: **"Join the beta on TestFlight"** with a small line under it: "Free. iPhone only. Opens Apple's
  TestFlight app first." (On iPhone, the TestFlight link asks to install TestFlight, then RUSHES. On a computer it shows
  Apple's instructions page.)
- On desktop, show a QR code for `https://rushes.day/get` next to the button (a static SVG made once, e.g.
  `qrencode -t SVG -o site/img/get-qr.svg https://rushes.day/get`; no QR library on the page).
- **Badge at launch:** use Apple's official "Download on the App Store" badge artwork, unaltered, English, from
  Apple's Marketing Resources (https://developer.apple.com/app-store/marketing/guidelines/). At least 40 px tall on
  screen, with clear space around it. Don't recolour it orange; don't use the App Store badge for TestFlight.
  The badge is Apple's asset: log it as a row in `docs/licensing/assets.md` when it's added.
- TestFlight limits to know: a public link holds up to 10,000 testers, and each beta build expires 90 days after upload.

**Launch-day flip (whole list):**
1. `vercel.json`: `/get` destination → App Store campaign link.
2. Button: "Join the beta on TestFlight" → Apple's badge; remove the TestFlight line.
3. Add `<meta name="apple-itunes-app" content="app-id=6842667731">` to every page.
4. JSON-LD: add `downloadUrl`, `installUrl`, `sameAs` (section 5).
5. Meta description and FAQ: "beta" wording → "Free on the App Store".
6. App Store Connect: Marketing URL `https://rushes.day` (section 13).

---

## 8. Favicons and manifest (five files)

| File | Size | From | Command (run from repo root) |
|---|---|---|---|
| `site/favicon.ico` | 32×32 | `mobile/assets/images/icon.png` | `sips -Z 32 mobile/assets/images/icon.png --out /tmp/i32.png && ffmpeg -i /tmp/i32.png site/favicon.ico` (*measured*: 3.3 KB) |
| `site/icon.svg` | vector | `mobile/assets/brand/logo.svg` | hand-written below |
| `site/apple-touch-icon.png` | 180×180 | `icon.png` | `sips -Z 180 mobile/assets/images/icon.png --out site/apple-touch-icon.png` (*measured*: 4.3 KB) |
| `site/icon-192.png` | 192×192 | `icon.png` | `sips -Z 192 mobile/assets/images/icon.png --out site/icon-192.png` |
| `site/icon-512.png` | 512×512 | `icon.png` | `sips -Z 512 mobile/assets/images/icon.png --out site/icon-512.png` |

`icon.png` is the real app icon (cream square, orange dot, ink wink), opaque, so iOS won't fill it with black. The logo
sits inside the centre 80% circle (its farthest point is 318 px from the centre of 1024), so `icon-512.png` is safe
as a maskable icon too.

`site/icon.svg`: the logo, square, with the wink turning cream in dark browser tabs (otherwise it vanishes on a dark tab bar):

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -75 250 250">
  <style>path{stroke:#14110F}@media (prefers-color-scheme:dark){path{stroke:#F6EFE4}}</style>
  <circle cx="50" cy="50" r="50" fill="#FF6A13"/>
  <path d="M133.3 55.9A54.2 54.2 0 0 1 218.4 53.7" fill="none" stroke-width="23" stroke-linecap="round"/>
</svg>
```

`site/manifest.webmanifest`:

```json
{
  "name": "RUSHES",
  "short_name": "RUSHES",
  "start_url": "/",
  "display": "browser",
  "background_color": "#FAF8F5",
  "theme_color": "#FAF8F5",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
  ]
}
```

`display: "browser"` on purpose: this is a website for an app, not a web app. The manifest exists only so Android Chrome
gets proper icons. Safari reads `apple-touch-icon` and ignores the rest.

---

## 9. robots.txt, sitemap.xml, 404

`site/robots.txt`:
```
User-agent: *
Allow: /

Sitemap: https://rushes.day/sitemap.xml
```
Nothing to hide, and AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) are allowed on purpose: being
quoted when someone asks a chatbot "apps like BeReal" is free reach. If Konrad wants to keep the copy out of AI
*training* but stay in AI *search*, add `User-agent: GPTBot` / `Disallow: /` and `User-agent: Google-Extended` /
`Disallow: /`; leave `OAI-SearchBot` and `PerplexityBot` allowed.

`site/sitemap.xml` (update `lastmod` when a page's text changes; `priority` and `changefreq` are ignored by Google, so leave them out):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://rushes.day/</loc><lastmod>2026-12-10</lastmod></url>
  <url><loc>https://rushes.day/support</loc><lastmod>2026-12-10</lastmod></url>
  <url><loc>https://rushes.day/privacy</loc><lastmod>2026-12-10</lastmod></url>
  <url><loc>https://rushes.day/terms</loc><lastmod>2026-12-09</lastmod></url>
  <url><loc>https://rushes.day/credits</loc><lastmod>2026-12-10</lastmod></url>
</urlset>
```

`site/404.html`: the header, one line ("Nothing here."), a link home, `noindex`. Vercel serves it with status 404.

Not needed: `llms.txt` (no major engine reads it), `humans.txt`, `security.txt`, `apple-app-site-association`
(add the last one only when the app opens rushes.day links, e.g. shared reels).

---

## 10. Core Web Vitals

Targets (unchanged since INP replaced FID in March 2024; claims of a 2026 tightening could not be confirmed from Google):
**LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1**, on a mid-range phone over 4G. For a static page this size, aim for
Lighthouse mobile Performance ≥ 95.

### 10.1 Weight budget

| What | Budget |
|---|---|
| HTML (compressed) | ≤ 25 KB |
| `style.css` | ≤ 20 KB compressed |
| `site.js` | ≤ 10 KB compressed. FAQ uses `<details>`/`<summary>` (no JS). No libraries. |
| Fonts | 2 preloaded (~24 KB), all 4 ~43 KB |
| Hero picture | ≤ 60 KB |
| **First screen total** | **≤ 150 KB** |
| Whole page before any video plays | ≤ 700 KB |
| Each style preview | ~550–680 KB, only fetched when it scrolls into view |

### 10.2 Images (the six raw screens, 1170×2532)

*Measured* on `screens/home.png`:

| Width | PNG | WebP q78 | AVIF q60 |
|---|---|---|---|
| 390w | 348 KB | 31 KB | 24 KB |
| 780w | 1,236 KB | 75 KB | 58 KB |

- Make **400w and 800w** of each, AVIF and WebP. 800w covers a 3× phone showing the screen at ~270 CSS px and a 2× laptop
  at ~340 CSS px; a 1170w copy would add bytes nobody sees.
  ```sh
  for s in home reel style board friends profile; do for w in 400 800; do
    sips --resampleWidth $w docs/app-store/screenshots/screens/$s.png --out /tmp/$s-$w.png
    avifenc -q 60 -s 6 /tmp/$s-$w.png site/img/rushes-$s-$w.avif
    cwebp -q 78 /tmp/$s-$w.png -o site/img/rushes-$s-$w.webp
  done; done
  ```
  (Rename the outputs to the descriptive names in section 2.4.)
- Markup, always with `width`/`height` so the box is reserved before the file arrives (no CLS):
  ```html
  <picture>
    <source type="image/avif" srcset="/img/rushes-board-photo-contest-400.avif 400w, /img/rushes-board-photo-contest-800.avif 800w" sizes="(max-width: 640px) 70vw, 340px">
    <img src="/img/rushes-board-photo-contest-800.webp" srcset="/img/rushes-board-photo-contest-400.webp 400w, /img/rushes-board-photo-contest-800.webp 800w" sizes="(max-width: 640px) 70vw, 340px"
         width="1170" height="2532" loading="lazy" decoding="async"
         alt="The Board: today's photos ranked by the AI judge's score and everyone's votes.">
  </picture>
  ```
  CSS: `img { height: auto; max-width: 100%; }`.
- Why the WebP fallback, when the app itself needs iOS 16.4 (exactly the Safari version that added AVIF): desktop
  visitors on older browsers. It's one extra `<source>` line.
- **Hero image** (the first screen): `loading="eager" fetchpriority="high"` instead of `loading="lazy"`. No preload
  `<link>` needed: the browser finds an `<img>` in the HTML at once. Everything below the first screen: `loading="lazy"`.
- Don't use the composed App Store screenshots (`docs/app-store/screenshots/*.png`) as page images: their headlines are
  baked into pixels, which search engines and screen readers can't read. Use the raw screens in a CSS phone frame and
  write the headline as HTML.
- Phone frame: CSS (`border-radius`, a thin `--line` border, the one shadow in light mode). No device mockup PNGs.

### 10.3 Video (the six 8-second style previews)

*Measured:* 540×960, H.264 + AAC, ~670 kbps, 8 s, 550–680 KB each, `moov` atom already at the front (faststart).
Re-encoding at CRF 26 gave 561 KB vs 668 KB (−16%); with no audio 457 KB. Not worth a second copy. **Use the files
as they are** (copy into `site/video/`). The audio is the point of these previews (the voices), so keep it.

```html
<figure class="style">
  <video src="/video/roast.mp4" poster="/video/roast.webp" width="540" height="960"
         muted playsinline loop preload="none" aria-label="Roast style, 8-second preview"></video>
  <figcaption>Roast</figcaption>
  <button class="sound" aria-pressed="false">Sound</button>
</figure>
```

- `preload="none"`: nothing downloads until it plays. Six videos at `preload="auto"` would be ~3.9 MB on load.
- Posters as WebP (*measured*: 38 KB vs the 66 KB JPEG): `cwebp -q 75 mobile/assets/previews/roast.jpg -o site/video/roast.webp`.
  `poster` takes one URL, so no AVIF/WebP pair here; WebP works in every browser that matters.
- Play when at least half on screen, pause when off (IntersectionObserver, threshold 0.5). At most one playing at a time.
- No autoplay when `matchMedia('(prefers-reduced-motion: reduce)').matches` or `navigator.connection?.saveData`:
  show the poster and a play button.
- iOS Low Power Mode blocks autoplay even when muted: `video.play()` returns a rejected promise. Catch it and show the
  play button, otherwise the user sees a frozen poster.
- Sound: off until the visitor taps the sound button (browsers block unmuted autoplay anyway). Tapping it unmutes
  that one video only.
- If a video poster is the hero (the largest thing on the first screen), it becomes the LCP element. Then, and only then,
  preload it: `<link rel="preload" as="image" href="/video/recap.webp" fetchpriority="high">`.
- The captions in the previews are burned in, which covers the spoken words for deaf visitors. Two previews are music
  only; the `figcaption` names the style.
- CC BY 4.0 music: `/credits` must carry the four Kevin MacLeod credit lines from `mobile/assets/previews/CREDITS.md`,
  word for word, and the footer of the home page links to `/credits` (the licence wants credit "wherever these files are
  shown"; a linked credits page on the same site is the usual reasonable manner).

### 10.4 Fonts

- Convert and subset to Latin (*measured* sizes):
  ```sh
  python3 -m venv /tmp/ft && /tmp/ft/bin/pip install fonttools brotli
  U='U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
  F=mobile/assets/fonts
  /tmp/ft/bin/pyftsubset $F/Nunito-Black.ttf                  --flavor=woff2 --unicodes="$U" --layout-features='kern,liga,calt' --output-file=site/fonts/nunito-black.woff2  # 13.8 KB
  /tmp/ft/bin/pyftsubset $F/PlusJakartaSans_800ExtraBold.ttf  --flavor=woff2 --unicodes="$U" --layout-features='kern,liga,calt' --output-file=site/fonts/jakarta-800.woff2   #  9.8 KB
  /tmp/ft/bin/pyftsubset $F/PlusJakartaSans_700Bold.ttf       --flavor=woff2 --unicodes="$U" --layout-features='kern,liga,calt' --output-file=site/fonts/jakarta-700.woff2   # 10.0 KB
  /tmp/ft/bin/pyftsubset $F/PlusJakartaSans_600SemiBold.ttf   --flavor=woff2 --unicodes="$U" --layout-features='kern,liga,calt' --output-file=site/fonts/jakarta-600.woff2   # 10.0 KB
  ```
  Copy the two OFL licence files next to them (`site/fonts/Nunito-OFL.txt`, `site/fonts/PlusJakartaSans-OFL.txt`).
  League Gothic is for poster billing in the app; leave it off the site unless a design needs it.
- Body text is the system font, as in the app (SF Pro on Apple devices): zero bytes.
  `font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;`
- Preload only what the first screen uses: Nunito Black (the H1) and Plus Jakarta Sans 800 (the button/titles).
- `font-display: swap` everywhere, plus a size-matched fallback so the swap doesn't rewrap lines (the main CLS risk).
  The `size-adjust` values below were *measured*: the width of a sample of the site's words in each font vs Arial Bold.
  ```css
  @font-face { font-family: "Nunito"; font-weight: 900; font-display: swap; src: url(/fonts/nunito-black.woff2) format("woff2"); }
  @font-face { font-family: "Plus Jakarta Sans"; font-weight: 800; font-display: swap; src: url(/fonts/jakarta-800.woff2) format("woff2"); }
  @font-face { font-family: "Plus Jakarta Sans"; font-weight: 700; font-display: swap; src: url(/fonts/jakarta-700.woff2) format("woff2"); }
  @font-face { font-family: "Plus Jakarta Sans"; font-weight: 600; font-display: swap; src: url(/fonts/jakarta-600.woff2) format("woff2"); }

  @font-face { font-family: "Nunito Fallback";  src: local("Arial Bold"), local("Arial-BoldMT"); size-adjust: 102.4%; ascent-override: 101.1%; descent-override: 35.3%; line-gap-override: 0%; }
  @font-face { font-family: "Jakarta Fallback"; src: local("Arial Bold"), local("Arial-BoldMT"); size-adjust: 102.7%; ascent-override: 103.8%; descent-override: 22.2%; line-gap-override: 0%; }

  .display { font-family: "Nunito", "Nunito Fallback", sans-serif; font-weight: 900; }
  .title   { font-family: "Plus Jakarta Sans", "Jakarta Fallback", sans-serif; }
  ```
  (ascent/descent are the fonts' own hhea values: Nunito Black 1011/353, Plus Jakarta Sans 1038/222 per 1000.)
  Give display and title text an explicit `line-height` (the theme's numbers), so line boxes don't depend on which font
  is showing.

### 10.5 LCP, CLS, INP specifics

- **LCP.** The first screen's largest thing is either the H1 (text: font preload is what matters) or the hero phone
  (image: `fetchpriority="high"`). Both are covered above. Don't fade the hero in from `opacity: 0`: Chrome doesn't
  count an element for LCP until it is painted visibly, so a slow fade-in adds its length to LCP. Hero entrance:
  transform only (rise 12–16 px, scale from 0.98) with the app's curve. If it must fade, keep the fade under 240 ms.
- **Content must be visible without JS.** Scroll reveals hide content only after JS has run:
  `html.js .reveal { opacity: 0; transform: translateY(16px); }`, with `site.js` adding `class="js"` to `<html>` as its
  first line, and an IntersectionObserver adding `.in`. Crawlers and no-JS visitors see everything.
- **CLS.** `width`/`height` on every `<img>` and `<video>`; size-matched fallback fonts; the CTA is in the HTML (not
  inserted by JS); no cookie banner (the site sets no cookies, so none is needed); no late-loading embeds.
- **INP.** Tiny handlers; animate only `transform` and `opacity`; no scroll listeners (IntersectionObserver only);
  native `<details>` for the FAQ.
- **Motion values from the app:** `transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1)` for screen-level moves,
  140 ms for small swaps, press scale 0.96 in 80 ms (`:active`). Nothing a click starts runs longer than 300 ms (DESIGN.md
  rule 11). Springs can be approximated in CSS with `linear()` easing (Safari 17.2+, Chrome 113+, Firefox 112+) with the
  cubic-bezier as fallback.

### 10.6 How to check

- `npx lighthouse https://<preview>.vercel.app --preset=perf --form-factor=mobile` or PageSpeed Insights (lab data).
  Real-user CWV in Search Console needs traffic; a new site will show "not enough data" for weeks.
- Chrome DevTools → Performance → "Slow 4G" + 4× CPU, look at which element is LCP and its time.

---

## 11. Accessibility

### 11.1 Contrast (computed, WCAG 2.x)

| Foreground on background | Ratio | Body text (4.5) | Large text (3) | Use |
|---|---|---|---|---|
| `#FF6A13` orange on `#FAF8F5` cream page | **2.71** | fail | **fail** | dot, fills, decoration only |
| `#FF6A13` on `#F6EFE4` warm cream | **2.51** | fail | fail | same |
| `#FF6A13` on `#FFFFFF` | 2.87 | fail | fail | same |
| `#FF6A13` on `#14110F` ink | **6.56** | pass | pass | orange words in dark mode |
| `#FF6A13` on `#211C19` dark surface | 5.88 | pass | pass | |
| `#14110F` ink on `#FF6A13` (the main button) | **6.56** | pass | pass | button label |
| `#FFFFFF` on `#FF6A13` | 2.87 | fail | fail | **never white on orange** |
| `#B8430A` deep orange on `#FAF8F5` | **5.15** | pass | pass | orange words in light mode |
| `#B8430A` on `#F6EFE4` | 4.78 | pass | pass | |
| `#B8430A` on `#FFFFFF` | 5.46 | pass | pass | |
| `#B8430A` on `#EFECE7` fill | 4.63 | pass | pass | |
| `#14110F` on `#FAF8F5` | 17.74 | pass | pass | body |
| `#F6EFE4` on `#14110F` | 16.46 | pass | pass | dark body |
| `#6B635A` muted on `#FAF8F5` | 5.57 | pass | pass | captions |
| `#6B635A` on `#F6EFE4` | 5.17 | pass | pass | |
| `#A69E94` muted on `#14110F` | 7.11 | pass | pass | dark captions |
| `#A69E94` on `#211C19` | 6.38 | pass | pass | |

So in CSS: `--accent: #FF6A13` for fills (buttons, the dot, selected chips) in both modes; `--accent-text: #B8430A`
in light and `#FF6A13` in dark for any orange *words*. That's exactly the app's `accent` / `accentText` split
in `mobile/src/theme.ts`. The orange "RUSHES" wordmark is a logo, which WCAG exempts, so it can stay `#FF6A13`.

### 11.2 Reduced motion

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important; animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important; scroll-behavior: auto !important;
  }
  html.js .reveal { opacity: 1; transform: none; }
}
```
and in JS: no video autoplay, no parallax, reveals off when `matchMedia('(prefers-reduced-motion: reduce)').matches`.

### 11.3 Focus, keyboard, structure

- Focus ring that passes 3:1 against both the page and the button, in both modes:
  ```css
  :root { --focus: #B8430A; }
  @media (prefers-color-scheme: dark) { :root { --focus: #FF6A13; } }
  :focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; }
  ```
  (Plain `#FF6A13` as a ring on cream is 2.71:1 and fails.)
- First element in `<body>`: `<a class="skip" href="#main">Skip to content</a>`, visible on focus.
- Landmarks: `<header>`, `<nav>`, `<main id="main">`, `<footer>`. One `<h1>`, then `<h2>` per section, no skipped levels.
- Hit areas ≥ 44×44 px (Apple's size; WCAG 2.2's minimum is 24). The app's control heights 56 / 48 / 36 carry over;
  give 36 px chips extra padding for the hit area.
- Buttons are `<a>` when they go somewhere (`/get`), `<button>` when they act (sound, play). The sound toggle uses
  `aria-pressed`.
- Text in `rem`, works at 200% zoom with no horizontal scroll at 320 px wide.
- Light and dark both follow the system (`prefers-color-scheme`), like the app. No theme toggle.

### 11.4 Alt text

Say what the screen shows, in the app's plain words, once. Not "screenshot of", not keyword lists.

| Image | `alt` |
|---|---|
| home | `Home: today's three shots, a thing, a place and a moment, with the time left until 9 pm.` |
| reel | `A reel playing: your day cut into 20 seconds, with captions.` |
| style | `Picking a style for tonight's reel: roast, nature documentary, recap and more.` |
| board | `The Board: today's photos ranked by the AI judge's score and everyone's votes.` |
| friends | `Friends: who filmed today and their reels.` |
| profile | `Your profile: every day saved as a reel.` |
| the dot / decorative shapes | `alt=""` or `aria-hidden="true"` |
| QR code | `QR code that opens rushes.day/get on your phone` |

(Check each against the actual pixels before shipping; these follow the screen names.)

---

## 12. `site/vercel.json`

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "cleanUrls": true,
  "trailingSlash": false,
  "redirects": [
    { "source": "/get", "destination": "https://testflight.apple.com/join/jk2trFs6", "permanent": false }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Content-Security-Policy", "value": "default-src 'self'; img-src 'self' data:; media-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests" },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
        { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
        { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" }
      ]
    },
    {
      "source": "/fonts/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    },
    {
      "source": "/img/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=86400, stale-while-revalidate=604800" }]
    },
    {
      "source": "/video/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=86400, stale-while-revalidate=604800" }]
    }
  ]
}
```

Why these values:
- **Vercel project setting:** Root Directory = `site`, Framework Preset = Other, no build command. `vercel.json` lives in `site/`.
- **Caching.** Vercel already caches every static file on its CDN for the life of a deployment and purges on the next
  deploy; the browser gets `public, max-age=0, must-revalidate` by default, which suits HTML, `style.css` and `site.js`
  (they revalidate with an ETag, a ~100-byte 304 when nothing changed). With no build step there are no hashed
  filenames, so only fonts (which never change) get a year + `immutable`. Images and video get a day, then refresh
  in the background for a week: a changed picture shows up within a day without renaming anything. If a picture must
  change at once, give it a new file name.
- **CSP.** Everything is same-origin, so `'self'` everywhere. The JSON-LD `<script type="application/ld+json">` is a data
  block, not executed, so `script-src 'self'` doesn't block it. If analytics is ever added (Vercel Web Analytics loads
  from `/_vercel/insights/`, same origin), the CSP still holds. If an inline `<style>` or `style=""` sneaks in, the browser
  blocks it and the console says so: fix the markup rather than adding `'unsafe-inline'`.
- **HSTS.** Vercel already sends `Strict-Transport-Security: max-age=63072000`, and `.day` is on the browsers' HSTS
  preload list for the whole TLD. Nothing to add.
- **No `X-XSS-Protection`:** obsolete; modern browsers ignore it.
- Local preview without Vercel: `npx serve site` or `python3 -m http.server -d site` (no clean URLs there: open
  `/privacy.html`). `vercel dev` in `site/` applies `vercel.json`.

---

## 13. After launch: what Konrad does (needs his accounts)

**Google Search Console** (https://search.google.com/search-console)
1. Add property → **Domain** → `rushes.day`. Copy the `google-site-verification=...` TXT record into the domain's DNS
   (in Vercel → Domains if Vercel runs the DNS, otherwise at the registrar). Verify.
2. Sitemaps → submit `https://rushes.day/sitemap.xml`.
3. URL Inspection → `https://rushes.day/` → **Request indexing**. Then `/support` and `/privacy`.
4. In 3–7 days: Pages report (all five indexed? "Duplicate without canonical" means a canonical is wrong).
5. In 2–4 weeks: Performance → Queries. Rewrite an H2 or the meta description toward the queries that show impressions
   but few clicks. Site name in results ("RUSHES" vs "rushes.day") can take weeks to settle.

**Bing Webmaster Tools** (https://www.bing.com/webmasters), which also feeds ChatGPT search, DuckDuckGo and Copilot
1. Sign in → **Import from Google Search Console**. It copies the verified site and the sitemap; no second DNS record.
2. Optional, IndexNow (Bing, Yandex, Seznam, Naver see changes within minutes): put a key file at
   `site/<key>.txt` containing only the key (8–128 chars, `a-zA-Z0-9-`), then after a deploy that changes text:
   `curl "https://api.indexnow.org/indexnow?url=https://rushes.day/&key=<key>"`. Google ignores IndexNow.

**App Store Connect**
- App Information → **Privacy Policy URL**: `https://rushes.day/privacy`.
- Version page → **Support URL**: `https://rushes.day/support` (must show a way to contact you: the email).
- Version page → **Marketing URL**: `https://rushes.day`.
- These links from apps.apple.com are the site's first backlinks.

**Links that cost nothing**
- The public GitHub repo's README and "About" website field → `https://rushes.day`.
- The TestFlight public link page has no website field; the app's own Settings/Profile "Privacy" and "Support" rows can
  link to the site.
- Launch day: Product Hunt and any school/Academy SF page that lists student projects.

**Check after each deploy that changes the head:** view source on the live page (title, canonical, og tags present),
https://validator.schema.org on the home page, and one iMessage link preview.

**Site privacy.** rushes.day sets no cookies and runs no analytics or third-party scripts, so no cookie banner. Vercel
keeps standard request logs. Add one line to the privacy policy saying exactly that (and change the app's copy with it:
`mobile/src/lib/legal.test.ts` checks the app text against `docs/legal/privacy.md`). The site's `/privacy` and `/terms`
should be made from those same `docs/legal/*.md` files; adding the site HTML to that test is a small extra loop.

---

## 14. FAQ for the page (10 questions, `<details>` each, same words in the JSON-LD)

Facts below come from the app's own text (`docs/legal/*.md`, onboarding, terms). Konrad's calls are marked.

1. **What is RUSHES?**
   An iPhone app. Every day everyone gets the same three shots to take: a thing, a place, a moment. An AI judge scores
   each photo and everyone votes on the Board. At night RUSHES cuts your day's photos and clips into a 20-second reel,
   in a style you pick.

2. **When do the three shots change?**
   A new three at midnight, New York time. You can swap each photo up to three times. At 9 pm New York time the Board is
   final and the points go on your profile.

3. **How is my photo scored?**
   An AI judge scores it and writes one line about it, and everyone votes. Voters don't see whose photo it is.
   The judge's line is a joke, never an insult.

4. **Who can see my photos?**
   A photo you enter for the day's three is shown to everyone signed in to RUSHES. Photos with faces can't be entered.
   Your reel stays yours until you post it; then your friends can watch it.

5. **Do my photos and videos leave my phone?**
   You choose. Our server makes your reel and deletes your clips once it's made. Words only sends a few words about each
   clip, never the clips. Your phone makes the whole reel on its own. The photos you enter for the day's three are
   always uploaded.

6. **What can my reel sound like?**
   Roast, nature documentary, recap, story, one line and more. Each style has its own voice, music and pace.
   (Never "TikTok voice" here; see the licensing flag in 2.4.)

7. **Is RUSHES free?**
   Yes. No ads and no tracking.

8. **Is there an Android version?**
   Not yet. RUSHES is for iPhone, iOS 16.4 or later.

9. **How do I get it?**
   *Today:* Join the beta on TestFlight: open rushes.day/get on your iPhone. It installs Apple's TestFlight app, then
   RUSHES. *At launch:* Download it on the App Store.

10. **Is it like BeReal or 1 Second Everyday?** *(Konrad's call: naming other apps is factual and allowed, and it is how
    people search: "apps like bereal", "1 second everyday alternative". Drop it if he'd rather not name them.)*
    A bit of both. Like BeReal, your friends post on the same day. Like 1 Second Everyday, your days add up. But in
    RUSHES everyone gets the same three shots, photos go up against each other on a board, and every night you get your
    day back as a 20-second reel with a voice and music.

Spare, if one above is cut: **How do I delete my account?** From the app, any time; everything in it goes with it.
(Check the exact path in the app before writing it out.)

---

## 15. Open points for Konrad

1. **"TikTok voice"**: the licensing row says never show "TikTok" to users, but the app's genres table names the style
   "TikTok voice". The site avoids the word either way; the app probably should too.
2. **Naming BeReal / 1 Second Everyday** in FAQ 10: keep or cut.
3. **Contact email** on the site and in JSON-LD: `konrad@konradfischer.com` (as in the privacy policy) or a new
   `hello@rushes.day` forward.
4. **Live by ~2026-12-15:** at least `/privacy` and `/support`, for the App Store submission.
5. **Analytics:** none planned. Search Console + App Store campaign links cover "is the site working". Vercel Web
   Analytics (cookieless) is the option if he wants page views, plus one line in the privacy policy.

---

## Sources

- Google: Software app structured data (required `name`, `offers.price`, one of `aggregateRating`/`review`; supported `applicationCategory` values): https://developers.google.com/search/docs/appearance/structured-data/software-app
- Google: FAQ structured data, changelog entries "will no longer appear in Google Search starting May 7, 2026" and "no longer shown" (June 2026): https://developers.google.com/search/docs/appearance/structured-data/faqpage
- Coverage of the FAQ removal: https://www.seroundtable.com/google-drops-faq-rich-results-41298.html, https://searchengineland.com/google-to-no-longer-support-faq-rich-results-476957
- Google: Organization structured data (logo at least 112×112, on the home page): https://developers.google.com/search/docs/appearance/structured-data/organization
- Google: Site names (`WebSite` `name`/`alternateName` on the home page): https://developers.google.com/search/docs/appearance/site-names
- Apple: Promoting apps with Smart App Banners (tag syntax, no banner when unavailable in region, not in frames or Simulator): https://developer.apple.com/documentation/webkit/promoting-apps-with-smart-app-banners
- Apple: Marketing resources and identity guidelines (badge minimum 40 px on screen, pre-order badge): https://developer.apple.com/app-store/marketing/guidelines/
- Vercel: vercel.json (`cleanUrls` 308s, `trailingSlash`, `headers`, `$schema`): https://vercel.com/docs/project-configuration/vercel-json
- Vercel: CDN cache (static files cached for the deployment's lifetime): https://vercel.com/docs/caching/cdn-cache
- Vercel: Response headers (HSTS default `max-age=63072000`, `x-robots-tag: noindex` on previews): https://vercel.com/docs/headers/response-headers
- `.day` on the HSTS preload list: https://www.registry.google/domains/day/ , https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/day.html
- web.dev: Core Web Vitals thresholds: https://web.dev/defining-core-web-vitals-thresholds/
- Favicon set: https://evilmartians.com/chronicles/how-to-favicon-in-six-files-that-fit-most-needs
- IndexNow: https://www.indexnow.org/documentation
- Competitor apps in results: https://alternativeto.net/software/1-second-everyday/ ; App Store pages for pov, dibil, Dare, Picaday, Daily Photo Mission, 365 Lens (found via search, 2026-12-10)
- Competitor title/meta tags read directly from bereal.com, locket.camera, lapse.com, retro.app, opal.so, partiful.com, daylio.net (2026-12-10)
- Keyword evidence: Google autocomplete (`suggestqueries.google.com`, en-US), 2026-12-10
