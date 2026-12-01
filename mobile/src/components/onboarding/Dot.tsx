import { useRef, useState, type RefObject } from 'react';
import { StyleSheet, type HostInstance } from 'react-native';
import Animated, {
  cancelAnimation, Easing, interpolateColor, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';

import { motion, useTheme } from '@/theme';

type Rect = { x: number; y: number; w: number; h: number };
/** Where the dot should be: centre, size, and whether it is a hollow ring. `scale` only grows it (the flood). */
export type Shape = { x: number; y: number; w: number; h: number; ring?: boolean; scale?: number };
export type Frame = { shape: Shape; delay?: number; quick?: boolean };

const RING_STROKE = 3;
const never = ReduceMotion.Never;
const half = { duration: motion.fadeMs / 2, reduceMotion: never };

/** Reduce Motion: hold, then jump halfway through a fade, while the dot is invisible. */
const jumpHalfway = (t: number) => {
  'worklet';
  return t < 0.5 ? 0 : 1;
};

/** A view's frame in the stage's coordinates, re-measured whenever its layout changes. */
export function useStageRect(stage: RefObject<HostInstance | null>) {
  const ref = useRef<HostInstance>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const onLayout = () => {
    if (stage.current) ref.current?.measureLayout(stage.current, (x, y, w, h) => setRect({ x, y, w, h }));
  };
  return { ref, rect, onLayout };
}

/**
 * The one orange dot of onboarding and its two copies (page 2's bullets). The screen drives it with
 * `play`; it never unmounts. With Reduce Motion it fades out, jumps and fades back in instead of moving,
 * and never wobbles.
 */
export function useDot() {
  const reduced = useReducedMotion();
  const x = useSharedValue(-40);
  const y = useSharedValue(-40);
  const w = useSharedValue(12);
  const h = useSharedValue(12);
  const ring = useSharedValue(0);
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1); // pulses and blinks
  const fade = useSharedValue(1); // Reduce Motion's cross-fade, apart so a pulse or blink cannot cancel it
  const shakeX = useSharedValue(0);
  const copies = [
    { x: useSharedValue(-40), y: useSharedValue(-40) },
    { x: useSharedValue(-40), y: useSharedValue(-40) },
  ];
  const copiesOpacity = useSharedValue(0);
  const copiesOut = useRef(false);

  const anim = (to: number, quick?: boolean) =>
    quick
      ? withTiming(to, { duration: 90, reduceMotion: never })
      : reduced
        ? withTiming(to, { duration: motion.fadeMs, easing: jumpHalfway, reduceMotion: never })
        : withSpring(to, { ...motion.spring, reduceMotion: never });

  const seq = (sv: SharedValue<number>, frames: Frame[], pick: (s: Shape) => number) => {
    sv.value = withSequence(never, ...frames.map((f) => withDelay(f.delay ?? 0, anim(pick(f.shape), f.quick), never)));
  };

  /** Total time a list of frames takes, roughly: delays plus a settle per frame. */
  const duration = (frames: Frame[]) => frames.reduce((t, f) => t + (f.delay ?? 0) + (f.quick ? 90 : 380), 0);

  /** Calm the dot: stop pulses, blinks and shakes. */
  const still = () => {
    cancelAnimation(opacity);
    opacity.value = withTiming(1, { duration: 120, reduceMotion: never });
    shakeX.value = 0;
  };

  /** Move through the frames in order. With `instant`, jump to the last one (resuming a page). */
  const play = (frames: Frame[], instant = false) => {
    still();
    const last = frames[frames.length - 1].shape;
    if (instant) {
      x.value = last.x; y.value = last.y; w.value = last.w; h.value = last.h;
      ring.value = last.ring ? 1 : 0; scale.value = last.scale ?? 1;
    } else {
      seq(x, frames, (s) => s.x);
      seq(y, frames, (s) => s.y);
      seq(w, frames, (s) => s.w);
      seq(h, frames, (s) => s.h);
      seq(ring, frames, (s) => (s.ring ? 1 : 0));
      seq(scale, frames, (s) => s.scale ?? 1);
      // Reduce Motion: each frame fades out, jumps while invisible (see `anim`) and fades back in.
      if (reduced && !frames[0].quick) {
        fade.value = withSequence(never, ...frames.flatMap((f) => [withDelay(f.delay ?? 0, withTiming(0, half), never), withTiming(1, half)]));
      }
    }
    // Copies that are out (page 2) fly back into the dot on its first move and vanish there (or fade with it).
    if (copiesOut.current) {
      copiesOut.current = false;
      const first = frames[0];
      for (const c of copies) {
        c.x.value = withDelay(first.delay ?? 0, anim(first.shape.x), never);
        c.y.value = withDelay(first.delay ?? 0, anim(first.shape.y), never);
      }
      copiesOpacity.value = reduced
        ? withDelay(first.delay ?? 0, withTiming(0, half), never)
        : withDelay((first.delay ?? 0) + 260, withTiming(0, { duration: 120, reduceMotion: never }), never);
    }
    return instant ? 0 : duration(frames);
  };

  /** Page 2: the dot splits; one copy flies to each point, starting from where the dot is. With Reduce Motion they fade in there. */
  const split = (from: Shape, points: { x: number; y: number }[], delay: number, instant = false) => {
    copiesOut.current = true;
    const placed = instant || reduced;
    copies.forEach((c, i) => {
      const p = points[i];
      if (!p) return;
      c.x.value = placed ? p.x : from.x;
      c.y.value = placed ? p.y : from.y;
      if (!placed) {
        c.x.value = withDelay(delay + i * 90, anim(p.x), never);
        c.y.value = withDelay(delay + i * 90, anim(p.y), never);
      }
    });
    copiesOpacity.value = instant ? 1 : withDelay(delay, withTiming(1, { duration: reduced ? motion.fadeMs : 0, reduceMotion: never }), never);
  };

  /** Page 1: a slow record-light pulse. */
  const pulse = (delay: number) => {
    opacity.value = withDelay(delay, withRepeat(withSequence(
      withTiming(0.25, { duration: 700, easing: Easing.inOut(Easing.quad), reduceMotion: never }),
      withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad), reduceMotion: never }),
    ), -1), never);
  };

  /** Page 8: the text cursor's blink, held solid for a moment after each keystroke like the system caret. */
  const blink = () => {
    cancelAnimation(opacity);
    opacity.value = 1;
    opacity.value = withDelay(500, withRepeat(withSequence(
      withTiming(0, { duration: 100, reduceMotion: never }),
      withDelay(400, withTiming(1, { duration: 100, reduceMotion: never }), never),
      withDelay(400, withTiming(1, { duration: 0 }), never),
    ), -1), never);
  };

  /** Page 6: a notification buzz. No movement with Reduce Motion. */
  const shake = () => {
    if (reduced) return;
    const t = (to: number) => withTiming(to, { duration: 45, reduceMotion: never });
    shakeX.value = withSequence(never, t(-5), t(5), t(-5), t(5), t(-3), t(0));
  };

  return { x, y, w, h, ring, scale, opacity, fade, shakeX, copies, copiesOpacity, play, split, pulse, blink, shake };
}

