import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { AppleAuthenticationButton, AppleAuthenticationButtonStyle, AppleAuthenticationButtonType } from 'expo-apple-authentication';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, ScrollView, Share, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Glow, Grain } from '@/components/film';
import { invite, RelationAction, SearchField, useSearch } from '@/components/friends/pieces';
import { Channels } from '@/components/onboarding/Channels';
import { Buzz, Credit, Opening, Rating, Stage } from '@/components/onboarding/Pictures';
import { FirstReel } from '@/components/onboarding/FirstReel';
import { Making, Picks, Roll, Wall } from '@/components/onboarding/Roll';
import { WayPicture, WAYS } from '@/components/onboarding/Way';
import { Avatar, BigWords, Button, Press, Text, type Mascot } from '@/components/ui';
import { previews } from '@/data/previews';
import { CONSENT, consented, consentFor, useReels, useStore, yes, type Relation } from '@/data/store';
import type { Job, RollItem, Style, User, Way } from '@/data/types';
import { success } from '@/lib/feedback';
import { capital, whyNot } from '@/lib/localreel';
import { askNotifications } from '@/lib/notify';
import { STAGE_FLOOR, words as said } from '@/lib/pace';
import { DAY_ITEMS, isoDate, isUnder13, MAX_ITEMS, usernameProblem } from '@/lib/rules';
import { configured } from '@/lib/supabase';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, fonts, motion, radius, space, statusBar, type, useTheme } from '@/theme';

const STEPS = 8;
const HEADER = 44; // the row with the progress bar and the back button
const DEFAULT_BIRTHDAY = new Date(2010, 5, 15);
const SNAP = motion.snap;
const CHECK_MS = 300; // the username check waits for a pause in typing
const CUT_MS = 300; // a page's main button ignores a tap this soon after the cut (a double tap's second, meant for the page before)
const UNDO_MS = 4000; // how long Undo stays after a pick is left out

// What the Dell does next, from the stage it last reported (engine/worker/lib.mjs).
const NEXT: Record<string, string> = {
  download: 'looking through your photos.',
  ingest: 'looking through your photos.',
  describe: 'writing the story.',
  story: 'adding the sound.',
  voice: 'putting it together.',
  cut: 'finishing the video.',
  render: 'almost there.',
  upload: 'almost there.',
};

const PUSH_ASK = "want a nudge to film each day, and one at 9 when your reel's ready?";

/** The making of the first reel, in plain words. One made on the phone says what it is doing now, as the making screen does. */
function progress(job: Job | null): string {
  if (job?.local) return `${said(job.status === 'uploading' ? 'sending' : (STAGE_FLOOR[job.stage ?? ''] ?? 'looking'), job)} keep RUSHES open.`;
  if (!job || job.status === 'uploading') return job?.total ? `sending ${job.sent} of ${job.total}.` : 'getting your photos ready.';
  if (job.status === 'queued') return 'waiting its turn. this takes a few minutes.';
  return NEXT[job.stage ?? ''] ?? 'making your reel.';
}

/**
 * Eight pages on one screen: what RUSHES is, age, sign in, username, the last 7 days, style, consent and the first
 * reel being made, then the reel and friends. A page change is a cut: the new page is simply there and its button can
 * be pressed from the first frame; only its picture lands. The first page (Opening) is where the launch animation
 * lands the wordmark. The orange dot is the logo's, the full stop of the big words, the caret of the name field and
 * the mascot: it hops and buzzes. Where the user is lives in me.onboardingPage, so a relaunch comes back to
 * the same page; the effects below move a signed-out user back to sign in and a returning one (who already has a
 * profile) to Home.
 */
