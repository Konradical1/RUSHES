import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { AppleAuthenticationButton, AppleAuthenticationButtonStyle, AppleAuthenticationButtonType } from 'expo-apple-authentication';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Glow, Grain } from '@/components/film';
import { Judge, Podium, Three } from '@/components/onboarding/Contest';
import { Buzz, Credit, Opening, Rating, Stage } from '@/components/onboarding/Pictures';
import { Roll, Wall } from '@/components/onboarding/Roll';
import { BigWords, Button, Press, Text, type Mascot } from '@/components/ui';
import { previews } from '@/data/previews';
import { CONSENT, useStore } from '@/data/store';
import { success } from '@/lib/feedback';
import { askNotifications } from '@/lib/notify';
import { isoDate, isUnder13, usernameProblem } from '@/lib/rules';
import { configured } from '@/lib/supabase';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, fonts, motion, radius, space, statusBar, type, useTheme } from '@/theme';

const STEPS = 8;
const HEADER = 44; // the row with the progress bar and the back button
const DEFAULT_BIRTHDAY = new Date(2010, 5, 15);
const SNAP = motion.snap;
const CHECK_MS = 300; // the username check waits for a pause in typing
const CUT_MS = 300; // a page's main button ignores a tap this soon after the cut (a double tap's second, meant for the page before)
const SIGN_IN = 5; // where a signed-out phone goes back to (store.tsx AGE_PAGE is the page before it)

/**
 * Eight pages on one screen: why shoot at all, the three shots, the judge and the score, the board and voting, age,
 * sign in, username, then what the app needs (photos, notifications, the AI judge), and Home. A page change is a cut:
 * the new page is simply there and its button can be pressed from the first frame; only its picture lands. The first
 * page (Opening) is where the launch animation lands the wordmark. The orange dot is the logo's, the full stop of the
 * big words, the caret of the name field and the mascot: it hops and buzzes. Where the user is lives in
 * me.onboardingPage, so a relaunch comes back to the same page; the effects below move a signed-out user back to sign
 * in and a returning one (who already has a profile) on to whatever the phone still has to ask.
 */
