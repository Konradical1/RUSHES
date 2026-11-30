# Notes from six reference videos

Watched 2026-11-30 (downloaded, transcribed on this Mac with WhisperX, key frames checked).
Every point each video makes is listed here in our own words, with what it means for RUSHES.
The word-for-word machine transcripts are kept on Konrad's Mac only, in
`docs/video-transcripts-local/` (not in the public repo, since the words belong to the creators).

Status marks: **now** = handled in the first app build (see the design spec), **server** =
applies once there is a backend, **n/a** = RUSHES has nothing like it.

## 1. Things a phone does to your app mid-task

Arshan Adili, Instagram, 22 s. https://www.instagram.com/reel/DgWDUqku3HB/

A list of interruptions to test, each a way a "vibe coded" app breaks:

| What happens | For RUSHES | Status |
|---|---|---|
| A phone call arrives in the middle of checkout | A call while recording a clip: end the clip cleanly, keep what was shot | now |
| The battery dies in the middle of a save | A clip is written to disk before it appears in the strip; a half-written clip is dropped on next launch | now |
| The user switches apps in the middle of an upload | Uploads must resume or restart on return | server |
| The user switches apps to copy a 2FA code | Onboarding and sign-in must survive leaving and coming back | now (onboarding resumes) |
| The screen locks during a video | Reel pauses, resumes where it was | now |
| Face ID fails | No Face ID step planned | n/a |
| Low Power Mode turns on | Animations still finish; nothing depends on background refresh | now |
| An alarm goes off while recording | Same as the call: clip ends, nothing lost | now |
| The user pulls down Control Center | App goes inactive: pause video and recording timer | now |
| A message banner covers a button | Main buttons live at the bottom, banners arrive at the top | now |
| Headphones are plugged in mid-video | Audio route change must not stop or restart the reel | now (check on device) |
| iOS kills the app in the background | Anything worth keeping is saved as it happens, not on exit | now |
| The user returns three days later to the same screen | Countdown and "today" are worked out from the clock each time, never from a stored timer | now |

## 2. Things a bad network does to your app

Arshan Adili, Instagram, 21 s. https://www.instagram.com/reel/DgL723KywMe/

| What happens | For RUSHES | Status |
|---|---|---|
| Wi-Fi hands over to mobile data | Requests retry instead of failing | server |
| The phone is on slow 3G | Feed shows a poster while a reel loads; uploads are small (the plan is about 10 MB of trimmed pieces) | server |
| A hotel Wi-Fi blocks your API | Show "can't reach rushes" with a retry, not an empty screen | server |
| Your API takes 30 seconds to answer | Reel making already takes 20 to 40 s; the wait needs a visible state and a timeout | server |
| Your AI provider goes down | The engine has fallbacks for voices; the app needs a "your reel is late" state | server |
| The same request arrives twice | Making a reel or posting a comment twice must not create two | server |
| The login expires in the middle of a session | Refresh quietly; never dump the user to a login screen mid-clip | server |
| An image never loads | Placeholder colour block and initial, never a blank | now |
| The server returns an error and the app shows nothing | Every failure has words on screen | now (for local failures) |
| A push notification opens something that was deleted | Open Home with "that reel is gone" | server |
| Signal drops right after paying | No payments | n/a |

## 3. Things a careless or hostile user does

Arshan Adili, Instagram, 26 s. https://www.instagram.com/reel/DgGxg_lyVjo/

