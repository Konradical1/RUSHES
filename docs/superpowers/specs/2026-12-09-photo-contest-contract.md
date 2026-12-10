# Photo contest: the build contract

Binding for the eight builders. The design is `2026-12-09-photo-contest-design.md`. If this file and your guess differ, this file wins. Everything is additive: build 7 keeps working.

## 5. Migrations (apply order)

1. `supabase/migrations/20261210000100_shots_place.sql`: SHOTS
2. `supabase/migrations/20261210000200_contest.sql`: DB (its SQL functions read `shots.place`, so 1 goes first)

HOUSE needs no migration: house profiles and pictures come from a seed script (service role), like `seed-test-users.mjs`.

## 1. SQL

Repo conventions throughout: `security definer set search_path = ''`, `me uuid := (select auth.uid())`, `fn.arg`, short `raise exception 'code'`, revoke from `public, anon, authenticated, service_role` then grant.

### 1a. SHOTS migration

```sql
alter table public.shots add column place text, add column place_rule jsonb;  -- Rule shape (lib/shots.ts), never `faces`
update public.shots set place = ..., place_rule = ..., thing = ..., moment = ... where n = ...;  -- all 30 rows; person stays, unused
```

### 1b. DB migration: columns and tables

```sql
alter table public.profiles add column points int not null default 0, add column house boolean not null default false;
alter table public.reports  add column entry_id uuid references public.entries on delete set null;  -- after entries exists

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,                                   -- contest day, America/New_York
  slot smallint not null check (slot between 0 and 2), -- 0 thing, 1 place, 2 moment
  photo_key text not null,                             -- entries/{uid}/{id}.jpg; house: house/{uid}/{n}-{slot}.jpg
  taken_at timestamptz not null,
  swaps smallint not null default 0 check (swaps between 0 and 3),
  status text not null default 'scoring' check (status in ('scoring','scored','refused')),
  refused text check (refused in ('face','unsafe','not_a_photo')),
  fits smallint check (fits between 0 and 10), creative smallint check (creative between 0 and 10),
  funny smallint check (funny between 0 and 10), craft smallint check (craft between 0 and 10),
  ai smallint not null default 0 check (ai between 0 and 400),
  line text check (char_length(line) <= 90),
  stars_sum int not null default 0, stars_n int not null default 0,
  votes smallint generated always as (round(125.0 * (10 + stars_sum - stars_n) / (5 + stars_n))::smallint) stored,
  bonus smallint not null default 0 check (bonus between 0 and 100),   -- the owner's voting bonus
  score smallint generated always as (case when status = 'scored' and hidden_at is null
    then ai + bonus + round(125.0 * (10 + stars_sum - stars_n) / (5 + stars_n))::int else 0 end) stored,
  hidden_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, day, slot)
);
create index entries_day_slot_score on public.entries (day, slot, score desc);

create table public.votes (
  id bigint generated always as identity primary key,
  voter uuid not null references public.profiles on delete cascade,
  day date not null,
  entry_id uuid references public.entries on delete set null,   -- null once that photo was swapped out
  against uuid references public.entries on delete set null,    -- duels: the other photo; null for stars
  stars smallint not null check (stars between 1 and 5),        -- duel: winner row 5, loser row 1
  look_ms int not null check (look_ms >= 0),
  created_at timestamptz not null default now()
);
create unique index votes_once on public.votes (voter, entry_id);
create index votes_day_voter on public.votes (day, voter);

create table public.contest_days (day date primary key, opened_at timestamptz not null default now(), closed_at timestamptz);

create table public.house_photos (            -- the house players' pool, one picture per player per list row per slot
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  n int not null, slot smallint not null check (slot between 0 and 2),
  photo_key text not null,
  fits smallint not null, creative smallint not null, funny smallint not null, craft smallint not null,
  line text not null check (char_length(line) <= 90),
  unique (user_id, n, slot)
);
```

RLS on all four new tables, **no policies**, `revoke all ... from anon, authenticated`, `grant select, insert, update, delete ... to service_role`. Nobody reads `entries`/`votes` directly: `stars_sum` would leak a photo's average. All reads go through the functions below.

`profile_cards`: `create or replace view` with the same columns plus `p.points, p.house` at the end.

### 1c. Private helpers (revoked from everyone; only definer functions call them)