export default function Onboarding() {
  const store = useStore();
  const { me, setMe, session, error, clearError, roll } = store;
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // Set up before, then signed out by the server (the session ran out): straight back to signing in, saying why.
  const [expired] = useState(!session && !!me.username);
  const [page, setPage] = useState(expired ? SIGN_IN : me.onboardingPage);
  const [birthday, setBirthday] = useState(() => (me.birthday ? new Date(`${me.birthday}T12:00`) : DEFAULT_BIRTHDAY));
  // "That's me" waits until the wheels have been turned, so a double tap on "Get started" cannot answer with the default.
  const [answered, setAnswered] = useState(me.birthday !== null);
  const [email, setEmail] = useState(''); // the dev sign-in
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [free, setFree] = useState<boolean | null | 'checking'>(); // the username check; undefined while there is nothing to check
  const [passed, setPassed] = useState(false); // page 8: photos are off and Keep going was pressed
  const [why, setWhy] = useState(false); // page 8: "Not now" was pressed once on the AI judge
  const [asked, setAsked] = useState<boolean | null>(null); // notifications were answered (on this phone, ever); null until known
  const [signingIn, setSigningIn] = useState(false);
  const cutAt = useRef(0);
  const busy = useRef(false); // a sign in is running
  const creating = useRef(false); // createProfile is running: the username that turns up is new, not a returning user's

  const locked = me.under13Lock;
  const opening = page === 0 && !locked; // page 1 is the whole screen: <Opening>
  const canRead = roll.access === 'all' || roll.access === 'limited';
  // Page 8 asks, one at a time, only what is still unanswered; then Home. null while the notification answer is read.
  const ask =
    roll.access === 'undetermined' ? 'photos'
    : roll.access === 'none' && !passed ? 'off'
    : asked === null ? null
    : !asked ? 'push'
    : !me.aiConsentAt ? (why ? 'why' : 'judge')
    : 'done';
  // Pages 2 to 6 go back; the username page and after don't (a profile is made, and sign in would step forward again).
  const canBack = !locked && page >= 1 && page <= SIGN_IN;
  const id = locked ? 'locked' : page === 7 ? `7${ask}` : `${page}`;

  const go = (next: number) => {
    clearError();
    setPage(next);
    setMe({ onboardingPage: next });
  };
  const back = () => go(page - 1);
  const finish = (also: { aiConsentAt?: string } = {}) => {
    Keyboard.dismiss();
    success();
    setMe({ onboarded: true, onboardingPage: 0, replay: false, firstSeen: false, ...also });
  };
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

  // Signed out (or the session ran out) part way: back to signing in. Signed in on that page: on to the username.
  useEffect(() => {
    if (locked) return;
    if (!session && page > SIGN_IN) go(SIGN_IN);
    else if (session && page === SIGN_IN) go(6);
  }, [session, page, locked]);

  // A returning user: their profile turned up after signing in, so there is nothing left to set up (Home asks for
  // photos). A dev replay (profile's dev tools) has a profile too: on to what this phone still has to ask.
  useEffect(() => {
    if (page === 6 && store.hasProfile && !creating.current) me.replay ? go(7) : finish();
  }, [page, store.hasProfile]);

  // Everything asked: Home (once: "I agree" goes Home itself).
  useEffect(() => {
    if (!locked && page === 7 && ask === 'done' && !me.onboarded) finish();
  }, [page, ask, locked]);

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
      go(SIGN_IN);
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
      go(7);
    } else setFree(undefined); // the banner says why: the line must not still say it's free
    creating.current = false;
  };

  // The last question, so Home with it, in the same change: the store looks at the week with AI while onboarding has a
  // yes (store.tsx, for the first reel, which is gone), and that must not start on the way out.
  const agree = () => finish({ aiConsentAt: new Date().toISOString() });

  const allowNotifications = async () => {
    await askNotifications().catch(() => false);
    setAsked(true);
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
            <Words words={['three shots', 'a day.']} line="a thing, a place, a moment. the same three for everyone, new every midnight, New York time." />
            <Stage>{(w, h) => <Three w={w} h={h} />}</Stage>
          </>
        );
      case 2:
        return (
          <>
            <Words
              words={['meet', 'the judge.']}
              line="an AI judge scores each photo out of 400 and says one line about it. votes add up to 500, and voting fair adds 100. no faces, please."
            />
            <Stage>{(w, h) => <Judge w={w} h={h} />}</Stage>
          </>
        );
      case 3:
        return (
          <>
            <Words
              words={['climb', 'the board.']}
              line="enter one to see everyone's photos and vote on them, no names shown. at 9 pm New York time the board is final."
            />
            <Stage>{(w, h) => <Podium w={w} h={h} />}</Stage>
          </>
        );
      case 4:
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
      case 5:
        return (
          <>
            <Words
              words={['make it', 'yours.']}
              line={signingIn ? 'signing in.' : expired ? 'you were signed out. sign in again.' : 'sign in, so your points, reels and friends stay with you.'}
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
      case 6:
        // Signed in: is there a profile already? A returning user moves on from here, so no field (and keyboard) yet.
        if (store.hasProfile === null && !creating.current) return <Words words={['one', 'moment.']} line="" mascot="hop" />;
        return (
          <View style={s.namePage}>
            <View style={s.nameRow}>
              <Credit name={name} height={Math.round(Math.min(250, height * (height < 700 ? 0.2 : 0.24)))} source={previews.nature.poster} />
              <View style={s.nameWords}>
                <BigWords words={['pick a', 'username.']} variant="displaySmall" style={s.column} />
                <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.3}>your name on the board, and how friends find you.</Text>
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
      case 7:
        switch (ask) {
          case 'photos':
            return (
              <>
                <Words words={["today's", 'photos.']} line="you enter photos from today's camera roll, and you pick every one. nothing leaves your phone until you do." />
                <Stage>{(w, h) => <Wall w={w} h={h} allowed={false} />}</Stage>
              </>
            );
          case 'off':
            return (
              <>
                <Words words={['photos', 'are off.']} line="you can still see the board. to enter, let rushes see your photos in Settings." />
                <Stage>{(w, h) => <Roll w={w} h={h} photos="denied" />}</Stage>
              </>
            );
          case 'push':
            return (
              <>
                <Words words={['9 am,', '9 pm.']} line="a nudge at 9 am with today's three, and one at 9 pm when the results are in." mascot="buzz" />
                <Stage>{(w, h) => <Buzz w={w} h={h} />}</Stage>
              </>
            );
          case 'judge':
          case 'why':
            return (
              <>
                <Words
                  words={['one thing', 'first.']}
                  line={why ? "the judge can't score your photos without this, and no reel can be made. nothing leaves your phone unless you agree." : CONSENT}
                />
                {canRead && <Stage>{(w, h) => <Roll w={w} h={h} photos="allowed" />}</Stage>}
              </>
            );
          default:
            return null; // reading the notification answer, or on the way Home
        }
      default:
        return null;
    }
  })();

  const controls = (() => {
    if (locked) return null;
    switch (page) {
      case 1:
      case 2:
        return <Button title="Next" onPress={settled(() => go(page + 1))} />;
      case 3:
        return <Button title="I'm in" onPress={settled(() => go(4))} />;
      case 4:
        return <Button title="That's me" onPress={confirmAge} disabled={!answered} accessibilityHint={answered ? undefined : 'Turn the wheels to your birthday first.'} />;
      case 5:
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
      case 6: return <Button title="Use this username" onPress={saveName} disabled={!nameOk || store.hasProfile !== false} />;
      case 7:
        switch (ask) {
          case 'photos':
            return <Button title="Continue" onPress={() => roll.askAccess().catch(() => {})} />;
          case 'off':
            return (
              <>
                <Button title="Keep going" onPress={() => setPassed(true)} />
                <Button variant="quiet" title="Open Settings" onPress={() => Linking.openSettings()} />
              </>
            );
          // The system alert's Don't Allow is the way out: asked either way, so the page moves on.
          case 'push':
            return <Button title="Continue" onPress={allowNotifications} />;
          case 'judge':
          case 'why':
            return (
              <>
                <Button title="I agree" onPress={settled(agree)} />
                <Button variant="quiet" title={why ? 'Skip for now' : 'Not now'} onPress={() => (why ? finish() : setWhy(true))} />
              </>
            );
          default:
            return null;
        }
      default: return null;
    }
  })();

  return (
    <View style={[s.fill, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={statusBar(opening ? 'light' : 'auto')} />
      <Glow keep size={width * 1.6} style={[s.glow, { left: -width * 0.3, top: height * 0.4 - width * 0.8 }]} />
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
      {/* Page 1 is the reel, the wordmark and one button: no progress bar yet. */}
      {page > 0 && !locked && (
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
});
