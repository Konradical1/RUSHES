import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { AppleAuthenticationButton, AppleAuthenticationButtonStyle, AppleAuthenticationButtonType } from 'expo-apple-authentication';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Glow, Grain } from '@/components/film';
import { Channels } from '@/components/onboarding/Channels';
import { Buzz, Credit, Opening, Rating, Stage } from '@/components/onboarding/Pictures';
import { FirstReel } from '@/components/onboarding/FirstReel';
import { Making, Picks, Roll, Wall } from '@/components/onboarding/Roll';
import { Avatar, BigWords, Button, Press, Text, type Mascot } from '@/components/ui';
import { previews } from '@/data/previews';
import { CONSENT, useReels, useStore } from '@/data/store';
import type { Job, Style } from '@/data/types';
import { success } from '@/lib/feedback';
import { askNotifications } from '@/lib/notify';
import { DAY_ITEMS, isoDate, isUnder13, MAX_ITEMS, usernameProblem } from '@/lib/rules';
import { configured } from '@/lib/supabase';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, fonts, motion, radius, space, statusBar, useTheme } from '@/theme';

const STEPS = 8;
const HEADER = 44; // the row with the progress bar and the back button
const DEFAULT_BIRTHDAY = new Date(2010, 5, 15);
const SNAP = motion.snap;
const CHECK_MS = 300; // the username check waits for a pause in typing

// What the Dell does next, from the stage it last reported (engine/worker/lib.mjs).
const NEXT: Record<string, string> = {
  download: 'looking through your photos.',
  ingest: 'looking through your photos.',
  describe: 'writing the story.',
  story: 'adding the sound.',
  voice: 'cutting it together.',
  cut: 'finishing the video.',
  render: 'almost there.',
  upload: 'almost there.',
};

/** The making of the first reel, in plain words. */
function progress(job: Job | null): string {
  if (!job || job.status === 'uploading') return job?.total ? `sending ${job.sent} of ${job.total}.` : 'getting your photos ready.';
  if (job.status === 'queued') return 'waiting its turn. this takes a few minutes.';
  return NEXT[job.stage ?? ''] ?? 'making your reel.';
}

