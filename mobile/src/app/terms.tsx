import { Legal } from '@/components/friends/pieces';

// The same words as docs/legal/terms.md, which is the copy people review: change both together (lib/legal.test.ts checks).
const TEXT = `
# terms of use.

Last updated 9 December 2026.

## the deal

RUSHES turns the photos and videos from your day into a short reel you can share with your friends. By signing in you agree to these terms and to our privacy policy. If you don't agree, please don't use RUSHES.

## who can use it

You must be 13 or older. Give your real birthday, keep to one account, and keep your sign-in to yourself. If you are under the age of adulthood where you live, read these terms with a parent or guardian.

## your content

Your photos, videos, reels and comments stay yours. To run RUSHES you let us store them, send them to the services named in the privacy policy to make your reel, and show them to the people you share them with. That permission ends when you delete them or your account, apart from short-lived backups.

You can unpost a reel so only you see it again, delete a reel, and delete your own comments at any time.

Only upload what you have the right to. If other people are in your photos and videos, make sure they're OK with being in your reel.

## the rules

There is zero tolerance for objectionable content and abusive users. Don't post, comment or send anything that:

- bullies, harasses, threatens or shames anyone
- is hateful about who someone is, such as their race, religion, gender, sexuality or disability
- is sexual or nude, and never anything sexual involving anyone under 18
- shows or encourages violence, self-harm or dangerous acts
- is illegal, or helps someone break the law
- shares someone's private information or pictures without their OK
- pretends to be someone else, or is spam

We remove content that breaks these rules and ban the accounts that post it. Anything that sexually exploits a child is reported to the authorities.

## report and block

Every reel, comment and profile has Report and Block. Blocking someone hides you from each other straight away. You can also delete any comment on your own reels. We look at every report within 24 hours, remove what breaks the rules, and remove the user who posted it.

## reels made by AI

Your reel is made with AI. With best, AI writes and voices it from your photos and videos. With words only, AI writes it from a few words your phone wrote about them, and voices it. On phone, your phone picks its lines from ones written ahead of time, and AI voices them. It can get things wrong or say something odd, so watch it before you post it: you decide whether your friends see it.

## limits

To keep RUSHES running for everyone there are limits, such as how many reels you can make in a day. On a busy day your reel may be ready the next day instead.

## the app itself

RUSHES is provided as it is. We work to keep it running and your things safe, but we can't promise it will always be available or free of mistakes. As far as the law allows, we aren't responsible for losses that come from using it. Nothing here takes away rights the law gives you that can't be signed away.

We may change or stop parts of RUSHES. If we change these terms in a way that matters, we'll tell you in the app before the change applies.

## ending

You can delete your account at any time in Profile. That deletes your reels, comments and everything you uploaded. We may suspend or end an account that breaks these terms.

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
