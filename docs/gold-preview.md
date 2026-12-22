# RUSHES 1.2 private beta

Build 27 uses the normal iOS bundle ID, Apple sign-in, camera roll, Supabase project and daily contest. Use EXPO_PUBLIC_GOLD_PREVIEW=1 for a private build. Keep this flag off for the ordinary App Store release until the public purchase flow is ready. The client flag controls discovery only. The server still checks every action.

## Build 27 checks

- In Profile → Settings, turn off **Save RUSHES pictures to camera roll**. It starts on. Take a still, reopen the app and check that the picture appears in the RUSHES roll and can be entered or used in a reel. Check that it does not appear in Apple Photos. Repeat with Photos access denied. Videos still need Photos access.
- With the switch off, RUSHES keeps camera originals in account-specific storage on this phone for the current day and six preceding calendar days. They are excluded from backups. Re-enabling the switch affects future pictures only. Published entries and reels keep their existing visibility and retention rules.
- Open a player's profile and tap each badge for its explanation. Check that badges on friend rows and the World board still follow the row’s usual action. A positive streak appears beside your picture on Home, Board and Friends.
- In a Crew you host, open the Fourth Shot editor. Try Next idea, Back, switching categories and writing a custom prompt. Each category shuffles separately and remembers your place while editing.

## What to test

1. Sign in as the existing developer account. Profile → RUSHES Gold shows the member card and the switch to preview a free player's experience. The preview switch changes the local UI. It never revokes the host's server entitlement.
2. Board → Crews → Create a Crew. Choose a prompt, shuffle within a category or write one. Tap the banner to switch Crews. Go to View members to copy or share the code. Joining is free. Rotating a code cuts off new joins using the previous one. Closing a Crew removes its board for everyone.
3. Members submit a separate Fourth Shot and vote with hearts. World points alone determine Crew standings. Wars use average points per member. Trophy and awards use rolling seven-day results. A host losing Gold hides their Crew and disables joins. Restoring Gold makes it available again.
4. Pick a video in Home or hold the shutter from Motion Shot. Choose a still and preview Loop or Boomerang. Only that still goes through ordinary judging. A clip is a separate silent upload. A friend in the beta can see it after voting. A free tester has one Motion Shot per New York calendar week.
5. Friends → Rivals & Challenges compares real scores. Challenges appear in the app. There are no automatic messages to outside contacts. Incognito masks your name, avatar, badges and profile link on World, including the full-screen viewer. Your photo, score and rank stay visible. Friends’ stories, reel views, Crew standings and your profile are unchanged.

## Crew screens in build 25

- Board → Crews opens search for enrolled testers with no Crew. Both types appear by name. Public allows one-tap joining. Private requires a code. All new Crews start private by default. The name, banner, join type and player count appear to other testers. Prompts, rosters and Fourth Shots stay behind membership. An account outside the beta needs a host invite or a Golden Ticket to enroll.
- Each host can pick one of six illustrated covers, four photographs, Photos or Camera. Photo covers use a cropped JPEG. The host can change the join setting at any time. The banner pencil, Crew switcher and member page all reach these settings. Removing a member revokes their access and requires a new invitation even on a public Crew.
- The six-character alias works on build 25. The legacy 12-character code still works and build 24 still sees it. Rotating from either version replaces both. The short-code lookup allows 12 attempts per account per ten minutes.
- Wars → Challenge a Crew lists eligible opponents without asking for a join code. Either host can cancel a pending match. Only the challenged host can accept. One-day matches close at 9 PM Eastern. Seven-day matches begin on acceptance or the following day after close. Both average World points over the roster at acceptance. Recent results are shown for 14 days. The trophy page shows up to four completed Sunday standings calculated from eligible current members. A departed player no longer appears.
- Profile has direct links for stats, Rivals, Incognito and Golden Ticket. Tap a day in the graph for that score, or a photo under People’s Verdict for the anonymous distribution. A challenge uses one of today's actual shot scores. No automatic external invitations or real charges.