const yearsOld = (born: Date, now = new Date()) =>
  now.getFullYear() - born.getFullYear() - (now < new Date(now.getFullYear(), born.getMonth(), born.getDate()) ? 1 : 0);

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
  const { me, setMe, session, error, clearError, roll, genres, job } = store;
  const reels = useReels();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [page, setPage] = useState(me.onboardingPage);
  const [birthday, setBirthday] = useState(() => (me.birthday ? new Date(`${me.birthday}T12:00`) : DEFAULT_BIRTHDAY));
  // "That's me" waits until the wheels have been turned, so a double tap on "Get started" cannot answer with the default.
  const [answered, setAnswered] = useState(me.birthday !== null);
  const [email, setEmail] = useState(''); // the dev sign-in
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [free, setFree] = useState<boolean | null | 'checking'>(); // the username check; undefined while there is nothing to check
  const [liked, setLiked] = useState<Style[]>(me.likedStyles);
  const [why, setWhy] = useState(false); // page 7: "Not now" was pressed once
  const [asked, setAsked] = useState(false); // page 7: notifications were answered
  const [kept, setKept] = useState(false); // page 8: the reel was watched, or skipped
  const [reelOn, setReelOn] = useState(false);
  const busy = useRef(false); // a sign in is running
  const creating = useRef(false); // createProfile is running: the username that turns up is new, not a returning user's

  const locked = me.under13Lock;
  const opening = page === 0 && !locked; // page 1 is the whole screen: <Opening>
  const canRead = roll.access === 'all' || roll.access === 'limited';
  const first = reels.find((r) => r.userId === me.id && r.kind === 'first');
  const consent =
    !me.aiConsentAt ? (why ? 'why' : 'ask')
    : job?.status === 'failed' || job?.status === 'canceled' ? 'failed'
    : job ? 'making'
    : canRead && roll.weekCount ? 'ready' : 'empty';
  const showReel = !kept && (!!first || job?.status === 'done');
  const canBack = !locked && (page === 1 || page === 2 || page === 5 || (page === 6 && !job));
  const id = locked ? 'locked' : `${page}${page === 6 ? consent : page === 7 ? showReel : ''}`;

  const go = (next: number) => {
    clearError();
    setPage(next);
    setMe({ onboardingPage: next });
  };
  const back = () => go(page - 1);
  const finish = () => {
    Keyboard.dismiss();
    success();
    setMe({ onboarded: true, onboardingPage: 0, replay: false });
  };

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

  // The styles load with the rest after signing in; ask again if they are not here (that load failed).
  useEffect(() => {
    if (page === 5 && !genres.length) store.refresh();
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
    await how().finally(() => {
      busy.current = false;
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
    }
    creating.current = false;
  };

  const toggleStyle = (style: Style) => {
    const next = liked.includes(style) ? liked.filter((x) => x !== style) : [...liked, style];
    setLiked(next);
    setMe({ likedStyles: next });
  };

  // Saved, the page turns to the picks (roll.first, once the week is looked at) to review before "Make my reel".
  const agree = () => setMe({ aiConsentAt: new Date().toISOString() });

  const allowNotifications = async () => {
    await askNotifications().catch(() => false);
    setAsked(true);
  };

  const skipWait = () => {
    setKept(true); // the reel turns up on Home when it is done
    go(7);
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
            <Words words={['how old', 'are you.']} line="you need to be 13 or older to use rushes." />
            <Stage>{(w, h) => <Rating w={w} h={h} strip={['Your age', answered ? String(yearsOld(birthday)) : '?']} />}</Stage>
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
          </>
        );
      case 2:
        return <Words words={['make it', 'yours.']} line="sign in, so your reels and your friends stay with you." />;
      case 3:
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
            <Text variant="caption" color={free === false ? 'red' : 'textMuted'} maxFontSizeMultiplier={1.3} style={s.under}>
              {usernameProblem(name) ??
                (free === 'checking' ? 'checking.'
                  : free === true ? "that one's free."
                  : free === false ? 'someone has that one. try another.'
                  : free === null ? "couldn't check it. you can still try."
                  : 'letters, numbers, dots and underscores.')}
            </Text>
          </View>
        );
      case 4: {
        const n = roll.weekCount;
        const line =
          roll.access === 'undetermined' ? 'your reel is made from the photos and videos already on your phone. you see them before anything is sent.'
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
          case 'ask':
          case 'why':
            return (
              <>
                <Words
                  words={['one thing', 'first.']}
                  line={
                    why
                      ? "rushes can't make reels without this. nothing leaves your phone unless you agree."
                      : CONSENT
                  }
                />
                {canRead && <Stage>{(w, h) => <Roll w={w} h={h} photos="allowed" />}</Stage>}
              </>
            );
          case 'empty':
            return (
              <Words
                words={['your reel', 'can wait.']}
                line={
                  canRead
                    ? 'there are no photos or videos from this week on your phone yet. take some, and make your first reel from Home.'
                    : "rushes can't see your photos. let it in Settings, then make your first reel from Home."
                }
              />
            );
          case 'ready':
            return roll.first ? (
              <>
                <Words words={['these go in.']} line={`the best ${roll.first.length} of your week. tap one to leave it out, + to add more.`} />
                <Stage>
                  {() => <Picks items={roll.first!} onLeaveOut={roll.leaveOutOfFirst} onAdd={roll.addToFirst} canAdd={roll.first!.length < MAX_ITEMS} />}
                </Stage>
              </>
            ) : (
              <>
                <Words words={['picking your', 'best.']} line="looking through your week for the moments worth watching." mascot="hop" />
                <Stage>{(w, h) => <Roll w={w} h={h} photos="allowed" />}</Stage>
              </>
            );
          case 'failed':
            // The reason is in the error line above the buttons.
            return <Words words={["that didn't", 'work.']} line="your reel couldn't be made this time. you can make one from Home later." />;
          default:
            return (
              <>
                <Words
                  words={['making', 'your reel.']}
                  line={asked ? progress(job) : `${progress(job)} want to hear when it's ready, and a nudge at 9 each night?`}
                  mascot={asked ? 'hop' : 'buzz'}
                />
                <Stage>{(w, h) => (asked ? <Making w={w} h={h} /> : <Buzz w={w} h={h} />)}</Stage>
              </>
            );
        }
      case 7:
        if (showReel) {
          // Playing: all <FirstReel>. Otherwise the reel or its link is still on its way.
          return first?.videoUrl ? null : <Words words={['your reel', 'is ready.']} line={error ? "it didn't load here. it's saved, and it'll be on Home." : 'loading it.'} />;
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
        // A build made without mobile/.env has no server to sign in to: say so rather than fail on a tap.
        if (!configured) {
          return (
            <Text color="textMuted" accessibilityRole="alert">
              not connected. this build has no server settings (mobile/.env), so signing in is off.
            </Text>
          );
        }
        return (
          <>
            {/* Apple's own button, above Google's, as Apple asks. Keyed by scheme: its colours are set when it is made. */}
            <AppleAuthenticationButton
              key={isDark ? 'dark' : 'light'}
              buttonType={AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={isDark ? AppleAuthenticationButtonStyle.WHITE : AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={28}
              onPress={() => signIn(store.signInWithApple)}
              style={s.apple}
            />
            {store.hasGoogle && <Button variant="quiet" title="Continue with Google" onPress={() => signIn(store.signInWithGoogle)} />}
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3} style={s.legal}>
              By continuing you agree to the{' '}
              <Text variant="caption" accessibilityRole="link" onPress={() => router.push('/terms')} style={s.link}>Terms</Text>
              {' '}and the{' '}
              <Text variant="caption" accessibilityRole="link" onPress={() => router.push('/privacy')} style={s.link}>Privacy Policy</Text>.
            </Text>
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
        if (roll.access === 'undetermined') return <Button title="Allow photos" onPress={() => roll.askAccess().catch(() => {})} />;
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
            <Button title={liked.length ? 'These ones' : 'Surprise me'} onPress={() => go(6)} />
            {!genres.length && error && <Button variant="quiet" title="Try again" onPress={store.refresh} />}
          </>
        );
      case 6:
        switch (consent) {
          case 'ask':
          case 'why':
            return (
              <>
                <WeekPick count={roll.weekCount} />
                <Button title="I agree" onPress={agree} />
                <Button variant="quiet" title={why ? 'Skip for now' : 'Not now'} onPress={() => (why ? go(7) : setWhy(true))} />
              </>
            );
          case 'empty': return <Button title="Keep going" onPress={() => go(7)} />;
          case 'ready':
            return (
              <>
                <Button title="Make my reel" disabled={!roll.first?.length} onPress={() => store.makeReel('first')} />
                <Button variant="quiet" title="Skip for now" onPress={() => go(7)} />
              </>
            );
          case 'failed':
            return (
              <>
                <Button title="Keep going" onPress={() => go(7)} />
                <Button variant="quiet" title="Try again" onPress={() => store.makeReel('first')} />
              </>
            );
          default:
            if (asked) return <Button variant="quiet" title="Skip the wait" onPress={skipWait} />;
            return (
              <>
                <Button title="Allow notifications" onPress={allowNotifications} />
                <Button variant="quiet" title="Not now" onPress={() => setAsked(true)} />
              </>
            );
        }
      case 7:
        if (showReel) return first?.videoUrl ? null : <Button variant="quiet" title="Keep going" onPress={() => setKept(true)} />;
        return <Button title="Done" onPress={finish} />;
      default: return null;
    }
  })();

  return (
    <View style={[s.fill, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={statusBar(reelOn || opening ? 'light' : 'auto')} />
      {/* The style picker tints the room itself. */}
      {!(page === 5 && genres.length) && <Glow size={width * 1.6} style={[s.glow, { left: -width * 0.3, top: height * 0.4 - width * 0.8 }]} />}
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
      {page === 7 && !locked && showReel && first?.videoUrl && <FirstReel reel={first} onPlaying={setReelOn} onKeep={() => setKept(true)} />}
      {/* Page 1 is the reel, the wordmark and one button: no progress bar yet. */}
      {page > 0 && !locked && !reelOn && (
        <View pointerEvents="box-none" style={[s.header, { top: insets.top }]}>
          {canBack && (
            <Press onPress={back} accessibilityLabel="Back" style={s.back}>
              <SymbolView name="chevron.left" size={20} weight="semibold" tintColor={colors.text} />
            </Press>
          )}
          <View accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${page + 1} of ${STEPS}`} style={[s.progress, !canBack && s.progressAlone]}>
            {Array.from({ length: STEPS }, (_, i) => (
              <View key={i} style={[s.segment, { backgroundColor: i <= page ? colors.accent : colors.line }]} />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

/** Page 8, after the reel: people you may know, each with an Add button. Someone asked leaves the list. */
function People() {
  const { suggestions, sendRequest } = useStore();
  if (!suggestions.length) {
    return (
      <View style={s.words}>
        <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>no one to suggest yet. find people by username in the Friends tab.</Text>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={s.people}>
      {suggestions.slice(0, 8).map((p) => (
        <View key={p.id} style={s.person}>
          <Avatar user={p} />
          <View style={s.fill}>
            <Text numberOfLines={1}>{p.username}</Text>
            <Text variant="caption" color="textMuted">{p.mutuals ? `${p.mutuals} mutual ${p.mutuals === 1 ? 'friend' : 'friends'}` : 'new here'}</Text>
          </View>
          <Press onPress={() => sendRequest(p.id)} accessibilityLabel={`Add ${p.username}`} style={s.add}>
            <Text variant="subhead" color="accentText" style={s.strong}>Add</Text>
          </Press>
        </View>
      ))}
    </ScrollView>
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
    <View style={s.words}>
      <BigWords words={words} variant="displayMedium" mascot={mascot} style={s.column} />
      <Line>{line}</Line>
    </View>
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
  progressAlone: { marginLeft: space.side },
  segment: { flex: 1, height: 3, borderRadius: 1.5 },
  edge: { position: 'absolute', left: 0, bottom: 0, width: space.xl },
  words: { paddingHorizontal: space.side, paddingTop: space.s },
  column: { flexDirection: 'column' },
  line: { marginTop: space.s },
  controls: { paddingHorizontal: space.side, paddingTop: space.m, gap: space.xs },
  error: { paddingVertical: space.xs },
  wheels: { alignSelf: 'stretch', marginHorizontal: space.side },
  apple: { height: 56, alignSelf: 'stretch' },
  legal: { textAlign: 'center', marginTop: space.xs },
  link: { textDecorationLine: 'underline' },
  dev: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.s },
  devField: { flex: 1, minHeight: 36, paddingHorizontal: space.s, borderRadius: radius.card / 2, borderWidth: StyleSheet.hairlineWidth },
  namePage: { flex: 1, paddingHorizontal: space.side, paddingTop: space.s },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  nameWords: { flex: 1, gap: space.s },
  field: {
    marginTop: space.l, minHeight: 56, paddingHorizontal: space.l, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    fontFamily: fonts.display, fontSize: 26,
  },
  under: { marginTop: space.s },
  people: { paddingHorizontal: space.side, paddingTop: space.l, gap: space.m },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  add: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.s },
  strong: { fontWeight: '600' },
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