| What the user does | For RUSHES | Status |
|---|---|---|
| Presses back during checkout | Back during onboarding goes to the previous page and keeps answers | now |
| Puts an emoji in the username | Usernames: letters, numbers, dot, underscore; 3 to 20 characters | now |
| Pastes a 5,000 word bio | Comments capped at 300 characters; long text never breaks layout | now |
| Turns on airplane mode mid-upload | Upload waits and resumes | server |
| Rotates the phone | Portrait only | now |
| Sets the text size to huge | Every screen works at the largest Dynamic Type size | now |
| Switches to dark mode | Light and dark are both designed | now |
| Taps "sign up" twice | Main buttons cannot fire twice | now |
| Leaves the email blank | No email field; the username cannot be blank | now |
| Uses a single space as the password | No passwords (Sign in with Apple later); spaces-only username rejected | now |
| Opens it on the folding iPhone | Layout uses the real window size, not a fixed phone size | now (not tested on a fold) |
| Denies every permission | Camera, microphone, photos, notifications each have a denied state with "Open Settings" | now |
| Signs in with Apple and hides their email | Never require a real email | server |
| Quits halfway through onboarding | Resumes on the same page | now |
| Changes the time zone | Premiere is 9 pm local, recomputed from the clock | now |
| Switches the phone to Arabic | Right-to-left layout: not handled yet | later |
| Is on slow data | Same as video 2 | server |
| Deletes the account and signs up again | Deletion must really remove everything; the username frees up | server |
| Logs in on two phones | Both stay signed in; clips made on one show on the other after sync | server |

## 4. Ten ways an app gets sued or exploited

Charles Liu, Instagram, 47 s. https://www.instagram.com/reel/DgVP0RFyEhS/

Each item comes with a dollar figure from a real case shown on screen. The figures are his
examples and were not checked.

| Risk he names | Figure he gives | For RUSHES | Status |
|---|---|---|---|
| No privacy policy | $2,500 per download | Write one before TestFlight; link it in sign-up and Profile | before TestFlight |
| An API key left in the app's front end | $15,400 bill | The app holds no keys; the server does | now (rule) |
| Sending texts without consent | $500 per text | RUSHES sends no SMS; invites are sent by the user from their own share sheet | now |
| Skipping row-level security in the database | up to $799 per user | Turn it on for every table from day one, as LifeSync does | server |
| Collecting data from children under 13 without a parent's consent | $150,000 | Age is asked before anything is read from the phone; under 13 stops there and nothing is saved | now |
| Login codes by SMS with no rate limit (fake-text fraud) | $60 million a year | No SMS codes; Sign in with Apple | server |
| Loading Google Fonts from Google's servers (EU privacy) | 100 euros per visitor | Fonts are bundled in the app | now |
| A free static site with no spending limit | $104,500 bill | Spending caps on hosting and on the AI keys | server |
| Scanning faces without consent (Illinois) | $5,000 per person | No face recognition; clip notes never identify who a person is | now (engine rule) |
| A chatbot that made up a refund policy | $812 | No chatbot; reel captions must only state what the notes are sure of | now (engine rule) |

He offers an audit "skill" for an AI coding tool to anyone who comments. We did not fetch it.

## 5. Put sign-up after onboarding

Chris Raroque, TikTok, 40 s, "mistake 5 of 10". https://www.tiktok.com/t/ZTPwRF2yM/

- He launched with the sign-up screen before onboarding, the way he had always done it.
- Someone told him to swap them. He checked other apps and found they nearly all run the
  onboarding first and ask for the account at the end.
- After swapping, his sign-up conversion rose by 40 percent.
- His explanation: once someone has put effort into onboarding, creating an account feels
  small next to what they have already done.
- He now always puts sign-up last. (Next in his series: analytics.)

For RUSHES: **now**. The account page moved from page 4 to the last page, after the user has
watched their first reel. Only the age question stays early, because of video 4.

## 6. Use real app screens as design references

nels_ysng, TikTok, 41 s, "day 1" of a series on UI tools. https://www.tiktok.com/t/ZPN9TmBwM/

- He is designing the onboarding of his second mobile app.
- He uses Mobbin, a large library of screenshots from real web and mobile apps, connected to
  Claude or Codex through an MCP so the agent can look at the screens itself.
- The point: the agent copies patterns from real navigation, cards, onboarding and paywalls
  instead of inventing a random interface.
- The use he likes most is research: ask the agent to study the onboarding flows of
  high-converting apps in his category and report what they do well, then build that.
- He offers a guide to anyone who comments "app". We did not fetch it.

For RUSHES: **not yet**. Mobbin is a paid service and is not connected to this Mac's Claude.
Worth connecting before the next design round and running exactly that research on BeReal,
Locket, TikTok and Snapchat onboarding.
