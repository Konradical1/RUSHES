import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { requestPermissionsAsync as askPhotos } from 'expo-media-library';
import { requestPermissionsAsync as askNotifications } from 'expo-notifications';
import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Glow, Grain } from '@/components/film';
import { Channels } from '@/components/onboarding/Channels';
import { Buzz, Cover, Credit, Rating, Stage, Steps } from '@/components/onboarding/Pictures';
import { Premiere } from '@/components/onboarding/Premiere';
import { Roll } from '@/components/onboarding/Roll';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { genre } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Style } from '@/data/types';
import { success } from '@/lib/feedback';
import { isoDate, isUnder13, usernameProblem } from '@/lib/rules';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, fonts, light, motion, radius, space, statusBar, useTheme } from '@/theme';

const STEPS = 8;
const HEADER = 44; // the row with the progress bar and the back button
const DEFAULT_BIRTHDAY = new Date(2010, 5, 15);
const SNAP = motion.snap;

type Photos = 'ask' | 'allowed' | 'denied';

const yearsOld = (born: Date, now = new Date()) =>
  now.getFullYear() - born.getFullYear() - (now < new Date(now.getFullYear(), born.getMonth(), born.getDate()) ? 1 : 0);

/** The day someone turns 13, as "15 June 2037". Worked out from the wheels for the stop page; never stored. */
const thirteenth = (born: Date) =>
  new Date(born.getFullYear() + 13, born.getMonth(), born.getDate()).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Eight pages on one screen. A page change is a cut: the new page is simply there and its button can be pressed from
 * the first frame, so nothing ever waits for an animation; only its picture lands. Every page has a live picture
 * of what its words say; the orange dot is the full stop of the big words and turns up again as the pick stamp, the
 * notification's icon, the flood before the premiere and the caret of the name field.
 */
