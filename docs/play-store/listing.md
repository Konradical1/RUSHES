# Google Play listing: RUSHES

Started 2026-12-17. App record created in the Play Console the same night (account: Kyle Fischer, package `com.konradfischer.rushes`, app, free): https://play.google.com/console/u/1/developers/8103070631853223966/app/4974495943695689580/app-dashboard. Konrad authorized production submission on December 19.

The wording is set A from [the App Store variants](../app-store/listing-variants.md), which Konrad picked on 2026-12-13, fitted to Google's fields. Google has no keyword field: it searches the name, the short description and the full description.

## Main store listing

- App name (30): `RUSHES: Daily Photo Challenge` (29)
- Short description (80): `Three shots a day with friends. Shoot, get scored, vote, climb the board.` (73). Saved with the full description below.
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

## Production submission · December 20, 2026

[Publishing overview](https://play.google.com/console/u/1/developers/8103070631853223966/app/4974495943695689580/publishing) showed **Changes in review** after a reload at 02:37 ET. Google was still running quick checks. Approval and public availability have not been verified.

- Production 1.1.0 (24), full rollout, 176 named countries and regions plus Rest of World. Mainland China excluded. Internal testing originally used build 23.
- Built from the Android branch with RUSHES_BUILD=24 (generated Gradle versionCode 24), target SDK 36. The signed AAB SHA-256 is `fdba0bab6bf60fdb7fd2720f648a4e638890308d233f48204a4780e391ea5b94`. Use a higher version code for a new upload.
- Photography, konrad@konradfischer.com, https://rushes.day. The listing has a 512 × 512 icon, 1024 × 500 feature graphic and five 1350 × 2400 Android screenshots.
- The account's trader status applies. Terms at https://rushes.day/terms and privacy at https://rushes.day/privacy. Account deletion and other data requests link to the corresponding privacy sections.
- Target audience 13 and up. IARC Social or Communication, ESRB Teen, Users Interact. No ads or paid features.
- Data safety covers identity, age, embedded media location, messages, photos, videos, audio, friend relationships, diagnostics, interactions and device identifiers. Reassess before changing providers or functionality.
- Review access uses a dedicated ordinary Supabase account. Select Already playing?, set an eligible birthday, tap That's me, then Review account and sign in using the password in Play Console. No password in the bundle or repository. Keep the account available for future review and update Console instructions when rotating credentials.
- Verified 145 tests, type checking, account login and authenticated profile reads, release signing and Play bundle acceptance. A physical-device walkthrough of the new sign-in screen is still outstanding.

## Build 25 · December 22, 2026

Konrad said to send the print-size fix now, knowing it could restart the review. [Publishing overview](https://play.google.com/console/u/1/developers/8103070631853223966/app/4974495943695689580/publishing) showed production **25 (1.1.0), full rollout**, under Changes in review in place of build 24, with Google's quick checks still running. The review that began December 20 was cancelled and restarted.

- Only app change from build 24: the Daily Replay print and the share ticket save at 1080 x 1920 on Android, not 411 x 731 (70881371).
- Signed AAB SHA-256 `78c693debdb404e06c2a174a9f59be807c226a597161176ebef78b1f4a8ef22d`, release notes copied from build 24. The next upload needs build 26.
