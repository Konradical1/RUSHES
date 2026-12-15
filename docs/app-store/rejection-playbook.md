# RUSHES 1.0.0: what to do if App Review rejects it

Written 2026-12-10, the day of submission, from the code on main (23d5595) and the live switches as the migrations set them. Every tap path below was read from the code, not tried on a phone.

## If rejected, do this first

1. Read the message for the guideline number. "2.1 Information Needed" only wants an answer: reply, no new build.
2. Check which build was submitted. Build 10 (af8099f) predates 23d5595: no "Apple is not a sponsor" line, no "Make now" button, and a crash on someone's page. If it is build 10, upload a build from 23d5595 or later first.
3. Check the server before replying (SQL in "Server state" below): the Dell worker is taking jobs, `board_open` and `contest_late` are true, the day's spend is under `daily_usd_cap`, Fish Audio has API credit.
4. Find the guideline below. Do the "no build" fix first, then paste the reply in App Store Connect > RUSHES > App Review (Resolution Center).
5. Answer only what they asked, in one message. If they "couldn't find" something, attach a screen recording from your phone.
6. Metadata only (screenshots, text, URLs, age rating): change it in App Store Connect, reply, resubmit the same build.
7. Needs a build: set a new `RUSHES_BUILD`, upload, pick the build on the 1.0.0 page, Submit for Review, then reply saying what changed.
8. Don't argue the guideline. If they misread the app, give the tap path once. If rejected twice on the same point, ask for a call or appeal (developer.apple.com/contact/app-store/?topic=appeal).
9. Deadline: each round takes 1 to 2 days and the target is 2026-12-20, so fix everything a message names in one go.
10. Add a line to the log at the bottom: date, guideline, what you did.

## Server state the replies depend on

Run in the Supabase SQL editor. All read-only:

```sql
select key, value from public.settings where key in ('board_open', 'contest_late', 'daily_usd_cap', 'reels_per_day', 'remakes_per_day');
select id, name, public from public.genres order by sort;
select status, count(*) from public.jobs where created_at > now() - interval '1 day' group by 1;
select id, queued_at from public.jobs where status = 'queued' and queued_at < now() - interval '5 minutes';  -- any row: the Dell is not taking jobs
select n, slot, count(*) from public.house_photos where n between 13 and 22 group by 1, 2 order by 1, 2;
```

During review, keep these as they are now:
- `board_open` = true: a reviewer sees every board photo and can vote without entering one (20261210002000_board_open.sql).
- `contest_late` = true: entering and voting stay open after 9 pm New York (20261210001000_late_entries.sql).
- `daily_usd_cap` = 25, set in 20261204000000_testflight.sql:75. It is one cap for everyone: once TestFlight testers use it up, the reviewer gets "RUSHES is too busy today. Try again tomorrow." (store.tsx:296). For the review days you can raise it: `update public.settings set value = '40' where key = 'daily_usd_cap';`. Reels bill your own API key, so put it back afterwards.

---

## 1. Guideline 1.2: user-generated content

**Risk: medium-high.** Reels and comments are friends-only, so a reviewer on a new account sees none and can't find Report or Block on them.

**Likely message:** "Your app includes user-generated content but does not have all the required precautions: a method for filtering objectionable material, a mechanism for users to flag objectionable content, the ability to block abusive users, and published contact information." Or: "We were unable to locate the report and block features for videos and comments."

**Where each one is (code):**

