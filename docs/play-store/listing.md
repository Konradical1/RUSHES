# Google Play listing: RUSHES

Started 2026-12-17. App record created in the Play Console the same night (account: Kyle Fischer, package `com.konradfischer.rushes`, app, free): https://play.google.com/console/u/1/developers/8103070631853223966/app/4974495943695689580/app-dashboard. Nothing is sent for review until Konrad says so.

The wording is set A from [the App Store variants](../app-store/listing-variants.md), which Konrad picked on 2026-12-13, fitted to Google's fields. Google has no keyword field: it searches the name, the short description and the full description.

## Main store listing

- App name (30): `RUSHES: Daily Photo Challenge` (29)
- Short description (80): `Three shots a day with friends. Shoot, get scored, vote, climb the board.` (73). ENTERED AND SAVED AS A DRAFT in the Play Console 2026-12-17 with the full description below.
- Full description (4,000):

```
Three shots. Every day.

Each morning everyone on RUSHES gets the same three things to photograph: a thing, a place and a moment. "Something red." "A window." "Your 3 pm." You have until tonight.

HOW A DAY GOES
• Open the app and see today's three.
• Shoot them whenever you like. Photos have to be taken today.
• Each photo gets a score the moment you enter it.
• Vote on other people's photos. Voting earns you points too.
• Watch the board move all day. At night it goes final.

WITH FRIENDS
Add friends and see who has shot what. Their photos come up first when you vote. Invite people with your code and earn badges.

KEEP IT GOING
Your profile keeps your total score and your streak of days.

YOUR DAY AS A REEL
RUSHES can also cut the day's photos and clips into a short reel with captions, a voice and music, in the style you pick. Keep it or post it to friends.

GOOD TO KNOW
• Faces are for friends. A photo with a face in it is shown only to your friends.
• Voting is anonymous.
• Report or block anyone. Delete your account in the app at any time.
• Free.
```

- Category: Photography. Tags: to pick in the console.
- Contact email: Konrad's pick (shown publicly). Website: https://rushes.day
- Privacy policy: https://rushes.day/privacy

## Graphics Google asks for

- [ ] App icon, 512 × 512 PNG (from `mobile/assets/images/icon.png`)
- [ ] Feature graphic, 1024 × 500 (new; nothing like it exists for the App Store)
- [ ] Phone screenshots, 2 to 8, 9:16, each side 320 to 3840 px. To be taken from the Android build, not reused from the iPhone set (they show the iPhone interface).

## App content forms (Policy → App content)

Answers follow the App Store ones in [listing.md](../app-store/listing.md) unless Android differs.

- [ ] Privacy policy URL
- [ ] App access: sign-in needed (Google only on Android). Reviewers need a way in: a test Google account, or instructions.
- [ ] Ads: none
- [ ] Content rating questionnaire: user-generated content, social, contests, crude humour in the roast style
- [ ] Target audience: 13 and over (the app has an age check)
- [ ] Data safety: photos and videos, name and email (Google sign-in), user id, friends, device push token (Firebase Cloud Messaging), AI processing of photos; all for app functionality, nothing sold, deletion in the app. Also App info and performance (diagnostics) and App activity (usage) collected by Google's ML Kit face detection, anonymous, not shared (Google's ML Kit data disclosure page)
- [ ] User-generated content: report, block, moderation (in the app)
- [ ] Government app, financial features, health: no
- [ ] Photo and video permissions: not requested (camera and the system photo picker only), so no declaration

## Release

- [ ] Upload `rushes-1.1.0-23.aab` to Internal testing first (no review wait, up to 100 testers by email)
- [ ] Play App Signing: once it is on, add its SHA-1 as a third Android client in Google Cloud (project rushes-516500) and in Firebase, or Google sign-in fails in Play installs
- [ ] Production: Konrad's button
