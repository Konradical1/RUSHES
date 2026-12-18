// Pull to refresh, done by the logo. Pull down and the dot grows while the wink is drawn; at the mark it pops and
// the phone knocks. Let go there and the page holds open while the dot and the wink play leapfrog (the dot hops over
// the wink, the wink ducks and slides under) until the new things are in; then they land as the logo and the page closes.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Platform, RefreshControl, StyleSheet, View } from 'react-native';
import Animated, {
  Easing, Extrapolation, interpolate, useAnimatedProps, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { LOGO } from '@/components/brand-data';
import { land, select, tap } from '@/lib/feedback';
import { motion, useTheme } from '@/theme';

/** Pulled this far, letting go refreshes. */
const MARK = 76;
/** How far the page stays open while it refreshes. */
const HOLD = 64;
/** The logo's height. */
const SIZE = 30;
/** One hop over the wink, and the least the leapfrog is shown: there and back, however quick the server was. */
const HOP_MS = 460;
const LEAST_MS = 2 * HOP_MS;
const LAND_MS = 220;

const K = SIZE / LOGO.h; // pt per unit of the artwork
const WINK = { x: 121.8, w: 108.2, length: 100 }; // the wink's box in the artwork, and a dash a little longer than its stroke
const DOT_GO = (LOGO.w - LOGO.h) * K; // the dot's way to the far side
const WINK_GO = WINK.x * K; // and the wink's way back under it
const LEAP = SIZE * 0.95;

// Plain values out here: a worklet copies what it closes over, and `motion` as a whole does not copy.
const OBJECT = motion.object;
const SETTLE = { duration: motion.screenMs, easing: motion.ease };
const HOP = { duration: HOP_MS, easing: Easing.inOut(Easing.quad) };
const LANDING = { duration: LAND_MS, easing: motion.ease };
const POP = { duration: 90 };

export type Pulling = {
  pull: SharedValue<number>; // how far the page is pulled past its top
  hold: SharedValue<number>; // how far it is held open while refreshing
  busy: SharedValue<boolean>; // refreshing
  hop: SharedValue<number>; // 0 the logo, 1 its mirror image: the dot has hopped over the wink
  pop: SharedValue<number>; // the logo's size as it reaches the mark
  offset: SharedValue<number>; // the scroll offset past the top (negative while pulled)
  dragging: SharedValue<boolean>; // a finger is on it
};

/**
 * Pull to refresh for one scroll view. Give `onScroll`, `held` (as a style) and `refreshControl` to an
 * Animated.ScrollView or Animated.FlatList, and the whole result to a <PullMascot> drawn over it. `refresh` is awaited.
 * Android's lists never scroll past their top, so the logo is never pulled there: `refreshControl` is the system's
 * pull to refresh on Android, in orange, and nothing on iOS.
 */
export function usePull(refresh: () => Promise<unknown>) {
  const reduced = useReducedMotion();
  const pull = useSharedValue(0);
  const hold = useSharedValue(0);
  const busy = useSharedValue(false);
  const hop = useSharedValue(0);
  const pop = useSharedValue(1);
  const armed = useSharedValue(false);
  const dragging = useSharedValue(false);
  const offset = useSharedValue(0);
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refreshControl = Platform.OS === 'android' ? (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        latest.current().catch(() => {}).finally(() => setRefreshing(false));
      }}
      colors={[colors.accent]}
      progressBackgroundColor={colors.surface}
    />
  ) : undefined;

  const run = useCallback(async () => {
    // No tap here: the knock at the mark already said it.
    AccessibilityInfo.announceForAccessibility('Refreshing');
    await Promise.all([latest.current().catch(() => {}), new Promise((done) => setTimeout(done, LEAST_MS))]);
    // They land as the logo, then the page closes and the wink is undrawn on the way.
    hop.set(withTiming(0, LANDING));
    hold.set(withDelay(LAND_MS, withTiming(0, SETTLE)));
    setTimeout(() => {
      tap();
      busy.set(false);
    }, LAND_MS);
  }, []);

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      dragging.set(true);
    },
    onScroll: (e) => {
      offset.set(e.contentOffset.y + e.contentInset.top);
      const y = Math.max(0, -e.contentOffset.y - e.contentInset.top);
      pull.set(y);
      // Only a finger arms it: a hard flick to the top bounces past the mark too.
      const now = dragging.get() && !busy.get() && y >= MARK;
      if (now === armed.get()) return;
      armed.set(now);
      if (!dragging.get()) return;
      if (now) pop.set(withSequence(withTiming(1.2, POP), withSpring(1, OBJECT)));
      scheduleOnRN(now ? land : select);
    },
    onEndDrag: () => {
      dragging.set(false);
      if (!armed.get()) return;
      armed.set(false);
      busy.set(true);
      hold.set(withTiming(HOLD, SETTLE));
      if (!reduced) hop.set(withRepeat(withTiming(1, HOP), -1, true));
      scheduleOnRN(run);
    },
  });
  const held = useAnimatedStyle(() => ({ transform: [{ translateY: hold.get() }] }));

  return { onScroll, held, pull, hold, busy, hop, pop, offset, dragging, refreshControl };
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Where a logo sits on the page at rest, in window points. */
type Place = { x: number; y: number; w: number; h: number };