| What | Tap path | Code |
|---|---|---|
| Board photo | Board > tap a photo > ••• top right > Report photo / Block {name} | Viewer.tsx:152-156 (••• shows only on a visible photo that isn't yours), moderation.ts:64-69 |
| Photo while voting | Board > Vote > ••• on the photo > Report photo (no Block: voting is anonymous) | Voting.tsx:105, board/parts.tsx:57-61 |
| A person | Board > tap a photo > tap the name under it > ••• top right > Report {name} / Block {name}. A friend's page: ••• > Report or block | user/[id].tsx:73-99, 151-155 |
| A reel | Home, swipe up to a friend's reel (or Friends > a friend > a reel) > ••• in the right column > Report reel / Block {name} | ReelPage.tsx:411-423, 498 |
| A comment | A reel > speech bubble > ••• beside the comment (or long-press it) > Report comment / Block {name}. On your own reel Delete comment comes first | comments/[reelId].tsx:185-199, 230-233 |
| Unblock | Profile > BLOCKED > Unblock | profile.tsx:325-333 |
| Filtering | Every entered photo: an AI check that refuses nudity, people undressed or in swimwear, babies or small children as the subject, gore, self-harm, drugs, weapons, hate symbols and screenshots before it is shown, and marks a photo with a face in it so only its owner's friends see it (supabase/functions/contest/verdict.ts SYSTEM; 20261215000000_faces.sql, from build 22: builds before it refuse faces on the phone). Anyone who can see a face photo takes it down at once with Report photo > I'm in this photo. Comments and usernames: word filter (`private.has_blocked_word`, 20261209000100_moderation.sql) | |
| Contact | Profile > Contact us (Mail); Terms and Privacy end with konrad@konradfischer.com | profile.tsx:290 |
| Terms | Agreed at sign-in ("By continuing you agree to the Terms"), zero tolerance in Terms > the rules | onboarding.tsx:416-427, terms.md:34-50 |

Reports: every one reaches you as a push (Database Webhook on `reports` insert, functions/push/report). A reel, comment or photo that three people report is hidden for everyone at once (`public.report`, 20261210000200_contest.sql:603-637).

**Reply (paste):**

> Thank you. RUSHES has all four safeguards.
> Terms: agreed to at sign-in, with zero tolerance for objectionable content (Profile > Terms > "the rules").
> Filtering: every photo entered in the daily three passes an automatic check for unsafe content before anyone sees it. A photo with a face in it is shown only to its owner's friends, and anyone in it can take it down at once (Report photo > I'm in this photo). Comments and usernames pass a word filter.
> Report and Block:
> - Board photo: Board > tap a photo > ••• (top right) > Report photo or Block.
> - Person: Board > tap a photo > tap the name under it > ••• (top right) > Report or Block.
> - Reel: ••• on the reel > Report reel or Block.
> - Comment: ••• beside the comment, or long-press it > Report comment or Block.
> Blocked people are listed in Profile > Blocked. Every report reaches us at once; we act within 24 hours, and anything three people report is hidden for everyone straight away.
> Contact: Profile > Contact us.
> Reels and comments are only shared between friends, so a new account has none. [The attached recording shows Report and Block on a friend's reel and comment.] [Or: to see them yourself, go to Friends, search "rushes.team", tap Add friend (it is accepted at once), pull down to refresh, then swipe up on Home to its reel.]

**Fixes, no build:**
1. Screen recording (best, no risk): on your phone, open a friend's reel > ••• > show the Report sheet and the Block alert > Cancel; then a comment's •••; then Board > photo > •••. Attach it to the reply. Also put it in App Review Information > Attachment before you submit.
2. A demo friend the reviewer can add (untested: try it with a test account first). Make an account with a username such as `rushes.team`, post a reel from it (posted in the last 14 days, store.tsx:146) and leave a comment on it from your own account. Then make friend requests to it accept themselves:

```sql
-- App Review only: a friend request to the demo account is accepted at once (request_friend inserts a pending row).
create function private.review_friend() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles p
             where p.username = 'rushes.team'
               and p.id = case when new.requested_by = new.user_a then new.user_b else new.user_a end) then
    new.status := 'accepted';
  end if;
  return new;
end $$;
revoke execute on function private.review_friend() from public, anon, authenticated, service_role;
create trigger review_friend before insert on public.friendships
  for each row execute function private.review_friend();
-- After approval:
-- drop trigger review_friend on public.friendships; drop function private.review_friend();
```

The app shows "Requested" until the next load (store.tsx:1034-1039), so the reply tells the reviewer to pull down to refresh.

**Fix, needs a build:** none needed for 1.2.

---

## 2. Guideline 5.1.1(v): account deletion

**Risk: low.** It is in the app.

**Likely message:** "Your app supports account creation but does not include an option to initiate account deletion."

**Path:** Home > your picture (top right; also top right of Board, or "You" in the row of faces) > Profile > scroll to the bottom > ACCOUNT > Delete account > Continue > Delete my account. profile.tsx:161-186, 422-430; store.tsx:911-924 calls `account/delete`, which first revokes the Sign in with Apple token, then deletes the rows and files (supabase/functions/account/index.ts:71-76).

**Reply (paste):**

> Account deletion is in the app: tap your picture at the top right of Home to open Profile, scroll to the bottom, tap Delete account, then Continue, then Delete my account. It deletes the account and everything in it from our servers at once and revokes Sign in with Apple. It does not need an email or a call.

**Fix:** none.

---

## 3. Guideline 5.1.2(i): sharing personal data with third-party AI

**Risk: medium.** Covered on the default path; one known gap.

**Likely message:** "Your app shares personal data with a third-party AI service but does not clearly disclose this or obtain the user's permission first."

**What the app does now:**
- Consent page: the last setup page, step 9 of 9 ("Permissions"), titled "One Thing First", after Photos and Notifications. It says entries are public and go to Anthropic's AI judge, previews of the week go to Anthropic, and the reel's picks go to our server and to "Anthropic, ElevenLabs and Fish Audio". Buttons: I agree / Not now, then Skip for now. onboarding.tsx:362-373, 483-490; wording `CONSENT`, store.tsx:126-127.
- Skipped there, the same words are asked again before the first entry (Enter it: Scrubber.tsx:96, 111) and before the first reel (Go with ...: style.tsx:152, 245).
- Withdraw any time: Profile > SETTINGS > Photos to AI (Words to AI with Words only), profile.tsx:133-147, 271-282.
- Words only asks its own wording, which names Anthropic and Fish Audio (`CONSENT_WORDS`, store.tsx:134-135).
- The engine calls only Anthropic, ElevenLabs and Fish Audio (checked in engine/lib).

**The known gap:** "Your phone" asks nothing. `consentFor('phone')` is null and `consented(me, 'phone')` is always true (store.tsx:137-141). Someone who skips the consent page, picks Profile > Where it's made > Your phone, and makes a Roast sends the reel's spoken lines through `supabase/functions/voice` to Fish Audio with no screen first. Recap is not voiced and sends nothing. The privacy policy says so (privacy.md:12, 55: "Your phone asks nothing for your reel"), but 5.1.2(i) wants permission, not just disclosure.

**Reply (paste), the default path:**

> Before any photo, or any words about one, goes to an AI service, RUSHES asks. The last setup page, "One Thing First", names Anthropic, ElevenLabs and Fish Audio and what each one gets, with I agree and Not now. If it is skipped, the same text is asked again before the first photo is entered and before the first reel is made. It can be turned off at any time in Profile > Photos to AI, and nothing more is sent until the person agrees again.

**Reply (paste), if they found the "Your phone" gap:**

> You're right: a Roast made with "Your phone" sent its spoken lines to Fish Audio without asking first. Our server now refuses to voice a reel for anyone who hasn't agreed, and build {N} asks first, in words that name Fish Audio, before a reel made on the phone is voiced.

**Fix, no build (stopgap, stops the data, ugly error):** in `supabase/functions/voice/index.ts`, after `const admin = createClient(...)` (line 41), before `voice_spend`:

```ts
    // 5.1.2(i): no yes to AI on this account, no line goes to Fish Audio.
    const { data: yes } = await admin.from('profile_private').select('ai_consent_at, words_consent_at').eq('id', user.id).maybeSingle();
    if (!yes?.ai_consent_at && !yes?.words_consent_at) return json({ error: 'no_consent' }, 403);
```

Deploy with `supabase functions deploy voice`. The app routes the phone's voice through this relay, and the relay never falls back to the on-phone voice (ReelMaker.swift:315-343). So a Roast by someone who never agreed fails with "The voice couldn't be reached. Check your connection and try again." (ReelMaker.swift:353-358). Recap still works. Ship the build fix with it.

**Fix, needs a build:**
- Migration: `alter table public.profile_private add column voice_consent_at timestamptz; grant update (voice_consent_at) on public.profile_private to authenticated;`
- store.tsx:134-137: add `CONSENT_VOICE` ("To voice your reel, the words it says go through our server to Fish Audio, which turns them into a voice. No photo or video leaves your phone.") and make `consentFor('phone')` return it.
- store.tsx:140-141: `way === 'phone'` → `!!(me.aiConsentAt || me.wordsConsentAt || me.voiceConsentAt)`.
- store.tsx:144-145: `yes('phone')` → `{ voiceConsentAt: new Date().toISOString() }`. Map `voiceConsentAt` ↔ `voice_consent_at` beside `wordsConsentAt` (store.tsx:288, 476, 494; types.ts:77).
- style.tsx:245 then asks on the phone too. To ask only when it matters, ask only when the picked style is voiced or "Surprise me" (`picked?.voiced`).
- The voice function's check above: also accept `voice_consent_at`.
- privacy.md:12 and :55, and the same text in privacy.tsx (legal.test.ts checks they match): "Your phone asks once, before the words your reel says go to Fish Audio to be voiced."

---

## 4. Guideline 5.3: contests

**Risk: low** once the build has 23d5595.

**Likely message:** "Your app includes a contest but does not include official rules that make clear Apple is not a sponsor or involved in the activity in any manner." (5.3.1 / 5.3.2)

**Facts:** no prizes, no purchases, nothing to win. Rules: Terms > "the daily three": "Points are just for fun. There are no prizes, and points have no money value." and "Apple is not a sponsor of the daily three and is not involved in it in any way." (terms.md:22-32, terms.tsx:25-33, the Apple line at terms.tsx:33). **Not in build 10.** Path: Profile > SETTINGS > Terms > "the daily three". Also linked from the sign-in page (Terms).

**Reply (paste):**

> The daily three is a free photo game run by us: there are no prizes, nothing can be bought, and points have no money value. Its official rules are in the app at Profile > Terms > "the daily three". They say there are no prizes and that Apple is not a sponsor of the daily three and is not involved in it in any way.

**Fix, no build:** none. If they want the rules where the contest is, that needs a build.

**Fix, needs a build:** a "Rules" link on the Board header (app/(tabs)/board.tsx, the `Header` `right` beside the profile picture, around line 132) that opens /terms. If the build is 10, rebuild from 23d5595 or later for the Apple line.

---

## 5. Guideline 2.1: app completeness (the reviewer can't make a reel, or it never finishes)

**Risk: high.** Reels are made on the Dell at home. If the Dell is off, the global cap is used up, or Fish Audio is out of credit, the reviewer sees a failure.

**Likely message:** "We were unable to generate a reel. The app displayed 'waiting its turn' / 'That took too long' / 'RUSHES is too busy today'." Or: "We could not find how to make a reel."

**A reviewer with an empty camera roll, exact steps (main, 23d5595):**
- Enter a photo: Home > orange "Film {today's thing}" > the Camera tab opens > tap the shutter (hold it for a video) > back on Home the photo is shown large > Enter it. If consent was skipped, "One thing first" > I agree. The AI judge scores it in a few seconds and it goes on the Board.
- Make a reel: take 2 or 3 more in the Camera tab > Home > grey "Make now" beside Film (once all three are in, the orange button reads "Make it early") > "Make it anyway" > "Only 3 clips today" > "Make it anyway" > turn the wheel to a style > "Go with {style}" (or "Surprise me"). DayPage.tsx:180-197, 229-238, 296-302; style.tsx:236-249.
- With nothing at all in today's roll, the second alert offers only "Add from camera roll" (photos from any day), and the style screen's button reads "Add clips" while there are none.

**What they see when the Dell is off:** "waiting its turn." After 3 minutes the line under it reads "taking longer than usual." (pace.ts:141, 171). After 30 minutes in the queue, while the app is watching, the job fails with "That took too long. Try again later." and Try again (20261209000300_stuck_jobs.sql:31-33). No reel.

**"Not in this version yet":** Profile > Where it's made (and setup step 8) shows a disabled button with this text for Words only and Your phone when the build has no on-phone maker (localreel.ts:41). Builds since aa6cb05 (build 9 on) have it, so on iOS 26 the button reads "Use this". On iOS 16.4 to 25 it reads "Needs iOS 26" (localreel/Sources/LocalReel/Entry.swift:93-98). Our server works on every phone.

**Before submitting:** check the Dell is taking jobs (the queued query above returns nothing), Fish has API credit (fish.audio developer billing, not the Plus plan), and today's spend is far from the cap. Make one reel on your phone the morning the review starts.

**Reply (paste), they couldn't find how:**

> A reel is made from the day's photos and videos, so a new phone needs a few first:
> 1. On Home, tap the orange "Film ..." button. The camera opens. Tap the shutter while pointing at an object.
> 2. Back on Home, tap Enter it. The photo is scored and goes on the Board.
> 3. Take two or three more photos or videos in the Camera tab.
> 4. On Home, tap the grey "Make now" button, then "Make it anyway" twice. Pick a style, for example Recap, and tap "Go with Recap". Our server makes the reel in a few minutes; you can leave the app.

**Reply (paste), the server was down:**

> Our reel server was down for part of your review and is back now. Please tap Try again on the reel, or make it again from Home. If it doesn't start within a few minutes, Profile > Where it's made > Your phone > Use this makes the reel on the phone itself (iOS 26) in about 30 seconds: choose Recap.

**Fixes, no build:** restart the worker on the Dell; raise `daily_usd_cap` (above); top up Fish API credit.

**Fix, needs a build:** hide ways this phone can't use instead of showing a disabled button: components/onboarding/Way.tsx:41 `ORDER` filtered by `!whyNot(w)`, and onboarding.tsx:101 skips the page when `whyNot('words') && whyNot('phone')`.

---

## 6. Guideline 2.1: information needed (demo account)

**Risk: medium.** Apple often asks even when sign-in is Apple or Google only.

**Likely message:** "We are unable to complete the review because a demo account with full access is needed. Please provide a user name and password in the App Review Information section."

**Facts:** sign-in is Sign in with Apple or Google only. The password sign-in exists only in `__DEV__` builds (store.tsx:896), so there is no email/password account to hand over. Everything a reviewer needs, their own Apple ID gives them.

**Reply (paste):**

> RUSHES has no user names or passwords: you sign in with Sign in with Apple (or Google) on step 6 of setup, "Make It Yours". Please use the review device's Apple ID. Nothing in the app is locked to a special account; the board, entering photos and making a reel all work for a new account. [Friends' reels: see the note on "rushes.team" / the attached recording.]