export type DotControl = ReturnType<typeof useDot>;

export function Dot({ dot }: { dot: DotControl }) {
  const { colors } = useTheme();
  // Worklets capture only shared values, never the whole control object.
  const { x, y, w, h, ring, scale, opacity, fade, shakeX, copies, copiesOpacity } = dot;
  const fill = colors.accent;
  const clear = `${colors.accent}00`;
  const main = useAnimatedStyle(() => {
    const width = Math.max(0, w.value);
    const height = Math.max(0, h.value);
    const solid = Math.min(width, height) / 2;
    return {
      width,
      height,
      borderRadius: solid,
      borderWidth: Math.min(RING_STROKE, solid) * ring.value,
      backgroundColor: interpolateColor(ring.value, [0, 1], [fill, clear]),
      opacity: opacity.value * fade.value,
      transform: [
        { translateX: x.value - width / 2 + shakeX.value },
        { translateY: y.value - height / 2 },
        { scale: scale.value },
      ],
    };
  });
  return (
    <>
      {copies.map((c, i) => <Copy key={i} x={c.x} y={c.y} w={w} h={h} opacity={copiesOpacity} color={fill} />)}
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[s.dot, { borderColor: fill }, main]}
      />
    </>
  );
}

type SV = SharedValue<number>;

/** One of page 2's bullets: the dot's size, wherever the copy is. */
function Copy({ x, y, w, h, opacity, color }: { x: SV; y: SV; w: SV; h: SV; opacity: SV; color: string }) {
  const style = useAnimatedStyle(() => {
    const d = Math.min(w.value, h.value);
    return {
      width: d,
      height: d,
      borderRadius: d / 2,
      opacity: opacity.value,
      transform: [{ translateX: x.value - d / 2 }, { translateY: y.value - d / 2 }],
    };
  });
  return <Animated.View pointerEvents="none" style={[s.dot, { backgroundColor: color }, style]} />;
}

const s = StyleSheet.create({
  dot: { position: 'absolute', left: 0, top: 0 },
});