```sql
private.contest_now() returns timestamptz      -- coalesce(nullif(current_setting('rushes.now', true), '')::timestamptz, now()); tests set it
private.contest_day() returns date             -- (contest_now() at time zone 'America/New_York')::date
private.contest_closes(d date) returns timestamptz  -- (d + time '21:00') at time zone 'America/New_York'
private.contest_open() returns boolean         -- contest_now() < contest_closes(contest_day())
private.shot_n(d date) returns int             -- ((d - date '2026-01-01') % c + c) % c, c = count(*) from shots (= lib/shots.ts dayIndex)
private.unlocked(uid uuid, d date) returns boolean  -- uid has an entry on d with status 'scored' and hidden_at null
private.bonus(uid uuid, d date) returns int    -- §1e
private.open_day(d date) returns void          -- insert contest_days(d) on conflict do nothing; if inserted: one entry per house
                                               -- player per slot from house_photos where n = shot_n(d) (status 'scored',
                                               -- parts and line copied, ai computed, taken_at now()); none in the pool: skipped
private.close_day(d date) returns void         -- lock hashtext('contest:close'); no-op if closed_at set or contest_now() < contest_closes(d);
                                               -- update entries set bonus = private.bonus(user_id, d) where day = d;
                                               -- profiles.points += sum(score) per user for d; closed_at = now()
private.settle() returns void                  -- open_day(contest_day()); close_day(d) for every contest_days row with closed_at null
                                               -- and contest_closes(d) <= contest_now(). Called first by every public contest function.
```
`profile_private.dev = true` accounts skip the `closed` and `not_today` checks in `enter` and the `closed` check in votes (Konrad tests in the SF evening, after 21:00 ET). `taken_at` must still be within the last 24 h.

### 1d. Public functions

