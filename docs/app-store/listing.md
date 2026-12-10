# App Store listing: RUSHES 1.0

Started 2026-12-10. Record: https://appstoreconnect.apple.com/apps/6842667731 (status "1.0 Prepare for Submission", everything below is still blank unless ticked).
Target: submit by ~2026-12-15 so one rejection round still lands before 2026-12-20. Release: **manual**.

## Version page (Distribution → iOS App 1.0)

- [ ] **Version number**: App Store Connect says `1.0`, the builds are `1.0.0`. Change the store version to `1.0.0` so the build can be picked.
- [ ] **Screenshots, 6.9" iPhone (1320 × 2868)**: 3–10, headed. iPhone only (`supportsTablet: false`), so no iPad set. Plan below.
- [ ] App preview video (optional, 15–30 s). Skip for 1.0 unless a reel of his own day is cleared to show.
- [ ] **Promotional text** (170, can change any time without review)
- [ ] **Description** (4,000)
- [ ] **Keywords** (100, commas, no spaces, don't repeat words in the name)
- [ ] **Support URL**: his pick: the public repo, or a one-page site
- [ ] Marketing URL (optional)
- [ ] **Copyright**: `2026 Konrad Fischer` (or the seller name, which shows Kyle Fischer)
- [ ] **Build**: pick build 9 (or a newer one)
- [ ] **App Review info**: contact (same as TestFlight's review contact), sign-in unticked (Apple/Google only), notes: how to sign in, that a reel needs a few clips in the roll, where the daily three and the Board are, how to report/block and delete the account
- [ ] **Release**: Manually release this version

## App Information

- [ ] **Subtitle** (30)
- [ ] **Category**: Photo & Video, secondary Social Networking
- [ ] **Content Rights**: says whether the app shows third-party content (music in reels, so yes; see docs/licensing)
- [ ] **Age Rating** questionnaire: user-generated content, social media, messaging (comments), contests (photo contest), profanity/crude humour (roast style) → likely 13+ or 16+
- [x] Encryption: `ITSAppUsesNonExemptEncryption: false` already in the build

## Other pages

- [ ] **App Privacy**: privacy policy URL (docs/legal/privacy.md) + data labels matching the real flow: photos/videos sent to our server, name/email from Apple/Google sign-in, user id, usernames and friends, AI processing (Claude for scripts and the photo judge), push token; nothing used for tracking
- [ ] **Pricing and Availability**: Free, all countries (or US only first)
- [ ] **App Compliance**: EU trader status (DSA): non-trader, or the app is pulled from EU stores
- [ ] App Accessibility (new, optional)

## Before pressing Submit (his button)

- [ ] Test the thin/empty camera roll first reel: reviewers' phones are near empty
- [ ] Every picture in the screenshots is his own or cleared (no friends' faces without a yes; docs/licensing row)

## Draft copy (for his edit)

- Subtitle: `Three shots a day. One reel.` (28)
- Keywords: `highlight,recap,video,editor,montage,daily,photo,contest,friends,trailer,vlog,camera,roll,memories` (check length when entering)
- Promotional text: `Shoot three things today. Tonight RUSHES cuts your day into a 20-second reel, and your best shot goes up against everyone's.`

## Screenshot set (6.9", headed)

Big headline on top in the app's fonts (Plus Jakarta Sans ExtraBold, orange dot at the end like the app), screen in a phone frame below, ink or cream background alternating. First three carry the page in search results.

1. **Your day, cut into a reel.** A reel playing, captions on.
2. **Three shots a day.** Home with the daily three filled in.
3. **Pick your style.** The style picker (roast, trailer, recap…).
4. **Vote on today's photos.** The Board.
5. **See your friends' days.** Friends.
6. **Every day, saved.** Profile with a row of reels.

Captures: fresh from main in the iPhone 17e simulator (the 2026-12-09 ones predate the Board tab and have empty cards), with a filled demo day. Composed as HTML at 1320 × 2868, exported to PNG into docs/app-store/screenshots/ (local only until the pictures are cleared).