Applied: 20261219000200_crew_directory.sql and 20261219000300_crew_competition.sql, before build 25. The existing gold-media service signs banner URLs through gold_keys_v1. Build 25 uses gold_state_v2, gold_action_v2, crew_match_v1 and crew_search_v1. Build 24 retains its original daily view and does not track multi-day matches correctly. Use build 25 on both sides to test Wars.

## Update policy

The additive database changes are in 20261219000000_gold_preview.sql and 20261219000100_friend_shots.sql. Deploy the separate gold-media function after the first migration. The policy is read from rushes_ios_release on cold start and foreground. No release policy is cached across launches. A failed initial policy fetch lets the user through. Do not rely on this screen as a security control.

- Both settings start at zero. Keep build numbers increasing across marketing versions.
- Set latest to a build that is publicly available to recommend it. Later dismisses the suggestion for that build.
- Set minimum only once the replacement is available in every supported storefront and on every supported OS. Builds below minimum that include the check show Update to keep playing. A retry and the foreground refresh both recheck the policy.
- Return minimum to zero to lift a block. Set latest to zero too to remove the recommendation. Do not point the policy at a development IPA or a TestFlight-only release.
- Builds through 23 contain no version gate. They cannot be given this screen from the server. Preserve board, board_page, my_day, entry_keys, votes and existing media formats. They continue to receive normal stills and three-shot scores. Keep old operations available while users migrate. If retiring an endpoint eventually becomes necessary, check adoption and ship an update notice before retirement.

The SQL below is a rollback, not an activation step.

```sql
update private.ios_policy set minimum = 0, latest = 0 where singleton;
```

## Selling Gold

Built 2026-12-22 (migration 20261222000000_gold_open.sql, functions gold-store, gold-media and push). It replaces the beta notes above where they differ: every Crew is listed for everyone, any account can use Gold screens, and a host whose Gold ends keeps a read-only Crew for seven days.

How a purchase works: the app buys through RevenueCat with the Supabase user id, then calls gold-store/sync. The server asks RevenueCat what that person owns and saves it. Nothing the phone says is trusted. RevenueCat's webhook calls gold-store too, only to say whose purchase to look up again (renewals, refunds, cancellations).

Order for a deploy: the migration, then the functions gold-media, gold-store and push. Older builds keep working. Hold back 20261205000001_inbox.sql, which the cloud project does not have on purpose.

Function secrets: REVENUECAT_KEY (a public app key is enough). REVENUECAT_TEST_STORE=1 only while trying Test Store purchases, and never once Gold is on sale. REVENUECAT_WEBHOOK_AUTH if the webhook sends an authorization header.

Before Gold is on sale:

1. App Store Connect: Paid Apps agreement, bank and tax, Small Business Program (the account holder does these).
2. A subscription group with rushes_gold_monthly and rushes_gold_yearly, sent for review together with the first build that sells them.
3. RevenueCat: add the App Store app with an In-App Purchase key, attach both products to the entitlement rushes_gold and to the default offering. The same again for Google Play, after a build with the purchase library is uploaded there.
4. App builds: EXPO_PUBLIC_REVENUECAT_IOS_KEY and EXPO_PUBLIC_REVENUECAT_ANDROID_KEY, EXPO_PUBLIC_GOLD_PREVIEW=1, and a full native build. Never ship the test key.
5. App Store privacy answers: add Purchases, linked to the user, for app functionality. App description: a link to the Terms.
6. On launch day, the one switch. It ends the free seven-day beta trial and sends Crew and challenge notifications to everyone, not only testers:

```sql
update private.gold_policy set launched = true;
```

Known limits: the clip of a Motion Shot is not checked by AI, only its still, but it can be reported. Files of removed Fourth Shots stay in storage until the account is deleted. A signed picture link works for five minutes after access ends.

For regression checks run npm run typecheck and npm test in mobile, then npm test in supabase/tests.
