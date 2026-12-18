# App Store listing: RUSHES 1.0

**SUBMITTED 2026-12-10 15:16 ET: 1.0.0 build 12 (main 23d5595), status Waiting for Review, manual release.** Screenshots (6) uploaded, App Privacy published, review notes extended (where reels, Report/Block and the contest rules are). Build 13 (a58192f: the Photos permission text names the small previews again) is uploaded as the next build if a resubmit is needed. If rejected: [rejection-playbook.md](rejection-playbook.md). Server hardening waits on branch `claude/launch-hardening` (not deployed).

Started 2026-12-10. Filled 2026-12-10 afternoon: name **RUSHES: Three shots. Every day** (Konrad's tagline; Apple's 30-character limit dropped the last period), subtitle "Your day, cut into a reel". Record: https://appstoreconnect.apple.com/apps/6842667731 (status "1.0 Prepare for Submission", everything below is still blank unless ticked).
Target: submit by ~2026-12-15 so one rejection round still lands before 2026-12-20. Release: **manual**.

## Version page (Distribution → iOS App 1.0)

- [x] **Version number**: App Store Connect says `1.0`, the builds are `1.0.0`. Change the store version to `1.0.0` so the build can be picked.
- [x] **Screenshots, 6.9" iPhone (1320 × 2868)**: 3–10, headed. iPhone only (`supportsTablet: false`), so no iPad set. Plan below.
- [ ] App preview video (optional, 15–30 s). Skip for 1.0 unless a reel of his own day is cleared to show.
- [x] **Promotional text** (170, can change any time without review)
- [x] **Description** (4,000)
- [x] **Keywords** (100, commas, no spaces, don't repeat words in the name)
- [x] **Support URL**: his pick: the public repo, or a one-page site
- [ ] Marketing URL (optional)
- [x] **Copyright**: `2026 Konrad Fischer` (or the seller name, which shows Kyle Fischer)
- [x] **Build**: pick build 9 (or a newer one)
- [x] **App Review info**: contact (same as TestFlight's review contact), sign-in unticked (Apple/Google only), notes: how to sign in, that a reel needs a few clips in the roll, where the daily three and the Board are, how to report/block and delete the account
- [x] **Release**: Manually release this version

## App Information

- [x] **Subtitle** (30)
- [x] **Category**: Photo & Video, secondary Social Networking
- [x] **Content Rights**: says whether the app shows third-party content (music in reels, so yes; see docs/licensing)
- [x] **Age Rating** questionnaire: user-generated content, social media, messaging (comments), contests (photo contest), profanity/crude humour (roast style) → came out 13+ (crude humour infrequent, cartoon violence infrequent for the fight card, contests frequent)
- [x] Encryption: `ITSAppUsesNonExemptEncryption: false` already in the build

## Other pages

- [x] **App Privacy** (9 data types filled, all App Functionality, linked, no tracking; Konrad presses Publish, it's an attestation): privacy policy URL (docs/legal/privacy.md) + data labels matching the real flow: photos/videos sent to our server, name/email from Apple/Google sign-in, user id, usernames and friends, AI processing (Claude for scripts and the photo judge), push token; nothing used for tracking
- [x] **Pricing and Availability**: Free, 174 countries (all but China mainland), Mac and Vision Pro off
- [x] **App Compliance**: DSA trader status was already set on the account; China mainland taken out of availability (needs an ICP filing and an AI-content permit)
- [ ] App Accessibility (new, optional)

## Before pressing Submit (his button)

- [ ] Test the thin/empty camera roll first reel: reviewers' phones are near empty
- [ ] Every picture in the screenshots is his own or cleared (no friends' faces without a yes; docs/licensing row)

## 1.1.0 listing (Konrad picked set A, 2026-12-13)

**RESUBMITTED 2026-12-15 3:13 PM ET: 1.1.0 build 22 (commit 89d8d30c, faces in for friends only), Waiting for Review, goes live by itself once approved.** Build 21 (972c142, submitted 2026-12-14 9:30 AM) was pulled from review the same afternoon so "No faces" never went public. Next build number: 23. App Store Connect also asks for a Security Assessment and an AIGC declaration for China mainland by Jan 31, 2027 (App Compliance page); not done.

From [listing-variants.md](listing-variants.md). ENTERED AND SAVED in App Store Connect 2026-12-14: version 1.1.0 created (Prepare for Submission), keywords on the version page, name and subtitle in App Information (they go out with 1.1.0). Not submitted. 1.0.0 is Ready for Distribution. Description 1 and the set A promotional text (both in listing-variants.md) entered and saved on 1.1.0 the same day, claims checked against the contest migration and the app. What's New entered, release set to automatic after approval, and the screenshots already lead with "Three shots. Every day." (2026-12-14). Still to do for 1.1.0: attach build 21 (main 972c142) and submit.

- Name: `RUSHES: Daily Photo Challenge` (29)
- Subtitle: `Three shots a day with friends` (30)
- Keywords: `contest,game,photography,battle,vote,scavenger,hunt,competition,camera,picture,mission,streak,prompt` (100)

## Next version (build 22): faces are in, friends only

Konrad, 2026-12-15: "i really want that in", then "yes build it and update the app store". Built on main the same day (migration 20261215000000_faces.sql, functions/contest, the app). DONE 2026-12-15: server deployed, build 22 uploaded, the three texts below entered and saved on 1.1.0, submitted. The age rating needed no change: its questionnaire already says yes to user-generated content and social media (13+).

In App Store Connect, on the new version's page:

- Description 1, GOOD TO KNOW, first line: `• Faces are for friends. A photo with a face in it is shown only to your friends.` (replaces `• No faces. Contest photos are of things, places and moments, never people.`; [listing-variants.md](listing-variants.md) has the whole text)
- What's New: `Faces are welcome now. A photo with a face in it goes to your friends only, and still scores on the board. If you're in a photo, you can take it down from its Report menu.`
- App Review notes: the Filtering paragraph and the reviewer steps in [rejection-playbook.md](rejection-playbook.md), which no longer say faces are refused.
- Privacy policy and terms: docs/legal, live on rushes.day once main is pushed (15 December 2026 wording).
- Age rating: answer the questionnaire again. Photos of people, shown to friends, are user-generated content the old answers did not cover.

Order: migration first (the new function needs its ninth argument), then `functions/contest`, then build 22.

## 1.1.1 (build 23): Daily Replay

SUBMITTED for App Review 2026-12-18 about 10:10 ET (Waiting for Review), automatic release to everyone after approval. Description, keywords, screenshots and review notes as 1.1.0. The build is also in the Public TestFlight group, waiting for beta review.

- What's New: `• Daily Replay. When the board closes at 9 PM New York time, see how your three shots did, then share or save it.` `• Tap a friend's circle to see their photos from today.` `• Tap a best photo on a profile to see it large, with the shot it was for.` `• The board shows everyone now, however many play.` `• A new streak flame, and stories open faster.`

## Old draft copy (1.0)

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