export default function Onboarding() {
  const { me, setMe } = useStore();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [page, setPage] = useState(me.onboardingPage);
  const [under13, setUnder13] = useState(false);
  const [photos, setPhotos] = useState<Photos>('ask');
  const [emptyRoll, setEmptyRoll] = useState(false);
  const [birthday, setBirthday] = useState(() => (me.birthday ? new Date(`${me.birthday}T12:00`) : DEFAULT_BIRTHDAY));
  // "That's me" waits until the wheels have been turned, so a double tap on "Got it" cannot answer with the default.
  const [answered, setAnswered] = useState(me.birthday !== null);
  const [liked, setLiked] = useState<Style[]>(me.likedStyles);
  const [name, setName] = useState(me.username);
  const [reelOn, setReelOn] = useState(false);

  const blocked = page === 2 && under13;
  const denied = page === 3 && photos === 'denied';
  const flooded = page === 6;
  const canBack = page >= 1 && page <= 5 && !blocked;
  const id = `${page}${blocked ? '-13' : ''}${denied ? '-denied' : ''}`;
  const first = liked[0] ?? 'nature'; // the genre of the first reel and of the poster on the last page

  const go = (next: number) => {
    setPage(next);
    setMe({ onboardingPage: next });
  };
  const back = () => go(page - 1);

  const confirmAge = () => {
    if (isUnder13(birthday, new Date())) {
      setMe({ birthday: null }); // an earlier, older answer must not survive either
      setUnder13(true);
    } else {
      setMe({ birthday: isoDate(birthday) });
      go(3);
    }
  };

  const allowPhotos = async () => {
    const res = await askPhotos().catch(() => null);
    setPhotos(res?.granted ? 'allowed' : 'denied');
  };

  const toggleStyle = (style: Style) => {
    const next = liked.includes(style) ? liked.filter((x) => x !== style) : [...liked, style];
    setLiked(next);
    setMe({ likedStyles: next });
  };

  const allowNotifications = async () => {
    await askNotifications().catch(() => null);
    go(6);
  };

  const problem = usernameProblem(name);
  const valid = name.length > 0 && !problem;
  const finish = () => {
    if (!valid) return;
    Keyboard.dismiss();
    success();
    setMe({ username: name, onboarded: true, onboardingPage: 0 });
  };

  // ---------- each page: its words and its picture ----------

  const body = (() => {
    switch (page) {
      case 0:
        return (
          <>
            <Stage>{(w, h) => <Cover w={w} h={h} />}</Stage>
            <View style={s.words}>
              <BigWords words={['rushes.']} />
              <Line>your day, cut into a trailer. you did nothing.</Line>
            </View>
          </>
        );
      case 1:
        return <Stage>{(w, h) => <Steps w={w} h={h} />}</Stage>;
      case 2:
        if (under13) {
          return (
            <>
              <Words words={['come back', 'at 13.']} line="rushes is for 13 and up. nothing was saved." />
              <Stage>{(w, h) => <Rating w={w} h={h} strip={['Doors open', thirteenth(birthday)]} />}</Stage>
            </>
          );
        }
        return (
          <>
            <Words words={['how old', 'are you.']} line="we have to ask. it's the law, not us." />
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
      case 3:
        return (
          <>
            {denied ? (
              <Words words={['fine. be', 'mysterious.']} line="film clips in the app instead. you can turn photos on later in Settings." />
            ) : (
              <Words
                words={['brace', 'yourself.']}
                line={emptyRoll ? 'nothing in 7 days. impressive.' : "we're about to go through your camera roll. last 7 days only."}
              />
            )}
            <Stage>{(w, h) => <Roll w={w} h={h} photos={photos} onNone={() => setEmptyRoll(true)} />}</Stage>
          </>
        );
      case 4:
        return (
          <>
            <Words words={['pick your', 'poison.']} line="swipe to flip channels. tap the ones you'd post." />
            <Stage>{(w, h) => <Channels w={w} h={h} liked={liked} onToggle={toggleStyle} />}</Stage>
          </>
        );
      case 5:
        return (
          <>
            <Words words={['one buzz', 'a day.']} line="everyone gets it at the same moment. you get two minutes to film whatever you're doing." />
            <Stage>{(w, h) => <Buzz w={w} h={h} />}</Stage>
          </>
        );
      case 7:
        return (
          <View style={s.namePage}>
            <View style={s.nameRow}>
              <Credit name={name} height={Math.round(Math.min(250, height * (height < 700 ? 0.2 : 0.24)))} source={genre[first].poster} />
              <View style={s.nameWords}>
                <BigWords words={['name', 'yourself.']} variant="displaySmall" style={s.column} />
                <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.3}>this is how friends find you.</Text>
              </View>
            </View>
            <TextInput
              value={name}
              onChangeText={(t) => setName(t.toLowerCase())}
              onSubmitEditing={finish}
              autoFocus
              selectionColor={colors.accent} // the dot's last job: it is the caret
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              keyboardType="ascii-capable"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              maxFontSizeMultiplier={DISPLAY_MAX_SCALE}
              accessibilityLabel="Username"
              accessibilityHint="3 to 20 letters, numbers, dots or underscores."
              style={[s.field, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }]}
            />
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3} style={s.under}>
              {problem ?? 'By continuing you agree to the Terms and Privacy Policy.'}
            </Text>
          </View>
        );
      default:
        return null; // page 7 is all <Premiere>
    }
  })();

  const controls = (() => {
    switch (page) {
      case 0: return <Button title="ok go" onPress={() => go(1)} />;
      case 1: return <Button title="Got it" onPress={() => go(2)} />;
      case 2:
        if (under13) return null;
        return <Button title="That's me" onPress={confirmAge} disabled={!answered} accessibilityHint={answered ? undefined : 'Turn the wheels to your birthday first.'} />;
      case 3:
        if (photos === 'ask') return <Button title="Allow photos" onPress={allowPhotos} />;
        return (
          <>
            <Button title="Keep going" onPress={() => go(4)} />
            {denied && <Button variant="quiet" title="Open Settings" onPress={() => Linking.openSettings()} />}
          </>
        );
      case 4: return <Button title={liked.length ? 'These ones' : 'Surprise me'} onPress={() => go(5)} />;
      case 5:
        return (
          <>
            <Button title="Allow notifications" onPress={allowNotifications} />
            <Button variant="quiet" title="Not now" onPress={() => go(6)} />
          </>
        );
      case 7: return <Button title="Start my streak" onPress={finish} disabled={!valid} />;
      default: return null;
    }
  })();

  const filled = flooded ? colors.onAccent : colors.accent;
  const unfilled = flooded ? light.line : colors.line;

  return (
    <View style={[s.fill, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={statusBar(flooded ? (reelOn ? 'light' : 'dark') : 'auto')} />
      {/* The picker tints the room itself. */}
      {page !== 4 && !flooded && <Glow size={width * 1.6} style={[s.glow, { left: -width * 0.3, top: height * 0.4 - width * 0.8 }]} />}
      {/* The keyboard covers the home indicator, so take back the safe-area padding the controls add. */}
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-insets.bottom} style={s.fill}>
        <Page key={id} top={insets.top + HEADER} canBack={canBack} onBack={back}>{body}</Page>
        <View key={`${id}-controls`} style={[s.controls, { paddingBottom: insets.bottom + space.s }]}>{controls}</View>
      </KeyboardAvoidingView>
      <Grain />
      {flooded && <Premiere style={first} onPlaying={setReelOn} onKeep={() => go(7)} />}
      {/* Page 1 is the reel, the wordmark and one button: no progress bar yet. */}
      {page > 0 && !reelOn && (
        <View pointerEvents="box-none" style={[s.header, { top: insets.top }]}>
          {canBack && (
            <Press onPress={back} accessibilityLabel="Back" style={s.back}>
              <SymbolView name="chevron.left" size={20} weight="semibold" tintColor={colors.text} />
            </Press>
          )}
          <View accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${page + 1} of ${STEPS}`} style={[s.progress, !canBack && s.progressAlone]}>
            {Array.from({ length: STEPS }, (_, i) => (
              <View key={i} style={[s.segment, { backgroundColor: i <= page ? filled : unfilled }]} />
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
function Words({ words, line }: { words: string[]; line: string }) {
  return (
    <View style={s.words}>
      <BigWords words={words} variant="displayMedium" style={s.column} />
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
  wheels: { alignSelf: 'stretch', marginHorizontal: space.side },
  namePage: { flex: 1, paddingHorizontal: space.side, paddingTop: space.s },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  nameWords: { flex: 1, gap: space.s },
  field: {
    marginTop: space.l, minHeight: 56, paddingHorizontal: space.l, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    fontFamily: fonts.display, fontSize: 26,
  },
  under: { marginTop: space.s },
});
