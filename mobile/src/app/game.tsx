import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  LayoutAnimationConfig, useReducedMotion, withDelay, withTiming, type EntryAnimationsValues, type ExitAnimationsValues,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Caps, Grain } from '@/components/film';
import { CutIt } from '@/components/game/CutIt';
import { KeepRolling } from '@/components/game/KeepRolling';
import { SymbolView } from '@/components/Symbol';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { fail, success } from '@/lib/feedback';
import { useMaking, watchReel, type Making } from '@/lib/making';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

type Game = 'cut' | 'roll';
const ROW = 44; // the step row, and the score row the games draw along the bottom

/**
 * Something to play while the reel is made: cut it or keep rolling (`which`), or either at random each time it opens.
 * Over it, the close button and the step the making is at. When the reel is ready the game freezes and dims and a
 * panel rises with Watch it; Keep playing puts it away, and a tap on the step row brings it back. Opened with nothing
 * being made (the dev row in Profile), the step row is empty and the game just plays.
 */
export default function GameScreen() {
  const { which } = useLocalSearchParams<{ which?: string }>();
  const [game] = useState<Game>(() => (which === 'cut' || which === 'roll' ? which : Math.random() < 0.5 ? 'cut' : 'roll'));
  return (
    <OnVideo>
      <Play game={game} />
    </OnVideo>
  );
}

function Play({ game }: { game: Game }) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const awake = useAwake();
  const m = useMaking();
  const { job, error, clearError } = useStore();
  const ended = m.active && (m.ready || m.failed);
  // The panel rises when the make ends while the game is open. One that had already ended (a game opened from the
  // dev row after a make nobody left) only shows in the step row, whose tap brings the panel.
  const [panel, setPanel] = useState(false);
  const was = useRef(ended);

  useEffect(() => {
    const turned = ended && !was.current;
    was.current = ended;
    if (!turned) return;
    setPanel(true);
    if (m.ready) success();
    else fail();
    AccessibilityInfo.announceForAccessibility(m.words);
  }, [ended]);
  // The failure is said on the panel, so the store's one banner does not say it again on Home or the camera.
  useEffect(() => {
    if (panel && m.failed && error && error === job?.error) clearError();
  }, [panel, m.failed, error]);

  const rowTop = insets.top + space.xs;
  const below = Math.max(insets.bottom, space.xl);
  // A game that lives low (keep rolling) moves up while the panel is up, to stay in view above it.
  const lift = game === 'roll' ? (190 * width) / 360 : 0;
  const room = { running: focused && awake && !panel, top: rowTop + ROW, bottom: height - below - ROW };

  const watch = () => {
    m.leave();
    watchReel(m.reelId);
  };
  // Over Home and the making screen: both go, and Try again opens the style pick from Home, as the making screen's does.
  const home = () => {
    m.leave();
    router.dismissTo('/');
  };
  const again = () => {
    home();
    router.push({ pathname: '/style', params: { kind: job?.kind === 'remake' ? 'remake' : 'daily' } });
  };

  return (
    <View style={[s.screen, { backgroundColor: colors.bg }]}>
      <Animated.View
        accessibilityElementsHidden={panel}
        importantForAccessibility={panel ? 'no-hide-descendants' : 'auto'}
        style={[
          StyleSheet.absoluteFill,
          dims,
          { opacity: panel ? 0.4 : 1, transform: [{ translateY: panel ? -lift : 0 }], transitionDuration: reduced ? 0 : 300 },
        ]}
      >
        {game === 'cut' ? <CutIt {...room} /> : <KeepRolling {...room} />}
      </Animated.View>
      <View pointerEvents="box-none" style={[s.row, { top: rowTop }]}>
        <Press onPress={() => router.back()} accessibilityLabel="Leave the game" style={[s.close, { backgroundColor: `${colors.text}14` }]}>
          <SymbolView name="xmark" size={18} weight="semibold" tintColor={colors.text} />
        </Press>
        {m.active && <Step m={m} ended={ended} onShow={ended && !panel ? () => setPanel(true) : undefined} />}
      </View>
      {panel && (
        <Panel
          failed={m.failed}
          retry={!job?.noRetry}
          words={m.words}
          below={below}
          onWatch={watch}
          onKeep={() => setPanel(false)}
          onAgain={again}
          onHome={home}
        />
      )}
      <Grain />
    </View>
  );
}

// Dimming and lifting the game under the panel: a CSS transition, as nothing else drives it.
const dims = { transitionProperty: ['opacity', 'transform'] as ('opacity' | 'transform')[], transitionTimingFunction: motion.easeCss };

/** Whether the app is in front: the game pauses behind other apps and the lock screen. */
function useAwake() {
  const [awake, setAwake] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAwake(state === 'active'));
    return () => sub.remove();
  }, []);
  return awake;
}

// The dot beside the step breathes while the reel is being made: 2.8 s in and out.
const breathe = {
  animationName: { from: { opacity: 1, transform: [{ scale: 1 }] }, to: { opacity: 0.65, transform: [{ scale: 0.62 }] } },
  animationDuration: 1400,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
} as const;