/**
 * One logo, not two: the page's own logo (a Header's) is the one that drops into the gap a pull opens and goes back
 * when it closes. Give `logo` to the Header and `from` to the PullMascot. The Header's copy hides while the page is
 * pulled, and the mascot starts exactly over it.
 */
export function usePullLogo({ pull, hold, offset, dragging }: Pulling) {
  const [from, setFrom] = useState<Place | null>(null);
  const style = useAnimatedStyle(() => ({ opacity: pull.get() + hold.get() > 0 ? 0 : 1 }));
  const ref = useRef<ComponentRef<typeof View>>(null);
  // Taken back to where it sits with the page at rest, whatever the scroll and the hold were then. Measured again as
  // each drag starts: a safe area applied after the first layout (Friends) moves the logo without a new onLayout.
  const measure = useCallback(
    () => ref.current?.measureInWindow((x, y, w, h) => setFrom({ x, y: y + offset.get() - hold.get(), w, h })),
    [],
  );
  useAnimatedReaction(
    () => dragging.get(),
    (now, was) => {
      if (now && !was) scheduleOnRN(measure);
    },
  );
  return { from, logo: { ref, style, onLayout: measure } };
}
export type PullLogo = ReturnType<typeof usePullLogo>['logo'];

/**
 * The logo in the gap a pull opens, `top` pt down the screen (the scroll view's top, or the safe area's where the
 * page runs under the status bar). Nothing shows until the page is pulled. `ink` is the wink's colour.
 */
export function PullMascot({ pull, hold, busy, hop, pop, top, ink, from }: Pulling & { top: number; ink?: string; from?: Place | null }) {
  const { colors } = useTheme();
  // The row's own place in the window, so `from` (window points) can be turned into the row's.
  const row = useRef<ComponentRef<typeof View>>(null);
  const [at, setAt] = useState<{ x: number; y: number; w: number } | null>(null);
  const home = from && at ? { dx: from.x + from.w / 2 - at.x - at.w / 2, dy: from.y + from.h / 2 - at.y, k: from.h / SIZE } : null;
  const logo = useAnimatedStyle(() => {
    const gap = pull.get() + hold.get();
    if (home) {
      // From the page's logo (riding down with the page) to the middle of the gap, there by the time it holds open.
      const p = Math.min(1, gap / HOLD);
      return {
        opacity: gap > 0 ? 1 : 0,
        transform: [
          { translateX: home.dx * (1 - p) },
          { translateY: (home.dy + gap) * (1 - p) + (gap / 2) * p - SIZE / 2 },
          { scale: (home.k + (1 - home.k) * p) * pop.get() },
        ],
      };
    }
    return {
      opacity: interpolate(gap, [12, 40], [0, 1], Extrapolation.CLAMP),
      transform: [{ translateY: gap / 2 - SIZE / 2 }, { scale: (0.55 + 0.45 * Math.min(1, gap / MARK)) * pop.get() }],
    };
  });
  const dot = useAnimatedStyle(() => {
    const t = hop.get();
    const near = Math.min(t, 1 - t); // how close it is to the ground it left or lands on
    const squash = interpolate(near, [0, 0.04, 0.16], [0, 0.2, 0], Extrapolation.CLAMP);
    // Pulled past the mark, it stretches after the finger.
    const tug = busy.get() ? 0 : interpolate(pull.get(), [MARK, 2.5 * MARK], [0, 0.22], Extrapolation.CLAMP);
    return {
      transform: [
        { translateX: DOT_GO * t },
        { translateY: -LEAP * Math.sin(Math.PI * t) + (squash * SIZE) / 2 },
        { scaleX: 1 + squash - tug / 2 },
        { scaleY: 1 - squash + tug },
      ],
    };
  });
  // The wink ducks as the dot goes over, and slides under it to the other side.
  const wink = useAnimatedStyle(() => ({
    transform: [{ translateX: -WINK_GO * hop.get() }, { scaleY: 1 - 0.4 * Math.sin(Math.PI * hop.get()) }],
  }));
  const drawn = useAnimatedProps(() => ({
    strokeDashoffset: home ? 0 : WINK.length * (1 - (busy.get() ? 1 : Math.min(1, (pull.get() + hold.get()) / MARK))),
  }));

  return (
    <View
      ref={row} onLayout={() => row.current?.measureInWindow((x, y, w) => setAt({ x, y, w }))}
      pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.row, { top }]}
    >
      <Animated.View style={[s.logo, logo]}>
        <Animated.View style={[s.wink, wink]}>
          <Svg width={WINK.w * K} height={SIZE} viewBox={`${WINK.x} 0 ${WINK.w} ${LOGO.h}`}>
            <AnimatedPath
              d={LOGO.wink} fill="none" stroke={ink ?? colors.text} strokeWidth={LOGO.winkWidth} strokeLinecap="round"
              strokeDasharray={WINK.length} animatedProps={drawn}
            />
          </Svg>
        </Animated.View>
        <Animated.View style={[s.dot, { backgroundColor: colors.accent }, dot]} />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, height: 0, alignItems: 'center' },
  logo: { width: LOGO.w * K, height: SIZE },
  dot: { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  // It ducks towards its own feet: the stroke ends two thirds of the way down the logo.
  wink: { position: 'absolute', left: WINK.x * K, top: 0, transformOrigin: '50% 67%' },
});
