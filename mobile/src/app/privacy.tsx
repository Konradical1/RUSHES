import { Legal } from '@/components/friends/pieces';

// The same words as docs/legal/privacy.md, which is the copy people review: change both together (lib/legal.test.ts checks).
const TEXT = `
# privacy policy.

Last updated 22 December 2026.

## the short version

RUSHES gives everyone the same three photos to take each day and turns the photos and videos from your day into a short reel for you and your friends. A photo you enter for one of the day's three is public: everyone signed in to RUSHES can see it and vote on it, and it goes to Anthropic's AI judge, which scores it. A photo with a face in it is seen only by you and your friends; your name, its points and the judge's line still show on the board. You choose where your reel is made, in three ways:

- Our server: after you agree, small previews of this week's photos and videos go to Anthropic's AI to find your best moments. To make your reel, the photos and videos in it leave your phone, are made into a reel on our servers with the help of a few AI services, and are deleted once the reel is made, unless you choose to share them with us to help make RUSHES better.
- Words only: the photos and videos in your reel stay on your phone. After you agree, your phone writes a few words about each one: what it shows, any words in it, what is said in it, and when and roughly where it was taken. Those words go to our server and to Anthropic's AI, which writes the story, and are deleted once your reel is saved, when your phone stops waiting, or within a day. Your phone makes the reel.
- Your phone: your phone makes the whole reel. Only the words your reel says leave it, through our server to the voice service.

Whichever way, a photo you enter for the day's three is uploaded, and when you post a reel, the finished reel is uploaded so your friends can watch it. There are no ads and no tracking. You can delete your account and everything in it from the app at any time.

## who we are

RUSHES is a small independent app. "We" means the people who run it. You can reach us at konrad@konradfischer.com.

## what we collect

- Your account: the email address and name that Sign in with Apple or Google gives us. With Apple you can hide your email, and then we get a relay address from Apple instead.
- Your username, your profile photo if you add one, the colour the app picks for you, and your time zone.
- Your birthday, to check that you are 13 or older. Nobody else sees it.
- With our server, small previews of this week's photos and videos. The app looks through the week on your phone to find your best moments and, after you agree, sends small previews to Anthropic to help pick them. We don't keep the previews. With words only or your phone, your phone picks them on its own and sends no previews.
- With our server, the photos and videos in your reel. They are uploaded only when you make your reel, and only the ones you leave in.
- With words only, the words your phone writes about each photo and video in your reel: what it shows, any words in it, what is said in it, and when and roughly where it was taken. Never the photos or videos themselves.
- With words only or your phone, the words your reel says, to be voiced, and how much voice your reels used each day, to keep within our limits. A line can quote something said in a clip or written in a screenshot.
- The photos you enter for the day's three, about 1280 pixels on the long side, with when each was taken, which shot it is for, how many times you swapped it, the judge's score and the line it wrote. For Daily Replay, we also keep a short note about the photo and, when available, the spot it points to. Only you can see this note in the app. The judge also notes whether a face can be seen in the photo, which decides who sees it. Nobody is identified from it.
- Your votes on other people's photos, and how long each photo was on your screen before you voted, so quick taps count less.
- Your score and rank on each day's board, and your points.
- If you use Crews: the Crews you are in or host, a Crew's name, picture and Fourth Shots, the photos you add for them, and your likes on other players' Fourth Shots.
- If you make a Motion Shot, the short silent clip and the still you picked from it.
- If you use RUSHES Gold: your challenges and Golden Tickets, whether Incognito is on, which plan you have and when it ends. Apple or Google takes the payment. We never see your card.
- Your reels, and whether you posted them. A reel made on your phone stays on it until you post it: its title, length and style are saved to your account when it is made, and posting uploads the finished reel and its cover picture.
- The comments and likes you leave, your friends and friend requests, the people you block and the reports you send.
- Which of your friends' reels you watch. When you watch one for 2 seconds, we note it, so that friend can see you watched it.
- How many photos and videos you have today, so your friends can see who is filming.
- The style you pick, and when you accepted these terms and agreed to send your photos, or words about them, to the AI services below.
- The feedback you send about your reels: how you rated one, the quick answers you tapped, what you wrote, and the notes you pin to a moment of a reel.
- If you allow notifications, a code from Apple (on an iPhone) or Google (on an Android phone) that lets us send them to your phone, and when you nudge a friend.
- If you turn on "share these clips to help make RUSHES better" when you make a reel, that day's photos and videos and when they were taken.

Photos and videos can have the place they were taken saved inside them. Our own server, or your phone when the reel is made there, reads it only to tell your places apart, as rough labels like "place B, about 3 miles from place A", and the exact place is never sent to the AI services. We don't collect your location separately, and anything saved inside a photo or video is deleted with it. What is said in your videos is turned into text on our own server, or on your phone when the reel is made there, so your reel can use it. We don't collect your contacts or anything from other apps. The app has no ads, no analytics of our own and no tracking, and we never sell your information.

## where it goes

We use a few other companies to run RUSHES. Each gets only what it needs, and each is bound by its terms with us to protect it.

- Supabase runs our accounts and database: your account, profile, friends, the details of your reels and entries, comments, likes, votes, points, blocks and reports.
- Cloudflare R2 stores your profile photo, the photos you enter, Fourth Shots, Crew pictures and Motion Shots, the photos and videos you upload and the reels made from them, and the reels made on your phone that you post.
- When you pick our server, our own server makes the reel: it downloads your uploads, makes the reel, uploads it and deletes its copies. With words only, it passes your phone's words to Anthropic and keeps the story until your reel is saved. With words only or your phone, it passes the words your reel says to Fish Audio.
- Anthropic gets each photo you enter and the words of its shot, so its AI judge can score it, write a line for the board and give you a private photo note for Daily Replay. It also gets each Fourth Shot and Crew picture, to check it is safe to show. It never gets the clip of a Motion Shot, only its still. With our server, it also gets the small previews of your week, to pick your best moments, and for your reel it gets still frames from the photos and videos in it, the text of what is said in them and the rough place labels, to write the words of your reel. With words only, it gets only the words your phone wrote, to write the story. With your phone, it gets nothing for your reel.
- ElevenLabs and Fish Audio get the text your reel says, to turn it into a voice. A reel made on your phone is voiced by Fish Audio only. They don't get your photos or videos.
- Apple delivers notifications to iPhones, and Google's Firebase Cloud Messaging to Android phones: a friend's nudge, a friend request, a comment on your reel with its first words, a challenge, news from your Crew with its Fourth Shot, and word that your reel is ready or couldn't be made. They get the notification's words, not your photos or videos.
- RevenueCat keeps track of Gold subscriptions for us. When you open the Gold offer it gets a random account number, not your name or email, basic details about your phone and app version, and what Apple or Google says you bought.
- On an Android phone, Google's ML Kit finds faces in your photos on the phone itself, and your photos never leave it for that. ML Kit sends Google anonymous data about how it runs (diagnostics and usage), not your photos.
- Apple and Google handle signing in. If you use Sign in with Apple, we keep a token from Apple so we can end that sign-in when you delete your account.

Before your photos, or words about them, go to Anthropic, the app asks you to agree. If you don't, none are sent, you can't enter photos and no reel is made that way. Your phone asks nothing for your reel, because only the words your reel says go out, to be voiced. You can turn off Photos to AI (Words to AI with words only) in Profile at any time, and no more photos or words about them go to Anthropic until you agree again.

## who can see what

- Anyone signed in to RUSHES can find your username, colour, streak and points, unless one of you has blocked the other.
- Anyone signed in to RUSHES can see the photos you enter, vote on them, and see your score, rank and the judge's line on the day's board, with your username, unless one of you has blocked the other. A photo with a face in it is the exception: only you and your friends see it and vote on it, and everyone else sees your score, rank and the judge's line without the photo. When people vote, they don't see whose photo it is.
- Everyone signed in to RUSHES can see a Crew's name and picture, whether it is public or private, how many players it has and how many played today. Only its players see who they are, their points and their Fourth Shots. A Fourth Shot is seen on the day it was taken.
- A Motion Shot is seen by your friends, on the day you took it, once they have voted on its photo.
- With Incognito on, the World board shows your photo, score and rank without your username, picture or a link to your profile. Your friends' stories, your Crews and your profile still show you.
- Nobody sees who voted on what. People see only the points and the rank a photo got.
- Your profile photo is seen by you, your friends and people you have a friend request with.
- Only your friends see the reels you post, the comments and likes on them, and how many photos and videos you have today.
- A reel you haven't posted, or have unposted, is seen only by you.
- A comment you leave on a friend's reel is seen by everyone who can see that reel, until you or the reel's owner delete it, or the owner blocks you.
- When you watch a friend's reel for 2 seconds, that friend can see that you watched it.
- The feedback you send about your reels, and any photos and videos you share with us, are seen only by you and by us. Your friends never see them.

## how long we keep it

- The small previews used to pick your best moments are not kept by us.
- The photos you enter are kept with the day's board until you delete your account. A photo you swap out, or one the judge turns down, is deleted straight away.
- Fourth Shots, Crew pictures and Motion Shots are kept until you delete your account, though nobody sees a Fourth Shot or a Motion Shot after its day. One that fails the safety check is never shown, and its photo is deleted.
- The photos and videos you upload for a reel are deleted once the reel is made. Written notes on what they show and what is said in them are kept on our own server for up to a day, so making the reel again does not study them twice, and are then deleted.
- With words only, the words your phone wrote are deleted once the story is written or your phone stops waiting for it, and the story once your reel is saved, or after a day if it never is.
- A reel made on your phone is kept on your phone until you delete it or your account.
- If you turn on sharing for a reel, that day's photos and videos are kept to improve RUSHES until you stop sharing or delete your account. You can stop sharing from the reel's notes at any time, and they are deleted.
- Feedback you send is kept until you delete it or your account.
- Your reels are kept until you delete them or your account. Deleting a reel deletes its comments, its likes and the list of who watched it too.
- Your comments are kept until you delete them or your account.
- Apple, Google and RevenueCat keep their own records of what you bought, as the law and their policies ask, also after you delete your account.
- Everything else is kept while you have an account.
- Our providers may keep what they get, and short technical logs such as IP addresses, for a limited time to run and protect their service. Copies in their routine backups expire on their own schedule.

## deleting your account

In the app, go to Profile, then Delete account. It deletes your account, profile, profile photo, reels, the photos you entered, your votes, comments, likes, friends and everything you uploaded, and the reels kept on that phone, and ends Sign in with Apple for RUSHES. It also closes the Crews you host. It can't be undone, and it does not cancel a Gold subscription: cancel that with Apple or Google. You can also ask us at konrad@konradfischer.com.

## age

RUSHES is for people 13 and older. If you are under 13, please don't use it. If we learn that someone under 13 has an account, we delete it. A parent who thinks their child under 13 has an account can write to konrad@konradfischer.com.

## your choices and rights

You can change your style, where your reels are made and notifications in Profile, turn off Photos to AI, swap a photo you entered until the day's board is final, unpost or delete your reels, delete your comments, block anyone, and delete your account at any time. You can ask us for a copy of your information, or to correct or delete it, by writing to konrad@konradfischer.com. Depending on where you live, laws like the GDPR or the California Consumer Privacy Act may give you more rights, and you can complain to your local data protection authority.

## security

Everything travels encrypted. Access rules in our database let people see only what is theirs or what was shared with them, and links to photos and reels stop working after an hour. No system is perfectly safe, so please tell us at konrad@konradfischer.com if you find a problem.

## changes

If we change this policy in a way that matters, we'll tell you in the app before the change applies.

## contact

konrad@konradfischer.com
`;

// No header title: the big words are the title (SOC-22).
export default function Privacy() {
  return <Legal title="" text={TEXT} />;
}