// A new step: the old words lift away, then the new ones settle in where they were.
// SWAP_MS on its own: a worklet that reads `motion` copies all of it, and its CSS easing cannot be copied.
const SWAP_MS = motion.swapMs;
const SWAP = { duration: SWAP_MS, easing: motion.ease };
function wordsIn() {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -4 }] },
    animations: { opacity: withDelay(SWAP_MS, withTiming(1, SWAP)), transform: [{ translateY: withDelay(SWAP_MS, withTiming(0, SWAP)) }] },
  };
}
function wordsOut() {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }] },
    animations: { opacity: withTiming(0, SWAP), transform: [{ translateY: withTiming(-4, SWAP) }] },
  };
}

/** What the making is doing, and the step as on a poster ("4 OF 7"). Once it has ended, a tap brings the panel back. */
function Step({ m, ended, onShow }: { m: Making; ended: boolean; onShow?: () => void }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const body = (
    <>
      <Animated.View style={[s.breath, { backgroundColor: colors.accent }, !ended && !reduced && breathe]} />
      <View style={s.words}>
        <LayoutAnimationConfig skipEntering>
          {/* Keyed by the words, but "sending 2 of 5." just counts on. ("waiting its turn." to "listening to what
              was said." is one step and still swaps.) */}
          <Animated.View key={m.scene === 'sending' ? m.scene : m.words} entering={wordsIn} exiting={wordsOut}>
            <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{m.words}</Text>
          </Animated.View>
        </LayoutAnimationConfig>
      </View>
      {!ended && (
        <Caps size={15} color="textMuted" accessibilityLabel={`step ${m.step} of ${m.of}`}>{`${m.step} of ${m.of}`}</Caps>
      )}
      {/* After Keep playing: the row is the way back to Watch it, and says so. */}
      {ended && onShow && m.ready && (
        <View style={[s.watch, { borderColor: colors.line }]}>
          <Caps size={15}>watch</Caps>
        </View>
      )}
    </>
  );
  if (onShow) {
    return (
      <Press onPress={onShow} accessibilityLabel={m.words} accessibilityHint="Shows Watch it again" style={s.step}>
        {body}
      </Press>
    );
  }
  // Not a control: a tap on the row is a tap in the game.
  return <View pointerEvents="none" style={s.step}>{body}</View>;
}

// The panel rises from the bottom and sinks back, 0.3 s.
const RISE = { duration: 300, easing: motion.ease };
function rise(v: EntryAnimationsValues) {
  'worklet';
  return { initialValues: { transform: [{ translateY: v.targetHeight * 1.05 }] }, animations: { transform: [{ translateY: withTiming(0, RISE) }] } };
}
function sink(v: ExitAnimationsValues) {
  'worklet';
  return { initialValues: { transform: [{ translateY: 0 }] }, animations: { transform: [{ translateY: withTiming(v.currentHeight * 1.05, RISE) }] } };
}

type PanelProps = {
  failed: boolean; retry: boolean; words: string; below: number;
  onWatch: () => void; onKeep: () => void; onAgain: () => void; onHome: () => void;
};

/** Your reel is ready (Watch it, Keep playing), or the reason it could not be made (Try again, unless it can't help today; Back to Home). */
function Panel({ failed, retry, words, below, onWatch, onKeep, onAgain, onHome }: PanelProps) {
  const { colors } = useTheme();
  // It takes taps once it has risen, so a tap meant for the game never lands on Watch it.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const wait = setTimeout(() => setArmed(true), 400);
    return () => clearTimeout(wait);
  }, []);
  return (
    <Animated.View
      entering={rise}
      exiting={sink}
      accessibilityViewIsModal
      pointerEvents={armed ? 'auto' : 'none'}
      style={[s.panel, { paddingBottom: below, backgroundColor: colors.surface, borderColor: colors.line }]}
    >
      {failed ? (
        <>
          <Text variant="title" style={s.reason} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{words}</Text>
          {retry ? (
            <>
              <Button title="Try again" onPress={onAgain} accessibilityHint="Pick a style and make it again" />
              <Button variant="quiet" title="Back to Home" onPress={onHome} />
            </>
          ) : (
            <Button title="Back to Home" onPress={onHome} />
          )}
        </>
      ) : (
        <>
          <View accessible accessibilityRole="header" accessibilityLabel="your reel is ready." style={s.title}>
            <BigWords words={['your', 'reel']} size={44} />
            <BigWords words={['is', 'ready.']} size={44} />
          </View>
          <Button title="Watch it" onPress={onWatch} accessibilityHint="Plays your reel" />
          <Button variant="quiet" title="Keep playing" onPress={onKeep} />
        </>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  row: { position: 'absolute', left: space.side, right: space.side, height: ROW, flexDirection: 'row', alignItems: 'center', gap: space.m },
  close: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  step: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s },
  breath: { width: 9, height: 9, borderRadius: 4.5 },
  words: { flex: 1, minWidth: 0 },
  watch: { paddingHorizontal: space.m, paddingVertical: space.xs, borderRadius: radius.pill, borderWidth: 1 },
  panel: {
    position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.xxl, paddingHorizontal: space.side, gap: space.xs,
    // ponytail: 28 is the one sheet corner in the app; a theme token if a second sheet ever needs it
    borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth,
    shadowColor: videoChrome.bg, shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: -24 },
  },
  title: { marginBottom: space.xl },
  reason: { marginBottom: space.xl },
});