export default function Onboarding() {
  const store = useStore();
  const { me, setMe, session, error, clearError, roll, genres } = store;
  // A make that had failed or been stopped before this screen opened (a relaunch, a replay) is not this visit's.
  const [stale] = useState(() => (store.job?.status === 'failed' || store.job?.status === 'canceled' ? store.job : null));
  const job = store.job === stale ? null : store.job;
  const reels = useReels();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // Set up before, then signed out by the server (the session ran out): straight back to signing in, saying why.
  const [expired] = useState(!session && !!me.username);
  const [page, setPage] = useState(expired ? 2 : me.onboardingPage);
  const [birthday, setBirthday] = useState(() => (me.birthday ? new Date(`${me.birthday}T12:00`) : DEFAULT_BIRTHDAY));
  // "That's me" waits until the wheels have been turned, so a double tap on "Get started" cannot answer with the default.
  const [answered, setAnswered] = useState(me.birthday !== null);
  const [email, setEmail] = useState(''); // the dev sign-in
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [free, setFree] = useState<boolean | null | 'checking'>(); // the username check; undefined while there is nothing to check
  const [liked, setLiked] = useState<Style[]>(me.likedStyles);
  const [way, setWay] = useState<Way>(me.way ?? 'server'); // page 7: the way shown, saved by "Use this"
  const [why, setWhy] = useState(false); // page 7: "Not now" was pressed once
  const [asked, setAsked] = useState<boolean | null>(null); // notifications were answered (on this phone, ever); null until known
  const kept = !!me.firstSeen; // page 8: the reel was watched, or skipped (saved, so a relaunch shows the friends page)
  const [signingIn, setSigningIn] = useState(false);
  const [undo, setUndo] = useState<RollItem[] | null>(null); // page 7: the picks as they were before the last leave-out
  const cutAt = useRef(0);
  const [reelOn, setReelOn] = useState(false);
  const busy = useRef(false); // a sign in is running
  const creating = useRef(false); // createProfile is running: the username that turns up is new, not a returning user's

  const locked = me.under13Lock;
  const opening = page === 0 && !locked; // page 1 is the whole screen: <Opening>
  const canRead = roll.access === 'all' || roll.access === 'limited';
  const first = reels.find((r) => r.userId === me.id && r.kind === 'first');
  // Without photos there is nothing to agree to yet: 'empty' says how to let rushes see them.
  // Where it's made comes first: what there is to agree to depends on it (on phone asks nothing). A saved way this
  // phone can't make reels by is asked again, never made best instead.
  const consent =
    (!me.way || !!whyNot(me.way)) && !job ? 'way'
    : !consented(me, me.way ?? 'server') && canRead ? (why ? 'why' : 'ask')
    : job?.status === 'failed' || job?.status === 'canceled' ? 'failed'
    : job ? 'making'
    : canRead && (roll.weekCount || roll.first?.length) ? 'ready' : 'empty';
  const showReel = !kept && (!!first || job?.status === 'done');
  const canBack = !locked && (page === 1 || page === 2 || page === 5 || (page === 6 && !job));
  const id = locked ? 'locked' : `${page}${page === 6 ? consent : page === 7 ? `${showReel}${asked}` : ''}`;
  // Page 8 asks for notifications first when nothing has yet (a first reel that was skipped never asked).
  const askPush = page === 7 && !showReel && asked === false;
  // The glow is for the welcome, the styles' own tint and the making; not behind a list (the picks, friends) or a failure.
  const glow = !(page === 5 && genres.length) && !(page === 6 && (consent === 'failed' || (consent === 'ready' && roll.first)))
    && !(page === 7 && !showReel && !askPush);

  const go = (next: number) => {
    clearError();
    setPage(next);
    setMe({ onboardingPage: next });
  };
  // From the consent and the picks, back is the way picker again.
  const back = () => (page === 6 && me.way ? setMe({ way: undefined }) : go(page - 1));
  const finish = () => {
    Keyboard.dismiss();
    success();
    setMe({ onboarded: true, onboardingPage: 0, replay: false, firstSeen: false });
  };
  const keep = () => setMe({ firstSeen: true });
  // A quick double tap lands its second tap on the next page's main button, in the same place: those ignore it.
  const settled = (press: () => void) => () => {
    if (Date.now() - cutAt.current > CUT_MS) press();
  };

  useEffect(() => {
    cutAt.current = Date.now();
  }, [id]);

  useEffect(() => {
    Notifications.getPermissionsAsync().then(
      (p) => setAsked(p.status !== Notifications.PermissionStatus.UNDETERMINED),
      () => setAsked(true),
    );
  }, []);

  useEffect(() => {
    if (!undo) return;
    const gone = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(gone);
  }, [undo]);

  // Signed out (or the session ran out) part way: back to signing in. Signed in on that page: on to the username.
  useEffect(() => {
    if (locked) return;
    if (!session && page > 2) go(2);
    else if (session && page === 2) go(3);
  }, [session, page, locked]);

  // A returning user: their profile turned up after signing in, so there is nothing left to set up.
  useEffect(() => {
    // A dev replay (profile's dev tools) has a profile too: step past the username page instead.
    if (page === 3 && store.hasProfile && !creating.current) me.replay ? go(4) : finish();
  }, [page, store.hasProfile]);

  // The styles load with the rest after signing in; ask for them on their own if they are not here (that load failed).
  useEffect(() => {
    if (page === 5 && !genres.length) store.loadGenres();
  }, [page]);

  // The first reel is done: show it. Also when it was made while the app was closed (opened again, or from its push):
  // no job is followed then, but the reel is there.
  useEffect(() => {
    if (page === 6 && (job?.status === 'done' || (!job && !!first && !me.replay))) go(7);
  }, [page, job?.status, !!first]);

  // The username check, once typing pauses.
  useEffect(() => {
    if (name.length < 3 || usernameProblem(name)) return setFree(undefined);
    setFree('checking');
    let live = true;
    const wait = setTimeout(() => {
      store.usernameAvailable(name).then(
        (ok) => live && setFree(ok),
        () => live && setFree(null),
      );
    }, CHECK_MS);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [name]);

  const confirmAge = () => {
    if (isUnder13(birthday, new Date())) {
      setMe({ birthday: null, under13Lock: true }); // an earlier, older answer must not survive either
    } else {
      setMe({ birthday: isoDate(birthday) });
      go(2);
    }
  };

  /** The page effect moves on once the session arrives; a cancel or a failure (its words in `error`) stays here. */
  const signIn = async (how: () => Promise<boolean>) => {
    if (busy.current) return;
    busy.current = true;
    setSigningIn(true);
    await how().finally(() => {
      busy.current = false;
      setSigningIn(false);
    });
  };

  const nameOk = name.length >= 3 && !usernameProblem(name) && free !== false && free !== 'checking';
  const saveName = async () => {
    if (!nameOk || creating.current) return;
    Keyboard.dismiss();
    creating.current = true;
    if (await store.createProfile(name)) {
      success();
      go(4);
    } else setFree(undefined); // the banner says why: the line must not still say it's free
    creating.current = false;
  };

  const toggleStyle = (style: Style) => {
    const next = liked.includes(style) ? liked.filter((x) => x !== style) : [...liked, style];
    setLiked(next);
    setMe({ likedStyles: next });
  };

  // Saved, the page turns to the picks (roll.first, once the week is looked at) to review before "Make my reel".
  const agree = () => setMe(yes(me.way));

  const allowNotifications = async () => {
    await askNotifications().catch(() => false);
    setAsked(true);
  };

  const skipWait = () => {
    keep(); // the reel turns up on Home when it is done
    go(7);
  };

  const leaveOut = (item: string) => {
    setUndo(roll.first);
    roll.leaveOutOfFirst(item);
  };

  // ---------- each page: its words and its picture ----------

  const body = (() => {
    if (locked) {
      return (
        <>
          <Words words={['come back', 'at 13.']} line="rushes is for 13 and up. nothing was saved." />
          <Stage>{(w, h) => <Rating w={w} h={h} strip={['Your age', 'under 13']} />}</Stage>
        </>
      );
    }
    switch (page) {
      case 1:
        return (
          <>
            {/* Neutral: no age limit and no age shown before the answer (the lock page says it after). */}
            <Words words={['how old', 'are you.']} line="turn the wheels to your birthday. nobody else sees it." />
            <View style={s.centre}>
              <Host matchContents={{ vertical: true }} alignment="top" colorScheme={isDark ? 'dark' : 'light'} style={s.wheels}>
                <DatePicker
                  title="Birthday"
                  selection={birthday}
                  range={{ start: new Date(1900, 0, 1), end: new Date() }}
                  displayedComponents={['date']}
                  onDateChange={(d) => {
                    setBirthday(d);
                    setAnswered(true);
                  }}
                  modifiers={[datePickerStyle('wheel'), labelsHidden()]}
                />
              </Host>
            </View>
          </>
        );
      case 2:
        return (
          <>
            <Words
              words={['make it', 'yours.']}
              line={signingIn ? 'signing in.' : expired ? 'you were signed out. sign in again.' : 'sign in, so your reels and your friends stay with you.'}
            />
            <Stage>
              {(w, h) => (
                <View style={s.centre}>
                  <Credit name={me.username} height={Math.min(h * 0.9, 320)} source={previews.nature.poster} />
                </View>
              )}
            </Stage>
          </>
        );
      case 3:
        // Signed in: is there a profile already? A returning user moves on from here, so no field (and keyboard) yet.
        if (store.hasProfile === null && !creating.current) return <Words words={['one', 'moment.']} line="" mascot="hop" />;
        return (
          <View style={s.namePage}>
            <View style={s.nameRow}>
              <Credit name={name} height={Math.round(Math.min(250, height * (height < 700 ? 0.2 : 0.24)))} source={previews.nature.poster} />
              <View style={s.nameWords}>
                <BigWords words={['pick a', 'username.']} variant="displaySmall" style={s.column} />
                <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.3}>this is how friends find you.</Text>
              </View>
            </View>
            <TextInput
              value={name}
              onChangeText={(t) => setName(t.toLowerCase())}
              onSubmitEditing={saveName}
              autoFocus
              selectionColor={colors.accent} // the dot's last job: it is the caret
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              keyboardType="ascii-capable"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              maxLength={20}
              maxFontSizeMultiplier={DISPLAY_MAX_SCALE}
              accessibilityLabel="Username"
              accessibilityHint="3 to 20 letters, numbers, dots or underscores."
              style={[s.field, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }]}
            />
            <Text variant="caption" color={free === false || /[^a-z0-9._]/.test(name) ? 'red' : 'textMuted'} maxFontSizeMultiplier={1.3} style={s.under}>
              {usernameProblem(name)?.toLowerCase() ??
                (free === 'checking' ? 'checking.'
                  : free === true ? "that one's free."
                  : free === false ? "that one can't be used. try another."
                  : free === null ? "couldn't check it. you can still try."
                  : 'letters, numbers, dots and underscores.')}
            </Text>
          </View>
        );
      case 4: {
        const n = roll.weekCount;
        const line =
          roll.access === 'undetermined' ? "your reel is made from the photos and videos already on your phone. you choose which go in before it's made."
          : !canRead ? "rushes can't make reels without your photos. you can let it see them in Settings."
          : n ? `${n === 1 ? '1 photo or video' : `${n} photos and videos`} this week. soon you pick which go in your reel.`
          : 'no photos or videos from this week yet. take some, and make your first reel from Home.';
        return (
          <>
            <Words words={['your last', '7 days.']} line={line} />
            <Stage>{(w, h) => (roll.access === 'none' ? <Roll w={w} h={h} photos="denied" /> : <Wall w={w} h={h} allowed={canRead} />)}</Stage>
          </>
        );
      }
      case 5:
        return (
          <>
            <Words
              words={['pick a', 'style.']}
              line={genres.length ? 'swipe to see them all. tap the ones you like.' : error ? "the styles didn't load." : 'getting the styles.'}
            />
            {genres.length > 0 && (
              <Stage>
                {(w, h) => <Channels key={genres.map((g) => g.id).join()} w={w} h={h} genres={genres} liked={liked} onToggle={toggleStyle} />}
              </Stage>
            )}
          </>
        );
      case 6:
        switch (consent) {
          case 'way':
            return (
              <>
                <Words words={["where it's", 'made.']} line={WAYS[way].line} />
                <Stage>{(w, h) => <WayPicture w={w} h={h} way={way} onPick={setWay} />}</Stage>
              </>
            );
          case 'ask':
          case 'why':
            return (
              <>
                <Words
                  words={['one thing', 'first.']}
                  line={
                    why
                      ? "rushes can't make reels without this. nothing leaves your phone unless you agree."
                      : (consentFor(me.way) ?? CONSENT)
                  }
                />
                {canRead && <Stage>{(w, h) => <Roll w={w} h={h} photos="allowed" />}</Stage>}
              </>
            );
          case 'empty':
            return (
              <>
                <Words
                  words={['your reel', 'can wait.']}
                  line={
                    !canRead ? "rushes can't see your photos. let it in Settings, then make your first reel from Home."
                    : roll.access === 'limited' ? "you haven't let rushes see any photos from this week yet. pick some from any day, or skip for now."
                    : 'there are no photos or videos from this week on your phone yet. pick some from any day, or skip for now.'
                  }
                />
                <Stage>{(w, h) => <Roll w={w} h={h} photos={canRead ? 'allowed' : 'denied'} />}</Stage>
              </>
            );
          case 'ready': {
            if (!roll.first) {
              return (
                <>
                  <Words words={['picking your', 'best.']} line="looking through your week for the moments worth watching." mascot="hop" />
                  <Stage>{(w, h) => <Roll w={w} h={h} photos="allowed" />}</Stage>
                </>
              );
            }
            const n = roll.first.length;
            const what = n < roll.weekCount ? `the best ${n} of your week` : n === 1 ? '1 photo or video' : `${n} photos and videos`;
            return (
              <>
                <Words words={['these go in.']} line={n ? `${what}. tap one to leave it out, + to add more.` : 'tap + to add some.'} />
                <Stage>
                  {() => <Picks items={roll.first!} onLeaveOut={leaveOut} onAdd={roll.addToFirst} canAdd={roll.first!.length < MAX_ITEMS} />}
                </Stage>
              </>
            );
          }
          case 'failed':
            // The reason is in the error line above the buttons.
            return (
              <>
                <Words
                  words={["that didn't", 'work.']}
                  line={job?.kept ? "your reel is on your phone. it shows on Home once you're online." : "your reel couldn't be made this time. you can make one from Home later."}
                />
                <Stage>{(w, h) => <Roll w={w} h={h} photos="allowed" />}</Stage>
              </>
            );
          default:
            // The question has a line of its own; how the make is going shows above the button (controls).
            return (
              <>
                <Words
                  words={['making', 'your reel.']}
                  line={asked ? progress(job) : PUSH_ASK}
                  mascot={asked ? 'hop' : 'buzz'}
                />
                <Stage>{(w, h) => (asked ? <Making w={w} h={h} /> : <Buzz w={w} h={h} />)}</Stage>
              </>
            );
        }
      case 7:
        if (showReel) {
          // Playing: all <FirstReel>. Otherwise the reel or its link is still on its way.
          return first?.videoUrl ? null : <Words words={['your reel', 'is ready.']} line={error ? "your reel didn't load here. it's saved, and it'll be on Home." : 'loading it.'} />;
        }
        if (askPush) {
          return (
            <>
              <Words words={['every', 'night at 9.']} line={PUSH_ASK} mascot="buzz" />
              <Stage>{(w, h) => <Buzz w={w} h={h} />}</Stage>
            </>
          );
        }
        return (
          <>
            <Words words={['find your', 'friends.']} line="add people you know. you see each other's reels." />
            <People />
          </>
        );
      default:
        return null;
    }
  })();

  const controls = (() => {
    if (locked) return null;
    switch (page) {
      case 1:
        return <Button title="That's me" onPress={confirmAge} disabled={!answered} accessibilityHint={answered ? undefined : 'Turn the wheels to your birthday first.'} />;
      case 2:
        // A build made without its server settings (mobile/.env) has nothing to sign in to: say so rather than fail on a tap.
        if (!configured) {
          return (
            <Text color="textMuted" accessibilityRole="alert">
              can't reach rushes right now. try again later.
            </Text>
          );
        }
        return (
          <>
            {/* Apple's own button, above Google's, as Apple asks. Keyed by scheme: its colours are set when it is made. */}
            {/* Both wait while a sign in is running. */}
            <View pointerEvents={signingIn ? 'none' : 'auto'} style={signingIn && s.waiting}>
              <AppleAuthenticationButton
                key={isDark ? 'dark' : 'light'}
                buttonType={AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={isDark ? AppleAuthenticationButtonStyle.WHITE : AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={28}
                onPress={() => signIn(store.signInWithApple)}
                style={s.apple}
              />
            </View>
            {store.hasGoogle && <Button variant="quiet" title="Continue with Google" disabled={signingIn} onPress={() => signIn(store.signInWithGoogle)} />}
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3} style={s.legal}>
              By continuing you agree to the Terms and the Privacy Policy.
            </Text>
            {/* Links of their own, each a full-size target. */}
            <View style={s.links}>
              <Press accessibilityRole="link" accessibilityLabel="Terms" onPress={() => router.push('/terms')} style={s.linkHit}>
                <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3} style={s.link}>Terms</Text>
              </Press>
              <Press accessibilityRole="link" accessibilityLabel="Privacy Policy" onPress={() => router.push('/privacy')} style={s.linkHit}>
                <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3} style={s.link}>Privacy Policy</Text>
              </Press>
            </View>
            {store.devSignIn && (
              <View style={s.dev}>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="test email"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  accessibilityLabel="Test account email"
                  style={[s.devField, { color: colors.text, borderColor: colors.line }]}
                />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="password"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry
                  accessibilityLabel="Test account password"
                  style={[s.devField, { color: colors.text, borderColor: colors.line }]}
                />
                <Button variant="quiet" title="Dev sign in" disabled={!email.trim() || !password} onPress={() => signIn(() => store.devSignIn!(email.trim(), password))} />
              </View>
            )}
          </>
        );
      // Waits until the profile has been looked for: a returning user moves on instead of picking a name twice.
      case 3: return <Button title="Use this username" onPress={saveName} disabled={!nameOk || store.hasProfile !== false} />;
      case 4:
        if (roll.access === 'undetermined') return <Button title="Continue" onPress={() => roll.askAccess().catch(() => {})} />;
        return (
          <>
            <Button title="Keep going" onPress={() => go(5)} />
            {roll.access === 'limited' && <Button variant="quiet" title="Choose more photos" onPress={roll.pickMore} />}
            {roll.access === 'none' && <Button variant="quiet" title="Open Settings" onPress={() => Linking.openSettings()} />}
          </>
        );
      case 5:
        return (
          <>
            <Button title={liked.length ? 'These ones' : 'Surprise me'} onPress={settled(() => go(6))} />
            {!genres.length && error && <Button variant="quiet" title="Try again" onPress={store.refresh} />}
          </>
        );
      case 6:
        switch (consent) {
          case 'way':
            // A way this phone cannot make a reel by can be looked at, not chosen: the button says why.
            return <Button title={whyNot(way) ? capital(whyNot(way)!) : 'Use this'} disabled={!!whyNot(way)} onPress={settled(() => setMe({ way }))} />;
          case 'ask':
          case 'why':
            return (
              <>
                <WeekPick count={roll.weekCount} />
                <Button title="I agree" onPress={agree} />
                <Button variant="quiet" title={why ? 'Skip for now' : 'Not now'} onPress={() => (why ? go(7) : setWhy(true))} />
              </>
            );
          case 'empty':
            if (!canRead) {
              return (
                <>
                  <Button title="Keep going" onPress={() => go(7)} />
                  <Button variant="quiet" title="Open Settings" onPress={() => Linking.openSettings()} />
                </>
              );
            }
            // Nothing from this week: the picker has every day.
            return (
              <>
                <Button title="Pick from your photos" onPress={roll.addToFirst} />
                {roll.access === 'limited' && <Button variant="quiet" title="Choose more photos" onPress={roll.pickMore} />}
                <Button variant="quiet" title="Skip for now" onPress={() => go(7)} />
              </>
            );
          case 'ready':
            return (
              <>
                <Button title="Make my reel" disabled={!roll.first?.length} onPress={() => store.makeReel('first')} />
                {/* For a few seconds after a pick is left out, Undo stands where Skip for now is. */}
                {undo ? (
                  <Button
                    variant="quiet"
                    title="Undo"
                    accessibilityHint="Puts back the one you left out."
                    onPress={() => {
                      roll.restoreFirst(undo);
                      setUndo(null);
                    }}
                  />
                ) : (
                  <Button variant="quiet" title="Skip for now" onPress={() => go(7)} />
                )}
              </>
            );
          case 'failed':
            return (
              <>
                <Button title="Keep going" onPress={() => go(7)} />
                {/* A reel kept on the phone to be saved once online is not made again. */}
                {!job?.kept && <Button variant="quiet" title="Try again" onPress={() => store.makeReel('first')} />}
              </>
            );
          default:
            if (asked) return <Button variant="quiet" title="Skip the wait" onPress={skipWait} />;
            // The system alert's Don't Allow is the way out: asked either way, so Skip the wait follows.
            return (
              <>
                <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.3}>{progress(job)}</Text>
                <Button title="Continue" onPress={allowNotifications} />
              </>
            );
        }
      case 7:
        if (showReel) return first?.videoUrl ? null : <Button variant="quiet" title="Keep going" onPress={keep} />;
        if (askPush) return <Button title="Continue" onPress={allowNotifications} />;
        return (
          <>
            <Button title="Done" onPress={settled(finish)} />
            <Button variant="quiet" title="Invite friends" onPress={() => Share.share({ message: invite(me.username) })} />
          </>
        );
      default: return null;
    }
  })();

  return (
    <View style={[s.fill, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={statusBar(reelOn || opening ? 'light' : 'auto')} />
      {/* The style picker tints the room itself. */}
      {glow && <Glow keep size={width * 1.6} style={[s.glow, { left: -width * 0.3, top: height * 0.4 - width * 0.8 }]} />}
      {/* The keyboard covers the home indicator, so take back the safe-area padding the controls add. */}
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-insets.bottom} style={s.fill}>
        <Page key={id} top={insets.top + HEADER} canBack={canBack} onBack={back}>{body}</Page>
        <View key={`${id}-controls`} style={[s.controls, { paddingBottom: insets.bottom + space.s }]}>
          {error && (
            <Press haptic={false} onPress={clearError} accessibilityLabel={error} accessibilityHint="Hides this message." style={s.error}>
              <Text variant="subhead" color="red" maxFontSizeMultiplier={1.3}>{error}</Text>
            </Press>
          )}
          {controls}
        </View>
      </KeyboardAvoidingView>
      {opening && <Opening onStart={() => go(1)} />}
      <Grain />
      {page === 7 && !locked && showReel && first?.videoUrl && <FirstReel reel={first} onPlaying={setReelOn} onKeep={keep} />}
      {/* Page 1 is the reel, the wordmark and one button: no progress bar yet. */}
      {page > 0 && !locked && !reelOn && (
        <View pointerEvents="box-none" style={[s.header, { top: insets.top }]}>
          {/* The back button's room is kept without it, so the bar never moves between pages. */}
          {canBack ? (
            <Press onPress={back} accessibilityLabel="Back" style={s.back}>
              <SymbolView name="chevron.left" size={20} weight="semibold" tintColor={colors.text} />
            </Press>
          ) : (
            <View style={s.back} />
          )}
          <View accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${page + 1} of ${STEPS}`} style={s.progress}>
            {Array.from({ length: STEPS }, (_, i) => (
              <View key={i} style={[s.segment, { backgroundColor: i <= page ? colors.accent : colors.line }]} />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

type Someone = Pick<User, 'id' | 'username' | 'color'> & { mutuals: number; relation?: Relation };

/**
 * Page 8, after the reel: friends of your friends, and a search by username. Someone you ask stays, marked Requested.
 * Nothing until your friends have loaded, so the empty line never flashes.
 */
function People() {
  const { loaded, suggestions } = useStore();
  const [query, setQuery] = useState('');
  const q = query.trim();
  const found = useSearch(q);
  if (!loaded) return null;
  const list: Someone[] | null | undefined = q ? found?.list : suggestions.slice(0, 8);
  const note =
    q && (!found || (found.q !== q && !found.list?.length)) ? 'looking…'
    : !list ? "couldn't search right now. check your connection."
    : !list.length ? (q ? `nobody called “${q}”.` : 'no one to suggest yet. search for a username, or invite friends.')
    : null;
  return (
    <View style={s.fill}>
      <SearchField value={query} onChangeText={setQuery} style={s.search} />
      <ScrollView style={s.fill} contentContainerStyle={s.people} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {note ? (
          <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{note}</Text>
        ) : (
          list!.map((p) => (
            <View key={p.id} style={s.person}>
              <Avatar user={p} />
              <View style={s.fill}>
                <Text numberOfLines={1}>{p.username}</Text>
                {p.mutuals > 0 && (
                  <Text variant="caption" color="textMuted">{`${p.mutuals} mutual ${p.mutuals === 1 ? 'friend' : 'friends'}`}</Text>
                )}
              </View>
              <RelationAction person={p} said={p.relation} />
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

/**
 * A page's words and picture, which follow the finger from the left edge. Let go past a third of the way (or with a
 * flick) and it cuts to the page before; short of that it springs back. Keyed by page, so a dragged page stays where
 * the finger left it until the page before replaces it, which arrives undragged.
 */
function Page({ top, canBack, onBack, children }: { top: number; canBack: boolean; onBack: () => void; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const drag = useSharedValue(0);
  const edge = usePanGesture({
    enabled: canBack,
    activeOffsetX: 12,
    failOffsetY: [-24, 24],
    onUpdate: (e) => {
      drag.set(Math.max(0, e.translationX));
    },
    onDeactivate: (e) => {
      if (!e.canceled && (e.translationX > width / 3 || e.velocityX > 600)) scheduleOnRN(onBack);
      else drag.set(withSpring(0, { ...SNAP, velocity: e.velocityX }));
    },
  });
  const dragging = useAnimatedStyle(() => ({ transform: [{ translateX: drag.get() }] }));
  return (
    <>
      <Animated.View style={[s.fill, { paddingTop: top }, dragging]}>{children}</Animated.View>
      <GestureDetector gesture={edge}>
        <View pointerEvents={canBack ? 'auto' : 'none'} style={[s.edge, { top }]} />
      </GestureDetector>
    </>
  );
}

/** A page's big words, one entry per line, and the small line under them. */
function Words({ words, line, mascot }: { words: string[]; line: string; mascot?: Mascot }) {
  return (
    // Scrolls when a long line at a large text size would run under the buttons; the picture below gives way first.
    <ScrollView style={s.wordsBox} contentContainerStyle={s.words} alwaysBounceVertical={false}>
      <BigWords words={words} variant="displayMedium" mascot={mascot} style={s.column} />
      {!!line && <Line>{line}</Line>}
    </ScrollView>
  );
}

function Line({ children }: { children: string }) {
  return (
    <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} lineBreakStrategyIOS="push-out" style={s.line}>
      {children}
    </Text>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  glow: { position: 'absolute' },
  header: { position: 'absolute', left: 0, right: 0, height: HEADER, flexDirection: 'row', alignItems: 'center', paddingRight: space.side },
  back: { width: 44, height: HEADER, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, flexDirection: 'row', gap: space.xs },
  segment: { flex: 1, height: 3, borderRadius: 1.5 },
  edge: { position: 'absolute', left: 0, bottom: 0, width: space.xl },
  wordsBox: { flexGrow: 0, flexShrink: 1 },
  words: { paddingHorizontal: space.side, paddingTop: space.s },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  column: { flexDirection: 'column' },
  line: { marginTop: space.s },
  controls: { paddingHorizontal: space.side, paddingTop: space.m, gap: space.xs },
  error: { paddingVertical: space.xs },
  wheels: { alignSelf: 'stretch', marginHorizontal: space.side },
  apple: { height: 56, alignSelf: 'stretch' },
  waiting: { opacity: 0.4 },
  legal: { textAlign: 'center', marginTop: space.xs },
  links: { flexDirection: 'row', justifyContent: 'center', gap: space.l },
  linkHit: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.s },
  link: { textDecorationLine: 'underline' },
  dev: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.s },
  devField: { flex: 1, minHeight: 36, paddingHorizontal: space.s, borderRadius: radius.card / 2, borderWidth: StyleSheet.hairlineWidth },
  namePage: { flex: 1, paddingHorizontal: space.side, paddingTop: space.s },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  nameWords: { flex: 1, gap: space.s },
  field: {
    marginTop: space.l, minHeight: 56, paddingHorizontal: space.l, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    fontFamily: fonts.display, fontSize: type.title.fontSize,
  },
  under: { marginTop: space.s },
  search: { marginHorizontal: space.side },
  people: { paddingHorizontal: space.side, paddingTop: space.m, paddingBottom: space.l, gap: space.m },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.m },
});

/** Above "I agree": what comes next, the best of the week (store roll.first) to review before the make. */
function WeekPick({ count }: { count: number }) {
  if (!count) return null;
  return (
    <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.3}>
      {count > DAY_ITEMS ? `next we pick the best ${DAY_ITEMS} of the ${count} from your week, and you can swap any.` : `next you see all ${count} from your week, and can add more.`}
    </Text>
  );
}
