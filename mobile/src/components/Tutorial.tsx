// The tutorial after onboarding (and Profile > Replay tutorial): the app itself, dimmed, with one thing lit at a time
// and a card beside it saying what it is. Two of the steps are done by tapping the lit thing, which is the real one:
// the Board tab, and at the end the button that films your first shot. Skip tutorial ends it from any card.
// The steps and the sums are in lib/tour.ts. Mounted over the whole app by app/_layout while me.tutorial is 'due'.
import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat,
  withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import Photos from '../../modules/photos';
import { useLaunching } from '@/components/brand';
import { tabAgain, useBack } from '@/components/chrome';
import { Button, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { select, success, tap } from '@/lib/feedback';
import { cardAt, hole, STEPS, tabHole, tabRects, type Rect, type Spot, type Step } from '@/lib/tour';
import { control, edge, FIXED_MAX_SCALE, motion, radius, scrim, shadow, space, type, useTheme } from '@/theme';

// ---------- what a page lends ----------

type Node = { getBoundingClientRect(): { x: number; y: number; width: number; height: number } };
const nodes: Partial<Record<Spot, Node | null>> = {};
const refs: Partial<Record<Spot, (node: Node | null) => void>> = {};

/**
 * The ref of the view a step lights up: `<View ref={spot('deck')} collapsable={false}>`. The same function every
 * render, so React sets it once. It costs nothing while no tutorial is up: the view is only measured during one.
 */
export const spot = (id: Spot) =>
  (refs[id] ??= (node) => {
    nodes[id] = node;
  });

// ---------- the sums on the UI thread ----------

/** A rounded rectangle as a path, grown by `out` on every side. Above `cut`: a worklet is not hoisted on the UI thread. */
function round(x: number, y: number, w: number, h: number, r: number, out: number) {
  'worklet';
  const X = x - out, Y = y - out, W = w + 2 * out, H = h + 2 * out;
  const R = Math.max(0, Math.min(r + out, W / 2, H / 2));
  return `M${X + R} ${Y}H${X + W - R}A${R} ${R} 0 0 1 ${X + W} ${Y + R}V${Y + H - R}A${R} ${R} 0 0 1 ${X + W - R} ${Y + H}H${X + R}A${R} ${R} 0 0 1 ${X} ${Y + H - R}V${Y + R}A${R} ${R} 0 0 1 ${X + R} ${Y}Z`;
}
/** The whole screen with the hole cut out of it (filled even-odd). */
function cut(sw: number, sh: number, x: number, y: number, w: number, h: number, r: number) {
  'worklet';
  return `M0 0H${sw}V${sh}H0Z${round(x, y, w, h, r, 0)}`;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Read out here: a worklet that reads `motion` copies all of it.
const SNAP = motion.snap;
const EASE = motion.ease;
const SCREEN_MS = motion.screenMs;
const SWAP_MS = motion.swapMs;
const WAVE_MS = 1600; // one ring leaving the lit thing
const WAVE = 14; // how far it gets, in pt
const TAIL = 14; // the card's pointer: a square on its corner
const TABS = ['/', '/camera', '/board', '/friends'];
const LAST = STEPS.length - 1;
/** Steps that start on a page as it opens: at its top, with nothing open over it. */
const FRESH = new Set(['welcome', 'board', 'film']);
const LOOK_MS = 120; // how often the lit thing is measured again (a page still loading moves it)
const TRIES = 6; // looks before a step whose thing is not on the page is passed over
const HELP_AFTER = 2; // taps beside the lit thing before the card offers to do it for you
const GLASS = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;

type Lit = Rect & { r: number };
type Shown = { i: number; lit: Lit | null };
const same = (a: Lit | null, b: Lit | null) =>
  a === b || (!!a && !!b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 1);

export function Tutorial() {
  const { setMe } = useStore();
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const path = usePathname();
  const launching = useLaunching();
  const reduced = useReducedMotion();

  const [settled, setSettled] = useState(false); // the page under it has had a moment: nothing is lit mid-arrival
  const [index, setIndex] = useState(0); // the step wanted
  const [shown, setShown] = useState<Shown | null>(null); // the step on screen: the wanted one, once its thing is found
  const [cardH, setCardH] = useState(0);
  const [misses, setMisses] = useState(0);
  const [reader, setReader] = useState(false);
  const [tabs, setTabs] = useState<Rect[] | null>(null); // the tab bar's buttons, as the phone gives them
  const [leaving, setLeaving] = useState(false);

  // The hole, the card's top and its pointer, on the UI thread. The hole starts shut, mid-screen.
  const x = useSharedValue(width / 2);
  const y = useSharedValue(height / 2);
  const w = useSharedValue(0);
  const h = useSharedValue(0);
  const r = useSharedValue(0);
  const cardY = useSharedValue(0);
  const tailX = useSharedValue(0);
  const show = useSharedValue(0); // the whole of it, fading in and out
  const wave = useSharedValue(0); // the ring leaving a thing to tap, 0 to 1 and again
  const knock = useSharedValue(0); // a tap beside it: the ring jumps once
  const placed = useRef(false);

  useEffect(() => {
    if (launching) return;
    const timer = setTimeout(() => setSettled(true), 500);
    return () => clearTimeout(timer);
  }, [launching]);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader, () => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);

  // Over the tabs only: a screen pushed over them (a tapped notification's reel) takes the tutorial down until it closes.
  const up = settled && TABS.includes(path);
  const on = up && !leaving; // while it fades out it is still drawn, but finds and moves nothing
  const step = STEPS[index];
  // Asked once the tabs are up (at launch the bar is not there yet), and again at each step until the phone answers.
  useEffect(() => {
    if (!on || tabs) return;
    Photos.tabFrames?.().then(
      (frames) => frames.length === TABS.length && setTabs(frames.map(([fx, fy, fw, fh]) => ({ x: fx, y: fy, w: fw, h: fh }))),
      () => {},
    );
  }, [on, index]);

  /** Where a step's thing is now. Null: not on the page (yet). `lit` null: the step lights nothing. */
  const place = (s: Step): { lit: Lit | null } | null => {
    if (s.tab != null) {
      // Android's bar is Material 3's, 80 dp tall to the classic iOS bar's 49: its buttons' middles sit 16 dp higher.
      const bar = tabs ?? tabRects(width, height, safe.bottom + (Platform.OS === 'android' ? 16 : 0), GLASS);
      return { lit: hole(tabHole(bar[s.tab], bar[1].x - bar[0].x), s, width, height) };
    }
    if (!s.spot) return { lit: null };
    const b = nodes[s.spot]?.getBoundingClientRect();
    const seen = !!b && b.width > 0 && b.height > 0 && b.y + b.height / 2 > 0 && b.y < height && b.x < width && b.x + b.width > 0;
    if (!seen) return null;
    const lit = hole({ x: b.x, y: b.y, w: b.width, h: b.height }, s, width, height);
    // A hole cut short (the board) leaves the card its room below, on a small phone and at large text too.
    if (s.maxH && cardH) lit.h = Math.max(4 * space.xl, Math.min(lit.h, height - safe.bottom - cardH - lit.y - 2 * space.l));
    return { lit };
  };

  const finish = () => {
    if (leaving) return;
    setLeaving(true);
    success();
    show.set(withTiming(0, { duration: reduced ? 0 : SCREEN_MS, easing: EASE }));
    setTimeout(() => setMe({ tutorial: 'done' }), reduced ? 0 : SCREEN_MS);
  };
  const to = (i: number) => {
    setMisses(0);
    setIndex(i);
  };
  /** On to the next step, past any whose thing is not on this page (no Vote button once the board is final). */
  const next = () => {
    let i = index + 1;
    while (i < LAST && STEPS[i].route === path && !place(STEPS[i])) i++;
    to(i);
  };

  // The step wanted: be on its page, find its thing, and keep looking, since a page that is still loading moves it.
  useEffect(() => {
    if (!on) return;
    if (step.goal && path === step.goal) {
      // The lit thing was tapped, and the app went where it goes.
      if (index === LAST) return finish();
      select();
      return to(index + 1);
    }
    if (path !== step.route) return router.navigate(step.route);
    if (FRESH.has(step.id)) tabAgain(step.route === '/' ? 'index' : 'board');
    let tries = 0; // looks since it was last there: a thing that goes away (the board went final) is passed over too
    const look = () => {
      const at = place(step);
      if (at) {
        tries = 0;
        setShown((was) => (was && was.i === index && same(was.lit, at.lit) ? was : { i: index, lit: at.lit }));
      } else if (++tries > TRIES) {
        if (index < LAST) to(index + 1);
        // Nothing to film right now: the last card stands alone.
        else setShown((was) => (was?.i === index && !was.lit ? was : { i: index, lit: null }));
      }
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [on, index, path, tabs, width, height, cardH]);

  // The hole goes to what is lit. With nothing lit it shuts where it was.
  const lit = shown?.lit ?? null;
  const centre = useRef({ x: width / 2, y: height / 2 });
  useEffect(() => {
    if (!shown) return;
    if (lit) centre.current = { x: lit.x + lit.w / 2, y: lit.y + lit.h / 2 };
    const at = lit ?? { x: centre.current.x, y: centre.current.y, w: 0, h: 0, r: 0 };
    const jump = reduced || !placed.current;
    x.set(jump ? at.x : withSpring(at.x, SNAP));
    y.set(jump ? at.y : withSpring(at.y, SNAP));
    w.set(jump ? at.w : withSpring(at.w, SNAP));
    h.set(jump ? at.h : withSpring(at.h, SNAP));
    r.set(jump ? at.r : withSpring(at.r, SNAP));
  }, [shown]);

  // The card goes across the hole from the middle of the screen, its pointer under (or over) the lit thing.
  const at = cardAt(lit, cardH, safe.top, height - safe.bottom);
  const cardW = width - 2 * space.side;
  const point = Math.max(radius.card, Math.min((lit ? lit.x + lit.w / 2 : width / 2) - space.side - TAIL / 2, cardW - radius.card - TAIL));
  useEffect(() => {
    if (!shown || !cardH) return;
    const jump = reduced || !placed.current;
    cardY.set(jump ? at.y : withSpring(at.y, SNAP));
    tailX.set(jump ? point : withSpring(point, SNAP));
    if (!placed.current) {
      placed.current = true;
      show.set(withTiming(1, { duration: reduced ? 0 : SCREEN_MS, easing: EASE }));
    }
  }, [shown, cardH, at.y, point]);

  // A thing to tap sends out rings, like Make my reel after 9. Still under Reduce Motion.
  const card = shown ? STEPS[shown.i] : null;
  const tappable = !!card?.goal && !!lit;
  useEffect(() => {
    cancelAnimation(wave);
    wave.set(0);
    if (on && tappable && !reduced) wave.set(withRepeat(withTiming(1, { duration: WAVE_MS, easing: Easing.out(Easing.quad) }), -1));
  }, [on, tappable, shown?.i, reduced]);
  // Back from a screen that was pushed over the tabs: it fades in again.
  useEffect(() => {
    if (!up) show.set(0);
    else if (placed.current && !leaving) show.set(withTiming(1, { duration: reduced ? 0 : SCREEN_MS, easing: EASE }));
  }, [up]);
  useEffect(() => {
    if (card) AccessibilityInfo.announceForAccessibility(`${card.title}. ${card.line}`);
  }, [shown?.i]);

  const dim = useAnimatedProps(() => ({ d: cut(width, height, x.get(), y.get(), w.get(), h.get(), r.get()) }));
  const ring = useAnimatedProps(() => ({ d: round(x.get(), y.get(), w.get(), h.get(), r.get(), 1 + 6 * knock.get()) }));
  const rings = useAnimatedProps(() => ({
    d: round(x.get(), y.get(), w.get(), h.get(), r.get(), 1 + WAVE * wave.get()),
    strokeOpacity: 0.7 * (1 - wave.get()),
  }));
  const fade = useAnimatedStyle(() => ({ opacity: show.get() }));
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: cardY.get() }] }));
  const pointed = useAnimatedStyle(() => ({ transform: [{ translateX: tailX.get() }, { rotate: '45deg' }] }));
  // Android's back button is Skip tutorial: going back under it would leave it pointing at a page that has gone.
  useBack(!leaving, finish);

  // Until the first card is up, touches stop here: nothing under it is pressed in the half second before it shows.
  if (!up || !shown || !card) return TABS.includes(path) && !leaving ? <View onStartShouldSetResponder={() => true} style={StyleSheet.absoluteFill} /> : null;

  const busy = shown.i !== index; // the next step is being found: the card's buttons wait
  // A tap beside the lit thing: the ring jumps, and after a couple the card offers to do it.
  const miss = () => {
    if (!tappable) return;
    tap();
    setMisses((n) => n + 1);
    if (!reduced) knock.set(withSequence(withTiming(1, { duration: 80, easing: EASE }), withSpring(0, SNAP)));
  };
  // A step done by tapping the lit thing shows no button, unless VoiceOver is on (the hole is not something it can
  // find), there is nothing lit to tap, or the taps keep missing (not on the last card: Not now is already the way out).
  const helped = !card.goal || reader || !lit || (misses >= HELP_AFTER && shown.i < LAST);
  const act = () => {
    if (busy) return;
    if (shown.i === LAST) finish();
    else if (card.goal) router.navigate(card.goal);
    else next();
  };
  const blocks = { onStartShouldSetResponder: () => true, onResponderRelease: miss, accessible: false } as const;

  return (
    <Animated.View accessibilityViewIsModal pointerEvents={leaving ? 'none' : 'box-none'} style={[StyleSheet.absoluteFill, fade]}>
      <Svg pointerEvents="none" width={width} height={height} style={StyleSheet.absoluteFill}>
        <AnimatedPath animatedProps={dim} fill={isDark ? scrim.dark : scrim.light} fillRule="evenodd" />
        {tappable && <AnimatedPath animatedProps={rings} fill="none" stroke={colors.accent} strokeWidth={2} />}
        {!!lit && (
          <AnimatedPath
            animatedProps={ring} fill="none"
            stroke={tappable ? colors.accent : edge.cream} strokeWidth={tappable ? 2 : StyleSheet.hairlineWidth}
          />
        )}
      </Svg>
      {/* Touches: only a thing to tap lets them through, and only where it is. */}
      {tappable && lit ? (
        <>
          <View {...blocks} style={[s.block, { top: 0, height: lit.y }]} />
          <View {...blocks} style={[s.block, { top: lit.y + lit.h, bottom: 0 }]} />
          <View {...blocks} style={[s.block, { top: lit.y, height: lit.h, right: undefined, width: lit.x }]} />
          <View {...blocks} style={[s.block, { top: lit.y, height: lit.h, left: lit.x + lit.w }]} />
        </>
      ) : (
        <View {...blocks} style={StyleSheet.absoluteFill} />
      )}
      <Animated.View
        onLayout={(e) => setCardH(Math.round(e.nativeEvent.layout.height))}
        style={[s.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadow, moved]}
      >
        {at.side !== 'middle' && (
          <Animated.View style={[s.tail, at.side === 'above' ? s.tailDown : s.tailUp, { backgroundColor: colors.surface }, pointed]} />
        )}
        <View
          accessible accessibilityRole="progressbar" accessibilityLabel={`Tutorial, step ${shown.i + 1} of ${STEPS.length}`} style={s.parts}
        >
          {STEPS.map((p, i) => (
            <View key={p.id} style={[s.part, { backgroundColor: i <= shown.i ? colors.accent : colors.fill }]} />
          ))}
        </View>
        {/* The words cut in, as a page of onboarding does; the card and the hole are what move. */}
        {/* On a step done by tapping the lit thing, Switch Control and a keyboard do it from the words. */}
        <Animated.View
          key={card.id} entering={reduced ? undefined : FadeIn.duration(SWAP_MS)} style={s.words}
          accessible={!helped} accessibilityRole={helped ? undefined : 'button'} onAccessibilityTap={helped ? undefined : act}
        >
          <Text variant="title" accessibilityRole="header" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{card.title}</Text>
          <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>{!lit && card.alone ? card.alone : card.line}</Text>
        </Animated.View>
        <View style={s.row}>
          {shown.i === LAST && helped ? <View /> : (
            <Button variant="quiet" title={shown.i === LAST ? 'Not now' : 'Skip tutorial'} onPress={finish} accessibilityHint="Ends the tutorial" style={s.skip} />
          )}
          {helped && <Button title={card.button} onPress={act} style={s.next} />}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  block: { position: 'absolute', left: 0, right: 0 },
  card: {
    position: 'absolute', top: 0, left: space.side, right: space.side, padding: space.xl, paddingBottom: space.l, gap: space.l,
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
  },
  tail: { position: 'absolute', left: 0, width: TAIL, height: TAIL, borderRadius: 3 },
  tailUp: { top: -TAIL / 2 },
  tailDown: { bottom: -TAIL / 2 },
  parts: { flexDirection: 'row', gap: space.xs },
  part: { flex: 1, height: 4, borderRadius: 2 },
  words: { gap: space.s },
  // Room for three lines, so the card is one height from step to step and only moves when the lit thing does.
  line: { minHeight: type.body.lineHeight * 3 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: control.pill },
  skip: { marginLeft: -space.m }, // the words, not their tap area, sit on the card's margin
  next: { alignSelf: 'auto', minHeight: control.pill },
});