**`public.enter(slot int, taken_at timestamptz) returns table (entry_id uuid, photo_key text, old_key text, swaps_left int)`**. Grant: authenticated (the media function calls it with the user's token). Checks, in this order:
`not_signed_in`; `no_profile` (no profile, or a house profile); `bad_slot`; `no_consent` (ai_consent_at null); `settle()`; `closed` (not contest_open); `not_today` (NY date of taken_at ≠ contest_day, or taken_at > now()+5 min); lock `hashtext('enter:'||me)`; existing (me, day, slot) with swaps = 3 → `no_swaps`.
Then: delete the old row (its votes keep their rows, `entry_id` goes null: votes start from zero); insert a new row with a new id, `swaps = old.swaps + 1` (0 when new), key `entries/{me}/{id}.jpg`, status `scoring`, `bonus = private.bonus(me, day)`. Rows for one `(me, day, slot)` are capped at 1 + 3 swaps, refused entries included (that caps the judge's cost). `old_key` is null when new. `swaps_left = 3 - swaps`.
**days.shots bits**: `insert into public.days (user_id, day, shots) values (me, private.today(me), 1 << slot) on conflict (user_id, day) do update set shots = days.shots | excluded.shots`. Bits: 1 thing, 2 place, 4 moment. The row's day is the person's **local** day, so `profile_cards.shots_today`, friend rings and the days webhook push keep working. `ponytail:` a West Coast entry made after 21:00 local counts toward the local day; fix with an NY-keyed column if anyone notices. The phone stops writing `days.shots` from the roll (DATA).

**`public.score_entry(entry uuid, fits int, creative int, funny int, craft int, line text, refused text) returns text`**. Grant: service_role only. Only when status = `scoring` (otherwise a no-op that returns the current status). Parts are clamped to 0..10. `line = left(trim(line), 90)`. `refused` must be one of the three or null. Scored: `ai = 14*fits + 12*creative + 6*funny + 8*craft`. Refused: status `refused` and ai 0. Returns the new status.

**`public.shot_words(day date, slot int) returns text`**. Grant: service_role. It returns thing, place or moment of row `shot_n(day)`.

**`public.vote_stars(entry uuid, stars int, look_ms int) returns void`**
**`public.vote_duel(winner uuid, loser uuid, look_ms int) returns void`**. Grant: authenticated. Order: `not_signed_in`; `settle()`; `closed`; `locked` (not unlocked today); `bad_vote` (stars not 1..5, winner = loser, different slots); `not_found` (the entry is not today's, not `scored`, or hidden, or blocked_pair either way); `own`; `voted` (a votes row for (me, entry) exists; for a duel, for either). Lock `hashtext('vote:'||me)`. Stars: one row, then `stars_sum += stars, stars_n += 1`. Duel: two rows (winner 5 against loser, loser 1 against winner), then winner +5/+1 and loser +1/+1. `look_ms` is clamped to 0..600000. Finally `update entries set bonus = private.bonus(me, day) where user_id = me and day = d`.

**`public.next_votes(mode text default 'stars', lim int default 10) returns table (slot smallint, words text, a uuid, b uuid)`**. Grant: authenticated. `settle()`; `closed`; `locked`; lim clamped 1..30. Candidates: today's `scored`, unhidden, not mine, not voted by me, not blocked_pair. Order: friends first (`private.friend_ids(me)`), `stars_n` ascending, `random()`. Stars: `b` null. `'duel'`: same-slot pairs in that order, no entry twice per answer.

**`public.board(slot int default null) returns table (rank int, user_id uuid, username text, color text, score int, entry_id uuid, line text, house boolean, is_me boolean)`**. Grant: authenticated. `settle()`. Today only. `slot` null means overall: the score is the sum of the person's entries' `score`, and `entry_id`/`line` come from their highest-scoring entry. Otherwise it is that slot's entry. Only people with at least one `scored`, unhidden entry are listed. `rank() over (order by score desc)`; ties are listed by earliest `created_at`. Rows of blocked_pair people are left out after ranking. The top 100, then my row if it is not among them. **Locked** (not `private.unlocked(me, today)`): `entry_id` is null on every row except mine. `line` is always given. Avatars: `<Avatar>` uses `user_id`/`color` with the existing `usePhoto`; no column is needed.

**`public.my_day() returns table (day date, slot smallint, entry_id uuid, status text, refused text, fits smallint, creative smallint, funny smallint, craft smallint, ai int, votes int, bonus int, score int, line text, swaps_left int, rank int, hidden boolean)`**. Grant: authenticated. `settle()`. My 0 to 3 rows for today. `rank` is within the slot among scored, unhidden entries; null otherwise.

**`public.entry_keys(ids uuid[]) returns table (id uuid, photo_key text)`**. Grant: authenticated (used by media). At most 100 ids. Own entries always. Others only when `scored`, unhidden, not blocked_pair, and `private.unlocked(me, e.day)`.

**`public.report(...)`**: `drop function public.report(uuid, uuid, uuid, text)`, then
`create function public.report(target_user uuid default null, reel_id uuid default null, comment_id uuid default null, reason text default null, entry_id uuid default null) returns void`. The body is as in 20261209000100, plus: `entry_id` counts as a target, `target_user := coalesce(target_user, the entry's owner)`, and at 3 distinct open reporters `entries.hidden_at = now()`. Re-grant to authenticated. Build 7's 4-argument named call still resolves.

### 1e. The maths (SQL and `lib/contest.ts` must agree)

- `ai = 14 fits + 12 creative + 6 funny + 8 craft` (0..400)
- `votes = round(125 * (10 + sum - n) / (5 + n))` (0..500; 250 with no votes). Duel: the winner gets 5, the loser 1.
- A photo's `avg = (15 + sum) / (5 + n)`.
- Bonus for (voter, day). Only valid votes count: `look_ms >= 800`, and the entry (and for a duel its `against`) still exists. S = stars rows with `against` null. D = duel winner rows.
  - `count = min(|S| + |D|, 20) / 20`; with no valid votes the bonus is 0.
  - `spread = 1` if |S| = 0, else `0.3 + 0.7 * min(stddev_pop(stars), 0.8) / 0.8`.
  - `agreeS = mean |stars - avg|` mapped: ≤ 1.0 → 1, ≥ 2.5 → 0.3, else `1 - 0.7 * (off - 1) / 1.5`.
  - `agreeD` = the share of D where `avg(winner) >= avg(loser)`.
  - `agree = (agreeS * |S| + agreeD * |D|) / (|S| + |D|)`.
  - `bonus = round(100 * count * spread * agree)`, in double precision, multiplied in that order.
- The overall day score = sum of the entry scores. Every entry carries its owner's bonus.

Vectors both sides assert: aiScore(7,6,5,8) = 264. voteScore (0,0) 250, (5,1) 292, (4,4) 139, (20,4) 361. Bonus: 20 stars alternating 1/5 at avg = own stars → 100; 10 threes at avg 3 → 15; 10 duels, 7 agreed → 35; 5 votes at 400 ms → 0; mean off 1.75 → agree 0.65. contestDay(2026-12-10T01:59Z) = 2026-12-09. closesAt 2026-12-09 = 2026-12-10T02:00Z; 2027-07-01 = 2027-07-02T01:00Z.

## 2. Edge functions

### New function `supabase/functions/contest/index.ts`
It uses the judge's SDK, model, client options and `output_config`. `[functions.contest] verify_jwt = false`.

- `POST /contest/score {entry_id}`. Caller: the entry's owner (user token) or the service key. Service client loads the entry; not `scoring` → its current state (200). Signed GET of `photo_key` (missing or > 2 MB → 409 `no_photo`); words from `shot_words(day, slot)`; one Haiku call, schema `{fits, creative, funny, craft: int 0-10, face, unsafe, not_a_photo: bool, line: string}`, prompt per the design (blur hurts craft only when not a choice; hands, backs, shadows, pets pass; line funny and kind, ≤ 90 chars). `refused = face ? 'face' : unsafe ? 'unsafe' : not_a_photo ? 'not_a_photo' : null`; `rpc('score_entry', ...)`; a refusal removes the object.
  → 200 `{status, refused, ai, fits, creative, funny, craft, line}`
  Errors: 401 `not_signed_in`, 400 `bad_entry`, 404 `not_found` (not yours), 409 `no_photo`, 502 `judge_failed` (stop_reason ≠ end_turn or bad JSON; the entry stays `scoring`, so the phone may retry), 500 `server`.
- `POST /contest/house {user_id, n, slot, jpeg}` (base64, ≤ 2.8 M characters). Service key only. Words come from `shots` row n. It scores; refused → 409 `refused`. Otherwise it PUTs to `house/{user_id}/{n}-{slot}.jpg` and upserts `house_photos`. → `{ai, line}`
- The prompt, schema and parse/clamp sit in a pure `contest/verdict.ts` (no imports), tested by `contest/verdict.test.ts` (`node --test`).

### `media/index.ts`
- `POST /media/entry-upload {slot, bytes, taken_at}`. bytes must be 1..2_097_152, else 400 `bad_photo`. It calls `rpc('enter', {slot, taken_at})`. Refusals `not_signed_in, no_profile, bad_slot, no_consent, closed, not_today, no_swaps` → 409 `{error}`. Then it removes `old_key` if there is one and signs a 600 s PUT of image/jpeg to `photo_key`. → `{entry_id, url, headers, swaps_left}`
- `POST /media/entry-urls {entry_ids}` (≤ 100). It calls `rpc('entry_keys', {ids})` and signs 3600 s GETs. → `{[entry_id]: url}`. Ids you may not see are left out.

### Others
- `account/index.ts` adds `entries/${uid}/` to the prefix loop.
- `push/index.ts` report text: `entry_id` → "a photo".
- `config.toml` gets the `contest` entry.

## 3. App TypeScript

### `mobile/src/lib/contest.ts` (pure, no React Native)
```ts
export const CONTEST_TZ = 'America/New_York';
export const CLOSE_HOUR = 21;
export const MAX_SWAPS = 3;
export const LOOK_MS = 800;
export type AiParts = { fits: number; creative: number; funny: number; craft: number };
export function aiScore(p: AiParts): number;
export function voteScore(starsSum: number, n: number): number;
export function photoAvg(starsSum: number, n: number): number;
export type CastVote = { stars: number; lookMs: number; avg: number } | { duel: true; lookMs: number; agreed: boolean };
export function bonus(votes: CastVote[]): number;
export function contestDay(at: number): string;   // YYYY-MM-DD in New York (Intl timeZone)
export function closesAt(day: string): number;    // epoch ms of 21:00 New York that day
export function isOpen(now: number): boolean;
export function timeToClose(now: number): number; // ms, 0 once final
export function takenToday(at: number, now: number): boolean; // contestDay(at) === contestDay(now)
```
Check: `lib/contest.test.ts` with the vectors in §1e.

### `mobile/src/data/contest.ts`
A module store with `useSyncExternalStore`, as in data/shots.ts. Words come from `shotsOn(contestDay(now))` (data/shots.ts).
```ts
export type Slot = 0 | 1 | 2;
export const KINDS = ['a thing', 'a place', 'a moment'] as const;
export type Refusal = 'face' | 'unsafe' | 'not_a_photo';
export type Entry = { id: string; slot: Slot; status: 'scoring' | 'scored' | 'refused'; refused: Refusal | null;
  parts: AiParts | null; ai: number; votes: number; bonus: number; score: number; line: string | null;
  swapsLeft: number; rank: number | null; hidden: boolean; uri: string | null }; // signed link, or the local JPEG just entered / pretend
export type Contest = { day: string; open: boolean; closesAt: number; words: [string, string, string];
  mine: [Entry | null, Entry | null, Entry | null]; unlocked: boolean; total: number; points: number;
  pretend: boolean; loading: boolean; refresh: () => Promise<void> };
export function useContest(): Contest;
export type EnterResult = { ok: true; entry: Entry } | { ok: false; code: string; words: string };
/** `uri`: a 1280 px JPEG file already face-checked by the caller. Uploads, then scores. */
export function enter(slot: Slot, photo: { uri: string; takenAt: number }): Promise<EnterResult>;
export type BoardRow = { rank: number; userId: string; username: string; color: string; score: number;
  entryId: string | null; uri: string | null; line: string | null; house: boolean; isMe: boolean };
export function useBoard(slot: Slot | null): { rows: BoardRow[]; mine: BoardRow | null; locked: boolean; final: boolean; loading: boolean; refresh: () => Promise<void> };
export type VotingStyle = 'stars' | 'duel';
export type VoteCard = { key: string; slot: Slot; words: string; a: { id: string; uri: string | null }; b: { id: string; uri: string | null } | null };
export function useVotes(style: VotingStyle): { card: VoteCard | null; after: VoteCard | null; locked: boolean; closed: boolean;
  empty: boolean; loading: boolean; send: (choice: { stars: 1 | 2 | 3 | 4 | 5 } | { winner: string }, lookMs: number) => Promise<boolean> };
export function useVotingStyle(): [VotingStyle, (s: VotingStyle) => void]; // me.votingStyle, default 'stars'
export function reportEntry(entryId: string, reason: string): Promise<boolean>; // rpc report({entry_id}); hides it here at once
export function codeWords(code: string): string;
```
It refreshes on mount, on return to the front, after enter and votes, and every 5 s while an entry is `scoring` (it calls `/contest/score` again on 502).

`codeWords`: face "no faces in this one, try another." · unsafe "we can't take that one. try another." · not_a_photo "that looks like a screenshot. one you took, please." · not_today "that one's not from today." · no_swaps "three swaps is the limit. this one stays." · closed "today's closed. new three at midnight, New York time." · no_consent "say yes to the AI judge first." · locked "enter one to unlock voting." · voted "you voted on that one." · own "that one's yours." · not_found "that photo's gone." · judge_failed "the judge blinked. try again." · no_photo "the upload didn't finish. try again." · else "that didn't work. try again."

**Pretend data** (`mobile/src/data/contest-dev.ts`, like `devMake` and Studio's `live:false`): on when `DEV_TOOLS && me.devContest`, or the server answers PGRST202 or a 404 `not_found` route. Same shapes: ~12 made-up `pretend.*` players, photos from today's `roll.items` (else null), `enter` scores the local JPEG after 1.2 s from a hash, local votes, `pretend: true`.

### `types.ts` and `store.tsx` (DATA)
- `User` gains `points: number; house: boolean` (toUser: `r.points ?? 0`, `!!r.house`).
- `Me` gains `votingStyle?: VotingStyle` (phone) and `devContest?: boolean` (phone, dev tools).
- Keep the onboardingPage comment at 0..7.
- store.tsx: `AGE_PAGE = 4`; header lines; the new `CONSENT`:
  > "your entries are public: everyone on RUSHES can see and vote on them, and each one goes to Anthropic, whose AI judge scores it. to make your reel, small previews of this week's photos go to Anthropic to find your best moments, and the ones picked go to our server and to the AI services that write and voice it: Anthropic, ElevenLabs and Fish Audio. your clips are deleted once the reel is made."
- data/shots.ts:
  - the slot 1 mapping becomes `{words: r.place ?? r.person, rule: r.place ? r.place_rule : r.person_rule}`;
  - the `days.shots` upsert is removed (the server writes it on enter);
  - `useShotSlots`/`jobShots` stay.

## 4. File ownership (each file belongs to exactly one builder)

**DB**
- `supabase/migrations/20261210000200_contest.sql`
- `supabase/tests/contest.test.mjs`
- `supabase/tests/package.json`, whose script becomes `node --test rls.test.mjs inbox-contract.test.mjs contest.test.mjs ../functions/contest/verdict.test.ts`

Tests cover: enter's checks and vote reset, unlock, vote refusals, queue order, board locking and my row, bonus vectors, close_day once, house open_day, report hiding and the old call, days bits.

**FUNCTIONS**
- `supabase/functions/contest/index.ts`, `contest/verdict.ts`, `contest/verdict.test.ts`
- `supabase/functions/media/index.ts`, `account/index.ts`, `push/index.ts`
- `supabase/config.toml`

**DATA**
- `mobile/src/data/contest.ts`, `contest-dev.ts`
- `mobile/src/lib/contest.ts`, `contest.test.ts`
- `mobile/src/data/types.ts`, `store.tsx`, `shots.ts`

**HOME**
- `mobile/src/components/home/Shots.tsx`, `Roll.tsx`, `DayPage.tsx`
- new `components/home/Scrubber.tsx`, new `components/home/still.ts`
- `mobile/src/components/ReelVideo.tsx` (export `frameAt(uri, seconds, px)`)
- `mobile/modules/photos/index.ts`, `mobile/modules/photos/ios/RushesPhotosModule.swift`
- `mobile/src/app/(tabs)/index.tsx`, `mobile/src/app/(tabs)/camera.tsx`
- new `mobile/src/lib/frames.ts` + test, if it has pure logic

HOME builds `stillOf(item: RollItem, seconds?: number): Promise<{ uri: string; width: number; height: number; faces: number | null }>` (1280 px JPEG: photo via `fetchPhoto`, video via `frameAt`, then manipulate) and the optional module call `faces?(uri: string, minHeight?: number): Promise<number>` (Vision, default 0.04). `faces > 0`: `face` words, no upload; null (old build): the judge checks. Card words: `useContest().words`, not `roll.day`. Camera keeps `filmFor(slot)`; the landed item opens entering. The once-only "entries are public" notice: AsyncStorage `rushes.contest.toldPublic`.

**BOARD**
- `mobile/src/app/(tabs)/board.tsx`
- `mobile/src/components/board/**` (podium, rows, viewer, stars voting, this-or-that)
- `mobile/src/components/home/moderation.ts` (`what` gains `'photo'`; reporting uses `reportEntry`)

Voting and the photo viewer open in place over the Board tab, not as routes. `lookMs` is measured from when the photo is fully shown.

**SHELL**
- `mobile/src/app/(tabs)/_layout.tsx` (a `board` trigger between camera and friends, sf `trophy.fill`, md `leaderboard`, plus the statusBar branch)
- `mobile/src/app/_layout.tsx` (a local push `{type: 'results'}` opens `/board`)
- `mobile/src/app/onboarding.tsx`, `mobile/src/components/onboarding/**`. Pages: 0 problem, 1 the three shots, 2 judge and score, 3 board and voting, 4 age, 5 sign in, 6 username, 7 permissions (photos, notifications, AI consent with `CONSENT`), then Home. The expired-session jump goes to 5. The first-reel step is gone.
- `mobile/src/app/profile.tsx` (points; the Voting style row through `useVotingStyle`; a dev row for `devContest`; PAGES list)
- `mobile/src/app/user/[id].tsx`, `mobile/src/components/friends/pieces.tsx` (NameAndStreak shows points and the house mark; "House player")
- `mobile/src/lib/notify.ts` (the 21:00 text becomes "results are in.", data `{type:'results'}`)
- `mobile/src/app/privacy.tsx`, `terms.tsx`, `docs/legal/privacy.md`, `docs/legal/terms.md`, `mobile/src/lib/legal.test.ts`

**SHOTS**
- `supabase/migrations/20261210000100_shots_place.sql`
- `mobile/src/lib/shots-list.ts`, `shots.ts`, `shots.test.ts`
- `engine/studio/server.mjs`, `engine/studio/shots.html`, `engine/studio/test.mjs`: KINDS `thing/place/moment`; POST takes `{n, thing, place, moment}` and nulls `{kind}_rule` on change.

**HOUSE**
- `supabase/seed-house.mjs`: service role. It makes the auth users, profiles with `house = true` and character usernames matching `^[a-z0-9._]{3,20}$`, then posts each picture to `/contest/house`. Not run in this round.
- `supabase/house/players.json`
- `supabase/house/photos/**`, which is not committed; HOUSE adds it to the root `.gitignore`
- `docs/licensing/assets.md`: rows for the Haiku entry judge and the AI-made house pictures and names

Hand-offs, so no file is shared: SHELL, HOME and BOARD read `User.points`/`house`, `Me.votingStyle`/`devContest`, `CONSENT` and `AGE_PAGE` from DATA's files and never edit them. HOME and BOARD call only the `data/contest.ts` exports above.
