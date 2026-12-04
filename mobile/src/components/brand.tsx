// The brand: the logo (a dot and a wink), the RUSHES wordmark, and Launch, which turns one into the other each time
// the app opens. The shapes are in brand-data.ts (scripts/brand.mjs makes it from the artwork in assets/brand).
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { AppState, StyleSheet, useWindowDimensions, View, type HostInstance } from 'react-native';
import Animated, {
  Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay,
  withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { ARMS, LETTERS, LOGO, MORPH, WORD } from '@/components/brand-data';
import { motion, useTheme } from '@/theme';

// ---------- what Launch and the wordmark it lands on share ----------

const launch = {
  playing: true, // from the first frame: the native splash screen hands over to Launch
  mark: null as { ref: RefObject<HostInstance | null>; width: number } | null,
  subs: new Set<() => void>(),
};
const setPlaying = (playing: boolean) => {
  launch.playing = playing;
  launch.subs.forEach((tell) => tell());
};
const subscribe = (tell: () => void) => {
  launch.subs.add(tell);
  return () => {
    launch.subs.delete(tell);
  };
};
/** True while the launch animation covers the app. */
export const useLaunching = () => useSyncExternalStore(subscribe, () => launch.playing);

// ---------- the still marks ----------

/**
 * RUSHES, `width` pt wide (4.8 times its height). With `launch` it is where the launch animation lands: one per
 * screen, hidden until the animated wordmark has arrived on top of it.
 */
export function Wordmark({ width, launch: lands }: { width: number; launch?: boolean }) {
  const { colors } = useTheme();
  const hidden = useLaunching() && lands;
  const ref = useRef<HostInstance>(null);
  const height = (width * WORD.h) / WORD.w;

  useEffect(() => {
    if (!lands) return;
    const mark = { ref, width };
    launch.mark = mark;
    return () => {
      if (launch.mark === mark) launch.mark = null;
    };
  }, [lands, width]);

  return (
    <View ref={ref} collapsable={false} accessible accessibilityRole="header" accessibilityLabel="Rushes" style={{ width, height, opacity: hidden ? 0 : 1 }}>
      <Svg width={width} height={height} viewBox={`0 0 ${WORD.w} ${WORD.h}`}>
        {LETTERS.map((letter, i) => <Path key={i} d={letter.d} fill={colors.accent} fillRule="evenodd" />)}
      </Svg>
    </View>
  );
}

/** The logo: the orange dot and the wink, `height` pt tall (2.3 times as wide). `ink` is the wink's colour (default the text colour). */
export function Logo({ height, ink }: { height: number; ink?: string }) {
  const { colors } = useTheme();
  return (
    <Svg width={(height * LOGO.w) / LOGO.h} height={height} viewBox={`0 0 ${LOGO.w} ${LOGO.h}`}>
      <Circle cx={50} cy={50} r={50} fill={colors.accent} />
      <Path d={LOGO.wink} fill="none" stroke={ink ?? colors.text} strokeWidth={LOGO.winkWidth} strokeLinecap="round" />
    </Svg>
  );
}

// ---------- the launch ----------

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The logo's width in pt on the native splash screen (imageWidth in app.config.js): Launch starts as that picture. */
const SPLASH = 124;
const K = SPLASH / LOGO.w; // pt per unit
const W = WORD.w * K;
const H = WORD.h * K;
const ROOM = 60; // units of air round the morph, which overshoots the wordmark's box
const OX = (WORD.w - LOGO.w) / 2; // the logo starts centred in the wordmark's box
const HOLD = 80; // ms on the still logo before it moves (the native splash already held it while the app loaded)
const END = 1260; // the morph's length in timeline ms: the times below are all on this timeline
const SPEED = 1.5; // it plays this much faster than written, 840 ms
const R_DONE = 510; // from here the true letters stand in for the morphed dot and wink
const S_DONE = 580;
const AWAY_MS = 10 * 60_000; // back after this long in the background, the app opens with the launch again

const c01 = (v: number) => {
  'worklet';
  return Math.min(1, Math.max(0, v));
};
/** How far through a move that starts at `at` ms and takes `ms`. */
const seg = (t: number, at: number, ms: number) => {
  'worklet';
  return c01((t - at) / ms);
};
const outCubic = (u: number) => {
  'worklet';
  return 1 - (1 - u) ** 3;
};
const inOutCubic = (u: number) => {
  'worklet';
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
};
/** Ease out past the end and back: `s` is how far past. */
const outBack = (u: number, s: number) => {
  'worklet';
  return 1 + (s + 1) * (u - 1) ** 3 + s * (u - 1) ** 2;
};
/** The wind-up before anything moves: 0, up to 1, back to 0. */
const windUp = (t: number) => {
  'worklet';
  return Math.sin(Math.PI * seg(t, 0, 220));
};

/** The outline `p` of the way from one point list to another; `squash` flattens the first about (cx, cy) and shoves it right. */
function between(a: number[], b: number[], p: number, cx: number, cy: number, squash: number) {
  'worklet';
  let d = '';
  for (let i = 0; i < a.length; i += 2) {
    const x = cx + (a[i] - cx) * (1 + 0.08 * squash) + 5 * squash;
    const y = cy + (a[i + 1] - cy) * (1 - 0.08 * squash);
    d += `${i ? 'L' : 'M'}${(x + (b[i] - x) * p).toFixed(1)} ${(y + (b[i + 1] - y) * p).toFixed(1)}`;
  }
  return `${d}Z`;
}

/**
 * Where letter `i` of RUSHES is at `t` ms: shift in units, stretch along the line, size, extra lean in degrees,
 * opacity. R and the first S are the morphed dot and wink until they are done; U squeezes out of the R; H, E and the
 * last S rush in from the left, stretched and leaning, and brake.
 */
function pose(i: number, t: number) {
  'worklet';
  if (i === 0 || i === 2) return { tx: 0, sx: 1, size: 1, lean: 0, opacity: t >= (i ? S_DONE : R_DONE) ? 1 : 0 };
  if (i === 1) {
    const u = seg(t, 290, 300);
    return { tx: -30 * (1 - outCubic(u)), sx: 1, size: 0.35 + 0.65 * outBack(u, 1.8), lean: 0, opacity: seg(t, 290, 70) };
  }
  if (i === 4) return { tx: -18 * (1 - outCubic(seg(t, 760, 200))), sx: 1, size: 1, lean: 0, opacity: seg(t, 790, 110) };
  const at = i === 3 ? 480 : 820;
  const u = seg(t, at, 300);
  const rest = 1 - outCubic(u);
  return { tx: -(i === 3 ? 70 : 60) * (1 - outBack(u, i === 3 ? 1.5 : 1.7)), sx: 1 + 0.45 * rest, size: 1, lean: -14 * rest, opacity: seg(t, at, 80) };
}

/** One letter of the wordmark in its place. `ghost` is the faint copy that trails the last S, `lag` ms behind. */
function Letter({ i, t, lag = 0, ghost }: { i: number; t: SharedValue<number>; lag?: number; ghost?: boolean }) {
  const { colors } = useTheme();
  const letter = LETTERS[i];
  const moving = useAnimatedStyle(() => {
    const now = t.get() - lag;
    const at = pose(i, now);
    return {
      opacity: at.opacity * (ghost ? 0.3 * (1 - seg(now, 940, 150)) : 1),
      transform: [{ translateX: at.tx * K }, { skewX: `${at.lean}deg` }, { scaleX: at.sx * at.size }, { scaleY: at.size }],
    };
  });
  return (
    <Animated.View style={[s.letter, { left: letter.x * K, top: letter.y * K, width: letter.w * K, height: letter.h * K }, moving]}>
      <Svg width={letter.w * K} height={letter.h * K} viewBox={`${letter.x} ${letter.y} ${letter.w} ${letter.h}`}>
        <Path d={letter.d} fill={colors.accent} fillRule="evenodd" />
      </Svg>
    </Animated.View>
  );
}

/** One of the three speed lines that shoot out of the H and pull back to become the E's arms. */
function Arm({ arm, t }: { arm: (typeof ARMS)[number]; t: SharedValue<number> }) {
  const { colors } = useTheme();
  const moving = useAnimatedStyle(() => {
    const now = t.get();
    return {
      width: (arm.right - arm.left) * K * outCubic(seg(now, 600, 150)) * (2.3 - 1.3 * inOutCubic(seg(now, 750, 170))),
      opacity: 1 - seg(now, 900, 70),
    };
  });
  return <Animated.View style={[s.arm, { left: arm.left * K, top: arm.y * K, height: arm.h * K, borderRadius: (arm.h * K) / 2, backgroundColor: colors.accent }, moving]} />;
}

/**
 * Over everything, each time the app opens (and on coming back after ten minutes away): the splash screen's logo
 * winds up, the dot becomes the R and the wink flies in as the S, the other letters rush in, and RUSHES flies to the
 * screen's own wordmark (`<Wordmark launch>`: Home's top bar, the first page of onboarding) as the ground clears. A
 * screen without one just appears as the wordmark fades. `start` is false until the app has something to show.
 * With Reduce Motion the finished wordmark stands for a moment and the ground fades.
 */
export function Launch({ start }: { start: boolean }) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const playing = useLaunching();
  const [leaving, setLeaving] = useState(false);
  const t = useSharedValue(0);
  const fly = useSharedValue(0); // 0 in the middle of the screen, 1 on the screen's wordmark (or gone)
  const veil = useSharedValue(1); // the ground
  const goal = useSharedValue({ x: 0, y: 0, k: 1.12, lands: false });

  useEffect(() => {
    let left = 0;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') left = Date.now();
      else if (state === 'active' && left && Date.now() - left > AWAY_MS && !launch.playing) setPlaying(true);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!start || !playing) return;
    setLeaving(false);
    fly.set(0);
    veil.set(1);
    const landed = () => setPlaying(false);
    const leave = () => {
      const go = (x?: number, y?: number, w?: number) => {
        setLeaving(true);
        goal.set(w === undefined || x === undefined || y === undefined
          ? { x: 0, y: 0, k: 1.12, lands: false }
          : { x: x + w / 2 - width / 2, y: y + (w * WORD.h) / WORD.w / 2 - height / 2, k: w / W, lands: true });
        veil.set(withTiming(0, { duration: motion.screenMs, easing: motion.ease, reduceMotion: ReduceMotion.Never }));
        fly.set(withSpring(1, motion.object, () => scheduleOnRN(landed)));
      };
      const mark = launch.mark;
      if (mark?.ref.current) mark.ref.current.measureInWindow((x, y) => go(x, y, mark.width));
      else go();
    };
    if (reduced) {
      t.set(END);
      const wait = setTimeout(leave, 300);
      return () => clearTimeout(wait);
    }
    t.set(0);
    t.set(withDelay(HOLD, withTiming(END, { duration: END / SPEED, easing: Easing.linear }, (done) => {
      if (done) scheduleOnRN(leave);
    })));
  }, [start, playing]);

  const rD = useDerivedValue(() => {
    const now = t.get();
    return between(MORPH.dot, MORPH.r, outBack(seg(now, 130, 380), 1.2), OX + 50, 50, windUp(now))
      + between(MORPH.holeFrom, MORPH.hole, outCubic(seg(now, 280, 230)), 0, 0, 0);
  });
  const sD = useDerivedValue(() => {
    const now = t.get();
    return between(MORPH.wink, MORPH.s, inOutCubic(seg(now, 180, 400)), OX + 176, 45, windUp(now));
  });
  const dot = useAnimatedProps(() => ({ d: rD.get(), opacity: t.get() < R_DONE ? 1 : 0 }));
  const wink = useAnimatedProps(() => ({ d: sD.get(), opacity: t.get() < S_DONE ? 1 : 0 }));
  // The wink turns orange on its way.
  const dye = useAnimatedProps(() => ({ d: sD.get(), opacity: t.get() < S_DONE ? seg(t.get(), 320, 200) : 0 }));

  const ground = useAnimatedStyle(() => ({ opacity: veil.get() }));
  const flying = useAnimatedStyle(() => {
    const p = fly.get();
    const to = goal.get();
    return {
      opacity: to.lands ? 1 : 1 - c01(p),
      transform: [{ translateX: to.x * p }, { translateY: to.y * p }, { scale: 1 + (to.k - 1) * p }],
    };
  });
  // Back on its heels for the wind-up, forward while the letters rush in, upright with one small rock at the end.
  const leaning = useAnimatedStyle(() => {
    const now = t.get();
    const lean = 3 * windUp(now) - 5 * outCubic(seg(now, 170, 250)) * (1 - outBack(seg(now, 1000, 260), 3));
    return { transform: [{ skewX: `${lean}deg` }] };
  });

  if (!playing) return null;
  return (
    <View pointerEvents={leaving ? 'none' : 'auto'} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }, ground]} />
      <Animated.View style={[s.stage, { left: (width - W) / 2, top: (height - H) / 2 }, flying]}>
        <Animated.View style={[StyleSheet.absoluteFill, s.heel, leaning]}>
          <Svg
            width={(WORD.w + 2 * ROOM) * K}
            height={(WORD.h + 2 * ROOM) * K}
            viewBox={`${-ROOM} ${-ROOM} ${WORD.w + 2 * ROOM} ${WORD.h + 2 * ROOM}`}
            style={s.morph}
          >
            <AnimatedPath animatedProps={dot} fill={colors.accent} fillRule="evenodd" />
            <AnimatedPath animatedProps={wink} fill={colors.text} />
            <AnimatedPath animatedProps={dye} fill={colors.accent} />
          </Svg>
          <Letter i={0} t={t} />
          <Letter i={2} t={t} />
          <Letter i={1} t={t} />
          <Letter i={3} t={t} />
          {ARMS.map((arm, i) => <Arm key={i} arm={arm} t={t} />)}
          <Letter i={4} t={t} />
          <Letter i={5} t={t} lag={70} ghost />
          <Letter i={5} t={t} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  stage: { position: 'absolute', width: W, height: H },
  heel: { transformOrigin: 'center bottom' },
  morph: { position: 'absolute', left: -ROOM * K, top: -ROOM * K },
  letter: { position: 'absolute', transformOrigin: 'left bottom' },
  arm: { position: 'absolute' },
});
