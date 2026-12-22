import { Legal } from '@/components/friends/pieces';

// The same words as docs/legal/terms.md, which is the copy people review: change both together (lib/legal.test.ts checks).
const TEXT = `
# terms of use.

Last updated 22 December 2026.

## the deal

RUSHES gives everyone the same three photos to take each day, scores them on a public board, and turns the photos and videos from your day into a short reel you can share with your friends. By signing in you agree to these terms and to our privacy policy. If you don't agree, please don't use RUSHES.

## who can use it

You must be 13 or older. Give your real birthday, keep to one account, and keep your sign-in to yourself. If you are under the age of adulthood where you live, read these terms with a parent or guardian.

## your content

Your photos, videos, reels and comments stay yours. To run RUSHES you let us store them, send them to the services named in the privacy policy to score your photos and make your reel, and show them to the people you share them with. A photo you enter for the day's three is shown to everyone signed in to RUSHES, who can vote on it; one with a face in it is shown only to you and your friends. A Fourth Shot is shown to the Crew you took it for. That permission ends when you delete them or your account, apart from short-lived backups.

You can unpost a reel so only you see it again, delete a reel, and delete your own comments at any time.

Only upload what you have the right to. If other people are in your photos and videos, make sure they're OK with being in your reel or in a photo you enter. Anyone who is in a photo they can see can take it down from its Report menu.

## the daily three

Every day there are three shots to take, the same for everyone. You can enter one photo for each, and swap each up to three times until 9 pm New York time, when the day's board is final and its points are added to your profile.

- Faces are for friends. A photo with a face in it is shown only to you and your friends, who can vote on it. It still counts on the board, with your name, its points and the judge's line. Photos of people undressed or in swimwear, and photos of babies or small children, can't be entered.
- Only photos you took that day: no screenshots, memes or saved pictures.
- Each photo is scored by an AI judge and by other people's votes. The judge can get things wrong, and its line is meant as a joke, never as an insult.
- Points are just for fun. There are no prizes, and points have no money value.
- Apple is not a sponsor of the daily three and is not involved in it in any way.
- Some players on the board are house players run by RUSHES, marked as such, so the board is never empty. Their photos are made by AI.
- Don't team up, or use more than one account, to push a photo up or down. We may remove votes, photos or points that break these terms.

## Crews

A Crew is a group with its own extra shot each day, the Fourth Shot. Joining one is free. Starting one takes RUSHES Gold.

- Every Crew's name, picture, size and how many of its players played today can be seen by everyone signed in to RUSHES. Anyone can join a public Crew. A private one needs its code.
- The person who starts a Crew is its host. The host picks the Fourth Shots, can remove a player or a photo, can change the code and can close the Crew. Closing it can't be undone.
- Fourth Shots can have faces in them. Everyone in the Crew sees them, so take them only of people who are OK with that.
- If the host's Gold ends, the Crew can only be looked at for seven days, and is then hidden until the host has Gold again.

## RUSHES Gold

RUSHES is free. RUSHES Gold is an optional subscription that adds extras such as hosting a Crew, more Motion Shots, rivals and Incognito. Gold never changes how your photos are scored.

- The app shows the price and how long each period lasts before you buy. You pay through your Apple Account, or through Google Play on Android.
- Gold renews by itself at the end of each period, at the price shown, until you cancel. Cancel at least 24 hours before the period ends, in your Apple Account or Google Play subscriptions. You keep Gold until the time you paid for runs out.
- Deleting RUSHES or your account does not cancel a subscription. Cancel it with Apple or Google.
- Apple and Google handle refunds, under their own rules. You can ask Apple at reportaproblem.apple.com, or Google in Google Play.
- A free trial or a Golden Ticket gives you Gold for the time shown. It ends by itself and never turns into a payment.
- Gold belongs to one RUSHES account and can't be sold or passed on. If we change the price, you'll be told before you pay it, as Apple's and Google's rules ask.

## the rules

There is zero tolerance for objectionable content and abusive users. Don't post, enter, comment or send anything that:

- bullies, harasses, threatens or shames anyone
- is hateful about who someone is, such as their race, religion, gender, sexuality or disability
- is sexual or nude, and never anything sexual involving anyone under 18
- shows or encourages violence, self-harm or dangerous acts
- is illegal, or helps someone break the law
- shares someone's private information or pictures without their OK
- pretends to be someone else, or is spam

We remove content that breaks these rules and ban the accounts that post it. Anything that sexually exploits a child is reported to the authorities.

## report and block

Every reel, comment and profile has Report and Block, and every photo in the daily three, Fourth Shot, Motion Shot and Crew has Report. Blocking someone hides you from each other straight away. You can also delete any comment on your own reels. We look at every report within 24 hours, remove what breaks the rules, and remove the user who posted it.

## made by AI

Your reel is made with AI. With our server, AI writes and voices it from your photos and videos. With words only, AI writes it from a few words your phone wrote about them, and voices it. With your phone, it picks its lines from ones written ahead of time, and AI voices them. It can get things wrong or say something odd, so watch it before you post it: you decide whether your friends see it. The judge's score and line for each photo you enter are made by AI too. AI also checks Fourth Shots and Crew pictures before anyone else sees them, and can get that wrong.

## limits

To keep RUSHES running for everyone there are limits, such as how many reels you can make in a day. On a busy day your reel may be ready the next day instead.

## the app itself

RUSHES is provided as it is. We work to keep it running and your things safe, but we can't promise it will always be available or free of mistakes. As far as the law allows, we aren't responsible for losses that come from using it. Nothing here takes away rights the law gives you that can't be signed away.

We may change or stop parts of RUSHES. If we change these terms in a way that matters, we'll tell you in the app before the change applies.

## ending

You can delete your account at any time in Profile. That deletes your reels, the photos you entered, comments and everything you uploaded. We may suspend or end an account that breaks these terms.

## the App Store

If you got RUSHES from the App Store, these terms are between you and us, not Apple. Apple isn't responsible for RUSHES, its content, its support or any claims about it, and has no duty to maintain it. Apple and its subsidiaries can enforce these terms as third-party beneficiaries.

## law

The laws of the State of Ohio, USA, govern these terms. Disputes are heard in the state or federal courts in Ohio. If the law where you live gives you rights these terms can't take away, you keep them.

## music credits

The style previews use these tracks by Kevin MacLeod (incompetech.com), shortened and faded, under the Creative Commons Attribution 4.0 licence (creativecommons.org/licenses/by/4.0):

- "Vicious"
- "Sneaky Snitch"
- "Scheming Weasel (faster version)"
- "Fluffing a Duck"

## contact

konrad@konradfischer.com
`;

// No header title: the big words are the title (SOC-22).
export default function Terms() {
  return <Legal title="" text={TEXT} />;
}
