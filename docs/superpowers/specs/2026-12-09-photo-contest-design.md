# RUSHES photo contest: design

Konrad's decisions, 2026-12-09. The day's three shots become a scored daily photo contest. The personal reel stays, lower on Home, unchanged.

## Why

People have dry camera rolls and no reason to shoot. A score, a board and people to beat are the reason.

## The day

- Three shots a day, the same for everyone: **a thing, a place, a moment** ("a person" is gone).
- One contest day for everyone, in America/New_York. Entries and votes are taken from 00:00 to 21:00; at 21:00 the board is final and the day's points are added to each profile. (`ponytail:` one time zone; per-region days if the app grows outside the US.)
- Notifications: 9 am "today's three" and 9 pm "results are in", both local notifications. The existing friend pushes stay.

## Entering

- An entry is one **photo** per shot. It comes from today's camera roll, the in-app camera, or **a frame the person picks from one of today's videos**.
- It must be taken today (the asset's creation time, sent by the phone, checked against the contest day on the server). `ponytail:` the server trusts the phone's timestamp.
- **No faces.** The phone checks with Apple Vision before upload (`mobile/modules/photos` already detects faces) and the AI judge checks again. A face gets "no faces in this one, try another". Hands, backs and shadows pass. Pets pass.
- Entering is public: every signed-in user can see and vote on it. The app says so once, before the first entry.
- An entry can be swapped until 21:00. The new photo is scored again and its votes start from zero. At most 3 swaps per shot per day.
- The photo is uploaded at about 1280 px on the long side to R2 through the `media` function.

## Score

Each entry scores **0 to 1,000**; a day is up to **3,000**.

| part | points | how |
|---|---|---|
| AI judge | 0 to 400 | at once, on entering |
| votes | 0 to 500 | grows through the day |
| voting bonus | 0 to 100 | the voter's own bonus, added to each of their entries |

**AI judge** (new edge function, Claude Haiku, same SDK and model as `supabase/functions/judge`): sees the photo and the shot's words, returns `fits`, `creative`, `funny`, `craft` (each 0 to 10; blur counts against craft only when it is not a choice), `face`, `unsafe`, `not_a_photo` (screenshot, meme, saved image) and `line`: one short verdict, funny and kind, never mean, at most 90 characters. `ai = round(400 * (0.35 fits + 0.30 creative + 0.15 funny + 0.20 craft) / 10)`. `face`, `unsafe` or `not_a_photo` refuses the entry. Costs about a fifth of a cent a photo at most; the cap of 3 entries plus 9 swaps a day bounds it.

**Changed 2026-12-13** (Konrad: "too generous", "they're all kind of scoring the same"; measured on 58 real entries, junk scored 96 of 400, weak photos 158, good ones 226): the judge is now four Haiku calls at once. One, worded as above, decides `face`, `unsafe`, `not_a_photo` and writes `line`; its four numbers are not used. Three answer a checklist of yes/no questions (can you tell what it is, how well it fits, five about the idea, five about how it is taken, smile, laugh); code turns each answer into the four parts and averages the three (`look`, `settle` in `functions/contest/verdict.ts`). `ai = round(400 * fits/10 * (1/3 + 2/3 * min(1, (5 creative + 4 craft + 1.5 funny) / 100)))`, so fit multiplies the rest. The votes' five phantom votes sit at the judge's opinion instead of at 3 stars (`entries.head_start` = the photo's `ai`; with no votes a photo has 1.25 x its `ai` vote points, not a flat 250). House players' `ai` is scaled by `settings.house_ai_factor` (0.65 in the migration; 0.57 on the live database since 2026-12-14, because the live house pictures judged higher than the bench's: it puts a typical one at about 149, just above the middle of people's photos). The migration leaves entries judged before it alone; on 2026-12-14 (Konrad: "yes and rescore them") every scored photo then on the database was judged again with the checklist and its points, head start and its owner's lifetime points moved with it. About a seventh of a cent a photo. `supabase/judge-bench/bench.mjs` measures any change to the judge on a fixed set of pictures; run it before and after.

**Votes.** Two modes, both built, switched in Profile ("Voting style") until Konrad picks one:
- *Stars*: one photo full screen; hold and drag up to fill 1 to 5 stars, release to send, next photo.
- *This or that*: two photos of the same shot; tap the better one.

One formula for both: a duel counts as 5 stars for the winner and 1 for the loser. `avg = (5 * 3 + stars_sum) / (5 + n)` (five phantom votes at 3, so one early 5 does not win); `votes = round(500 * (avg - 1) / 4)`.

**Voting bonus**, per voter per day, against farming: only votes looked at for 800 ms or more count; `count = min(valid, 20) / 20`; `spread` is 1 when the voter's stars have a standard deviation of 0.8 or more, falling to 0.3 at 0 (duels: 1); `agree` is 1 when the voter's stars sit within 1.0 of each photo's average on average, falling to 0.3 at 2.5 off (duels: the share that picked the majority's side). `bonus = round(100 * count * spread * agree)`.

**Lifetime**: `profiles.points`, the sum of closed days. Plus the existing day streak. No levels.

## Voting rules

- Anonymous: the voter sees the photo and the shot's words, never whose it is.
- Order: friends' photos first, then everyone else, fewest votes first so every photo gets seen.
- Never your own, never one you voted on, never from someone you blocked.
- **Enter one to unlock**: until a person has an entry today they see ranks, names and scores, but photos come back blank from the server (shown blurred) and voting is refused.
- Nobody ever sees who voted what or a photo's raw star average; only points and rank.
- Report on any photo goes through the existing reports table and moderator push.

## Boards

A new **Board** tab (tabs: Home, Camera, Board, Friends). Four pages to swipe between: Overall (the day's total), and one per shot titled with today's words. Global. Each page: the top three as a podium with their photos, then rows of rank, avatar, name, score and a small thumbnail; tap any row to see the photo large with the judge's line. The person's own row is pinned. A countdown to 9 pm; after it, "final". A Vote button opens voting.

## House players

A handful of **labeled** characters that enter every day so the board is never empty: character names (not human-looking names), a small mark on their board row, "House player" on their profile. Their photos are AI-made with no people in them, scored by the same judge and voted on like anyone's. `profiles.house = true`; they are left out of every user count. Their entries for a day are created on the server when the day is first read.

## App changes

- **Home**: the three cards show the shot, then the entry: the photo, its score counting up, the judge's line, and Swap. Tapping an empty card opens today's roll inside Home (the existing in-place pattern, never a pushed screen); a video opens a frame scrubber. Friends' rings count entries. "Make today's reel" sits below, the existing flow untouched.
- **Board tab and voting screens**, as above.
- **Profile and user page**: points, streak, the house mark, the Voting style switch.
- **Onboarding** (same big-words-and-dot style): the problem, the three shots, the judge and the score, the board and voting, age, sign in, permissions, then Home. The first-reel-from-seven-days step is dropped.
- **Words**: privacy, terms and AI consent say that entries are public to all users and are sent to the AI judge.
- The 30-day shot list gets a `place` for every day and no shot asks for a person (rules in the daily-three taste: two to four words, easy, nothing to go out for, no superlatives, nothing personal).

## Server

One additive migration set; build 7 on TestFlight keeps working (nothing it reads is dropped or renamed; `shots.person` stays, unused). New: `shots.place`/`place_rule`, `profiles.points`, `profiles.house`, `entries`, `votes`, and security-definer functions for entering, voting, the vote queue, the boards and closing a day. RLS on everything; clients write only through the functions. Closing a day is idempotent and happens on the first read after 21:00.

## Not in this round

Levels, friends-only entries, a winners reel, past days' boards, per-region contest days, an App Store submission.

## Testing

Pure scoring maths in `mobile/src/lib` with `node --test`; SQL rules in `supabase/tests`; `npm run typecheck`; then the whole flow by hand in the iPhone 17e simulator with seeded test users.

## Licensing check (docs/licensing)

No third-party music, voices, fonts or characters. New: Claude Haiku scoring entries (commercial API terms, already used; consent words updated), and AI-generated house-player pictures and original character names (our own output, no real person or franchise). Rows added to `docs/licensing/assets.md`.