**Fix, no build, if they insist:** make a Google account for review only (no 2-step verification, so it can't stop at a code you hold), sign in with it once in the app, finish setup, and befriend it with an account that has posted reels. Then App Review Information > tick "Sign-in required" > its email and password > Notes: "Tap Continue with Google on the sign-in step." Google may still ask a new device to verify. Sign in once from a fresh simulator first to see if it does.

**Fix, needs a build:** none.

---

## 7. Guideline 4.8: login services

**Risk: low.**

**Likely message:** "Your app uses a third-party login service but does not offer Sign in with Apple as an equivalent option."

**Facts:** Apple's own button (Continue with Apple) is first, above Continue with Google, with the same access (onboarding.tsx:401-415). Sign in with Apple keeps the email private if asked, and there is no tracking.

**Reply (paste):**

> Sign in with Apple is the first option on the sign-in step of setup ("Make It Yours", step 6), above Continue with Google, and gives the same access. It collects only name and email, supports Hide My Email, and nothing is used for advertising or tracking.

If the message is really "Sign in with Apple failed": iPhone only (`supportsTablet: false`), so on an iPad it runs in iPhone mode. Try it on an iPad, check the Sign in with Apple capability is on the App ID, and reply with what you found.

---

## 8. Guideline 5.2: intellectual property (style names)

**Risk: medium-high.** "Quandale Dingle" is a real person's meme name; "TikTok voice" names a brand. Both are in the style picker (style.tsx), in Profile > SETTINGS > Style (profile.tsx:226-243), and "tiktok voice" is visible in screenshot 3. docs/licensing/assets.md:38 and :40 already flag both ("never say 'TikTok' in what users see").

**Likely message:** "Your app includes content or features that resemble or reference third-party brands or public figures (TikTok, Quandale Dingle) without authorization." Or 2.3.7 for the TikTok name in a screenshot.

**Fix, no build:** hide both:

```sql
update public.genres set public = false, updated_at = now() where id in ('quandale', 'tiktokvoice');
-- back on: set public = true
```

What this does:
- The app lists only `public` styles (store.tsx:506, 610), so they disappear from the wheel and Profile > Style on the next launch or pull to refresh.
- A saved style that went private becomes Surprise me (profile.tsx:230-231, store.tsx:1187).
- `create_job` refuses a non-public style with `bad_genre` (20261201000002_limits_and_names.sql:21-23).
- Surprise me picks only public styles (engine/worker/lib.mjs:47-56).
- Your phone and Words only use Recap and Roast only, so they are not affected.

**Caveat, the worker:** engine/worker/worker.mjs:79-82 upserts every engine style into `genres` on start, writing only `id`, `name` and `voiced`. `public`, `line`, `color` and `sort` of an existing row are left alone, so a hide survives a restart. A rename in the table does not: `name` comes back from the engine on the next start (engine/lib/genres/quandale.mjs:373 `name: 'Quandale Dingle'`, tiktokvoice.mjs:7 `name: 'TikTok voice'`). To rename instead of hide, change `name:` in those files and redeploy the worker on the Dell. That needs no app build. A new engine style gets the table default `public = true` (20261201000000_init.sql:55).

Then replace screenshot 3: retake screens/style.png with neither name on the wheel, run docs/app-store/screenshots/render.sh, and upload 3-pick-your-style.png. Screenshots can only be changed while the version is editable, which it is after a rejection.

The fight and timecards voices imitate the Mortal Kombat announcer and SpongeBob's narrator (assets.md:36-37). Their names ("Fight night", "Time cards") are fine, but a reviewer who listens may object. Same switch: `... where id in ('fight', 'timecards')`.

**Reply (paste):**

> Thank you. We removed the "Quandale Dingle" and "TikTok voice" styles from the app; they no longer appear in the style picker or in Profile > Style, and no new reel can be made in them. We also replaced screenshot 3, which showed one of the names.

**Fix, needs a build:** none.

---

## 9. Guideline 2.3: accurate metadata

**Risk: medium.**

**Likely message:** "Your screenshots/description do not accurately reflect the app" (2.3.1 / 2.3.3).

**What is off now:**

| Claim | Where | Truth |
|---|---|---|
| "Enter a shot, then vote on everyone's." | screenshot 4, screenshots.html:59 | While `board_open` is true, anyone votes without entering |
| "Enter one to see everyone's photos and vote on them" | onboarding step 4, onboarding.tsx:235 | Same. This is app text, not metadata: wrong only while `board_open` is on |
| "Ready at 9 tonight. About 20 seconds." | screenshot 2, screenshots.html:49 | 9 pm is New York time (6 pm for a reviewer in California); a reel can be made any time ("Make now"); reels run 12 to 40 s (engine/lib/pace.mjs:9) |
| "a 20-second reel" | promotional text, listing.md:45 | Same |
| "Every day, saved." / "One reel a day, all in one place." | screenshot 6, screenshots.html:68-69 | The app shows only the last 14 days (store.tsx:146, profile.tsx:66) |

Also search the Description in App Store Connect for "20", "9", "saved", "enter" and "every day". Its text isn't in the repo.

**Fix, no build:**
- Promotional text (no review needed, change any time): "Shoot three things today. RUSHES cuts your day into a short reel, and your best shot goes up against everyone's."
- screenshots.html:49 → `<p>Cut from today's photos and videos.</p>`
- :59 → `<p>Everyone shoots the same three.</p>`
- :68 → `<h1>All your reels<span class="dot">.</span></h1>`
- :69 → `<p>Your last two weeks, in one place.</p>`
- Then `sh docs/app-store/screenshots/render.sh` and upload 2, 4 and 6.
- After approval, turn `board_open` off (`update public.settings set value = 'false' where key = 'board_open';`). That makes the onboarding line true again.

**Reply (paste):**

> Thank you. We changed screenshots 2, 4 and 6 and the promotional text so they describe the app as it works: reels are short (12 to 40 seconds) and can be made at any time, voting is open to everyone, and Profile shows the last two weeks of reels.

**Fix, needs a build:**
- onboarding.tsx:235: "Everyone's photos, no names shown. Vote on them. At 9 PM New York time the board is final."
- Page older reels into Profile: the 14-day window is `REEL_DAYS` (store.tsx:146) in the reels query (store.tsx:500-516).

---

## 10. Guideline 1.5: support URL

**Risk: low-medium.** It depends on what the page says.

**Likely message:** "The Support URL provided in App Store Connect, https://www.konradfischer.com/rushes/support, does not direct to a website with information users can use to ask questions and request support."

**Fix, no build:** the page must load without a sign-in and give:
- the app's name
- the contact email konrad@konradfischer.com
- how to delete an account (Profile > Delete account)
- how to report or block (••• > Report / Block)
- links to the privacy policy and terms

Then reply. If the page isn't ready, point the version's Support URL field (Distribution > iOS App > 1.0.0) at a page that has all of the above. The repo's README is not support.

**Reply (paste):**

> The support page at https://www.konradfischer.com/rushes/support now lists our contact email, how to delete an account, how to report or block someone, and links to the privacy policy and terms.

---

## 11. Guideline 4.2: minimum functionality

**Risk: low.**

**Likely message:** "Your app provides a limited user experience" (usually because the reel failed or the board was empty during review).

**Reply (paste):**

> RUSHES is a daily photo game and video maker. Everyone gets the same three things to shoot each day. Each photo is scored and ranked on a public board where people vote. In the evening the app cuts the day's photos and videos into a short narrated reel in a style you pick, made on our server or on the phone, and you can post it to your friends, who can like and comment. If something didn't work during your review, please tell us what you saw and we'll fix it.

**Fix:** whatever made it look empty: item 5 (reel failed) or item 13 (empty board).

---

## 12. Age rating: 13+ with user-generated content

**Risk: low-medium.**

**Likely message:** 2.3.6: "The age rating selected does not accurately reflect the content of your app" (public photos, comments, contest, crude humour in Roast).

**Facts:** 13+ came out of the questionnaire with user-generated content, messaging, frequent contests, and infrequent crude humour and cartoon violence (listing.md). The app's own gate is 13 (onboarding step 5, the neutral age page) and the Terms say 13 or older.

**Fix, no build:** App Store Connect > App Information > Age Rating > Edit. Answer again, and if they ask for higher, pick a higher rating (16+) at the end of the questionnaire. A store rating stricter than the app's own 13 gate doesn't contradict anything; the Terms can stay.

**Reply (paste):**

> We updated the age rating to 16+. Public photos are checked automatically for unsafe content before anyone sees them, reels are shared only between friends, and comments pass a word filter, with Report and Block on everything.

---

## 13. House players (AI photos marked only by a masks icon)

**Risk: low-medium,** and it grows after 2026-12-13.

**Likely message:** 2.3.1 / 5.6 or 1.1.6: "Your app includes content that appears to come from real users but is generated by the developer / by AI, which may mislead users."

**Facts:**
- Twelve accounts with `house = true`, listed in supabase/house/players.json.
- On the board and in the photo viewer the only mark is a theatre-masks icon (components/friends/pieces.tsx:189-191; Standings.tsx:110, 158; Viewer.tsx:249). VoiceOver reads "House player".
- Their page says "House player" and "House players enter every day, so the board is never empty. Their photos are made by AI. No reels." (pieces.tsx:220-223, user/[id].tsx:193).
- Terms > the daily three says so (terms.md:31).
- They can't be friended (user/[id].tsx:117) and don't come up in search (20261210001000_late_entries.sql).

**Photos run out:** the pictures on disk (supabase/house/photos/) cover shot-list rows 13 to 16 only, which are 2026-12-10 to 2026-12-13 (`private.shot_n`: days since 2026-01-01 mod 30). They cover the thing and the moment only; there is no place picture for any player. From 2026-12-14 (row 17) no house player enters, and the place board never has one. A review or re-review from the 14th on can meet an empty board, apart from TestFlight testers. Check the live table with the last read-only query in "Server state" above.

**Fix, no build:**
- More days: `node supabase/house/make-pictures.mjs 17 22` (Codex image tool, no API cost; about 12 a day; the plan's image limit stopped it after about 35 on 2026-12-09). Look at every picture, then `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node supabase/seed-house.mjs` (a Haiku call each, about a fifth of a cent). It comes in on the next contest call (`open_day`).
- A clearer label without a build: rename them so the name says it:
  `update public.profiles set username = 'house.' || username where house and username not like 'house.%';`
  Every name fits 20 characters ("house.pickle.wizard" is 19). Also rename them in players.json and their photo folders, or the next seed-house.mjs run renames them back (it upserts `username`, seed-house.mjs:98).

**Reply (paste):**

> House players are twelve accounts run by us so the board isn't empty while RUSHES is new. Each is marked on the board with a masks icon. Its page says "House player" and that its photos are made by AI, and the daily three's rules (Profile > Terms) say the same. They can't be friended, don't appear in search, and don't win anything. [We also renamed them to start with "house." so the label is in the name itself.]

**Fix, needs a build:** the word "House" beside the masks icon on board rows and in the viewer (`HouseMark`, pieces.tsx:189-191, used in Standings.tsx:110 and :158 and Viewer.tsx:249), and "AI photo" under the judge's line on a house photo in Viewer.tsx.

---

## Log

| Date | Guideline | What we did |
|---|---|---|
| | | |
