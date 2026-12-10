// The style pick's wheel: the style names in big lowercase words on a vertical, snapping wheel. The centred line is the
// pick. The orange dot rides it as its bullet and hops to each new one (dot.ts: in a quick swipe it chases instead); on
// "surprise me." the wink joins it, so the two make the logo. Everything that follows the scroll runs on the UI
// thread, read from `pos` (the scroll in lines).
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text as RNText, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  Easing, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useFrameCallback,
  useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming, type FrameInfo,
  type SharedValue,
  type WithTimingConfig,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { LOGO } from '@/components/brand-data';
import { Caps, Glow } from '@/components/film';
import { frameDt } from '@/components/game/parts';
import { Text } from '@/components/ui';
import type { Genre } from '@/data/types';
import { select } from '@/lib/feedback';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, fonts, motion, space, type, useTheme } from '@/theme';
import { rest, shift, step, type Dot, type Geo } from './dot';

/** Where the centred line sits, as a share of the wheel's height: above the middle, nearer the thumb, with room under it for the style's line. */
export const CENTRE = 0.41;
const FONT = 40; // a name's size before Dynamic Type
const NOTHING = 'nothing picked: RUSHES chooses from your day.';

const FACE_OUT = { duration: 150, easing: motion.ease };
const LINE_WAIT = 250; // ms at rest on a name before its line of words shows
const LINE_IN = { duration: 180, easing: motion.ease };
// On its own: a worklet that reads `motion` copies all of it, and its CSS easing cannot be copied.
const OBJECT = motion.object;

// ---------- the wink ----------

// Each step of a loop: how long, where it ends, its curve (as ui.tsx's Dot does it). One wink every 4.5 s: the wink
// shuts away as a second cream dot springs open beside the first, holds a beat, and closes back into the wink.
type Step = [ms: number, to: number, easing?: WithTimingConfig['easing']];
const loop = (steps: Step[]) =>
  withRepeat(withSequence(...steps.map(([duration, to, easing = Easing.linear]) => withTiming(to, { duration, easing }))), -1);
const SPRING = Easing.bezier(0.34, 1.56, 0.64, 1); // one small overshoot, as a curve
const WINK: Step[] = [[2700, 1], [135, 0, motion.ease], [405, 0], [225, 1, SPRING], [1035, 1]];
const EYE: Step[] = [[2745, 0], [225, 1, SPRING], [180, 1], [180, 0, motion.ease], [1170, 0]];

/**
 * The logo in two parts, `dot` pt tall: the dot, which hops and squashes, and the wink, shown while `whole` is 1. It
 * winks only while `on` (surprise me. is centred): on a style's line the wink is hidden, so its loop is stopped.
 */
function Mascot({ dot, at, whole, on }: { dot: number; at: SharedValue<Dot>; whole: SharedValue<number>; on: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const wink = useSharedValue(1);
  const eye = useSharedValue(0);
  const w = (dot * LOGO.w) / LOGO.h;

  useEffect(() => {
    if (reduced || !on) return;
    wink.set(loop(WINK));
    eye.set(loop(EYE));
    return () => {
      wink.set(1);
      eye.set(0);
    };
  }, [reduced, on]);

  const place = useAnimatedStyle(() => ({ transform: [{ translateY: at.get().y - dot / 2 }] }));
  const squash = useAnimatedStyle(() => ({ transform: [{ scaleX: at.get().sx }, { scaleY: at.get().sy }] }));
  // With Reduce Motion the wink only fades in and out; otherwise it also springs out from behind the dot.
  const face = useAnimatedStyle(() => {
    const v = whole.get();
    const m = reduced ? 1 : v;
    return { opacity: Math.min(1, Math.max(0, v)), transform: [{ translateX: -6 * (1 - m) }, { scale: 0.5 + 0.5 * m }] };
  });
  const shut = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, wink.get())), transform: [{ scale: 0.4 + 0.6 * wink.get() }] }));
  const open = useAnimatedStyle(() => ({ transform: [{ scale: Math.max(0, eye.get()) }] }));

  const e = 0.72 * dot; // the open eye, from the artwork's box: centred under the wink's arc
  return (
    <Animated.View pointerEvents="none" style={[s.mascot, { width: w, height: dot }, place]}>
      <Animated.View style={[{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: colors.accent }, squash]} />
      <Animated.View style={[StyleSheet.absoluteFill, s.face, face]}>
        <Animated.View style={[StyleSheet.absoluteFill, s.winkAt, shut]}>
          <Svg width={w} height={dot} viewBox={`0 0 ${LOGO.w} ${LOGO.h}`}>
            <Path d={LOGO.wink} fill="none" stroke={colors.text} strokeWidth={LOGO.winkWidth} strokeLinecap="round" />
          </Svg>
        </Animated.View>
        <Animated.View style={[s.eye, { left: 0.608 * w, top: 0.1 * dot, width: e, height: e, borderRadius: e / 2, backgroundColor: colors.text }, open]} />
      </Animated.View>
    </Animated.View>
  );
}

// ---------- the wheel ----------

type WheelProps = {
  genres: Genre[]; // the styles, in their order; the wheel adds "surprise me." above them
  pos: SharedValue<number>; // the scroll in lines: 0 is surprise me, 1 the first style; the backdrop reads it too
  height: number; // of the area it fills
  at: number; // the centred line, as last told through onCentre
  onCentre: (i: number) => void;
  only?: string[]; // the styles that can be made where reels are made now (rules.ts LOCAL_STYLES); the rest say they need best
};

/**
 * The wheel, filling its parent. It always opens on "surprise me." (line 0). The centred line is full cream with its
 * full stop in the style's colour; lines further off fade and shrink. Tapping a line centres it, with a selection
 * haptic each time the centred line changes. Under the centre: the style's one line and whether it is voiced (or that it
 * needs best, when `only` leaves it out). For
 * VoiceOver it is one adjustable control whose value is the centred style.
 */
export function Wheel({ genres, pos, height, at, onCentre, only }: WheelProps) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const list = useAnimatedRef<Animated.ScrollView>();
  const last = useRef(at);
  const whole = useSharedValue(at === 0 ? 1 : 0);

  const lines = [{ id: '', name: 'surprise me', color: colors.accent }, ...genres.map((g) => ({ id: g.id, name: g.name.toLowerCase(), color: g.color }))];
  const count = lines.length;

  const fs = FONT * Math.min(fontScale, DISPLAY_MAX_SCALE);
  const P = Math.round(fs * 1.55); // one line; the font's own line is 1.364 em, so nothing is clipped
  const dot = Math.round(fs * 0.47);
  const gap = Math.round(fs * 0.42);
  const indent = space.side + dot + gap; // a style's name, clear of the dot
  const first = Math.round(space.side + (dot * LOGO.w) / LOGO.h + gap); // surprise me., clear of the whole logo
  // The style's line and its tag, under the centre: two lines of text at most, then the tag.
  const k = Math.min(fontScale, FIXED_MAX_SCALE);
  const block = 2 * type.subhead.lineHeight * k + space.xs + Math.ceil(15 * 1.06) * Math.min(fontScale, DISPLAY_MAX_SCALE);
  const C = Math.round(height * CENTRE);
  const below = Math.round(0.58 * fs); // from the centre to the top of the style's line: just under the name's baseline
  // Lines under the centre move down until the next name's tallest letters clear the block (0.39 em above its centre).
  const push = Math.ceil(Math.max(0, below + block + space.s + 0.39 * fs - P));
  // Kept between renders: every line's style, the dot and the reaction close over it, and a new object each time the
  // centred line changes would tear all of them down and start them again, line after line through a fling.
  const g = useMemo<Geo>(() => ({ C, P, push, up: 0.1 * fs, nudge: 0.08 * fs, lift: 0.52 * fs }), [C, P, push, fs]);

  const centred = (i: number) => {
    if (i === last.current) return;
    last.current = i;
    select();
    onCentre(i);
  };
  const to = (i: number, animated = !reduced) => {
    const n = Math.min(count - 1, Math.max(0, i));
    list.current?.scrollTo({ y: n * P, animated });
    if (!animated) centred(n); // VoiceOver hears the new value at once
  };
  // A name under the centre is drawn lower than its row, to make room for the style's line, so most of it lies over
  // the next row. A tap goes to the nearest name as drawn, not to the row it landed in. `row` is the row's index
  // (count for the space under the last one) and `y` the tap from the row's top.
  const tapped = (row: number, y: number) => {
    const p = pos.get();
    const ty = C - P / 2 + (row - p) * P + y;
    let best = -1;
    let off = P; // more than a line from every name: a tap on nothing
    for (let j = 0; j < count; j++) {
      const o = Math.abs(C + (j - p) * P + shift(j - p, g) - ty);
      if (o < off) {
        off = o;
        best = j;
      }
    }
    if (best >= 0) to(best);
  };

  const onScroll = useAnimatedScrollHandler((e) => {
    pos.set(e.contentOffset.y / P);
  });
  useAnimatedReaction(
    () => Math.min(count - 1, Math.max(0, Math.round(pos.get()))),
    (i, was) => {
      if (was === null || i === was) return;
      whole.set(reduced ? withTiming(i === 0 ? 1 : 0, FACE_OUT) : i === 0 ? withSpring(1, OBJECT) : withTiming(0, FACE_OUT));
      scheduleOnRN(centred, i);
    },
  );
  // The dot is stepped every frame from the scroll, never restarted, so a quick swipe cannot jerk it (see dot.ts).
  const [start] = useState(() => rest(at, g, count));
  const dotAt = useSharedValue(start);
  const tick = useCallback(
    (f: FrameInfo) => {
      'worklet';
      const was = dotAt.get();
      const now = step(was, pos.get(), frameDt(f.timeSincePreviousFrame), g, count, reduced);
      if (now !== was) dotAt.set(now);
    },
    [g, count, reduced],
  );
  useFrameCallback(tick);
  // The style's line waits until the wheel has rested on a name for a moment, then fades in: shown at once, it
  // flashed up under every name a swipe passed and crowded the wheel. It goes as soon as the wheel moves off.
  const shown = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const off = Math.abs(pos.get() - Math.round(pos.get()));
      return off < 0.02 ? 1 : off > 0.2 ? -1 : 0; // resting, well off, or between (where it only dims)
    },
    (state, was) => {
      if (state === was) return;
      if (state === 1 && shown.get() === 0) shown.set(withDelay(LINE_WAIT, withTiming(1, LINE_IN)));
      else if (state === -1) shown.set(0);
    },
  );
  const settled = useAnimatedStyle(() => ({ opacity: shown.get() * Math.max(0, 1 - 5 * Math.abs(pos.get() - Math.round(pos.get()))) }));

  const genre = at > 0 ? genres[at - 1] : undefined;
  const line = at === 0 ? NOTHING : (genre?.line ?? '');
  const tag = genre ? (only && !only.includes(genre.id) ? 'needs our server' : genre.voiced ? 'voiced' : 'music only') : null;
  const name = genre?.name ?? 'surprise me';

  return (
    <View style={StyleSheet.absoluteFill}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Style"
        // The line already ends in a full stop: "Roast. your day, judged. voiced", not "judged.. voiced".
        accessibilityValue={{ text: [`${name}.`, line, tag].filter(Boolean).join(' ') }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => to(last.current + (e.nativeEvent.actionName === 'increment' ? 1 : -1), false)}
        style={StyleSheet.absoluteFill}
      >
        <Animated.ScrollView
          ref={list}
          onScroll={onScroll}
          scrollEventThrottle={16}
          snapToInterval={P}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{ paddingTop: C - P / 2 }}
        >
          {lines.map((l, i) => (
            <Line
              key={l.id || 'surprise'}
              i={i}
              pos={pos}
              g={g}
              name={l.name}
              color={l.color}
              left={i === 0 ? first : indent}
              // A long name steps down until it fits beside the dot (0.57 em a letter, as Home's day title reckons).
              size={Math.min(fs, (width - (i === 0 ? first : indent) - space.side) / (0.57 * (l.name.length + 0.6)))}
              onPress={(e) => tapped(i, e.nativeEvent.locationY)}
            />
          ))}
          {/* The room under the last line, so it can reach the centre. It takes taps too: the last name, pushed down, is mostly over it. */}
          <Pressable accessible={false} onPress={(e) => tapped(count, e.nativeEvent.locationY)} style={{ height: height - C - P / 2 }} />
        </Animated.ScrollView>
      </View>
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[s.one, { top: C + below, left: at === 0 ? first : indent }, settled]}
      >
        {!!line && (
          <Text variant="subhead" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={{ color: `${colors.text}CC` }}>
            {line}
          </Text>
        )}
        {!!tag && <Caps size={15} style={{ color: genre?.color }}>{tag}</Caps>}
      </Animated.View>
      <Mascot dot={dot} at={dotAt} whole={whole} on={at === 0} />
    </View>
  );
}

type LineProps = {
  i: number; pos: SharedValue<number>; g: Geo; name: string; color: string; left: number; size: number;
  onPress: (e: GestureResponderEvent) => void;
};

/**
 * One name and its full stop. The line itself never moves (it is what the wheel snaps to); only its word does: it
 * fades and shrinks from its left edge with distance, and under the centre it steps down to make room.
 */
function Line({ i, pos, g, name, color, left, size, onPress }: LineProps) {
  const { colors } = useTheme();
  const word = useAnimatedStyle(() => {
    const d = i - pos.get();
    const a = Math.abs(d);
    return {
      opacity: a < 1 ? 1 - a * 0.62 : Math.max(0.03, 0.38 * 0.45 ** (a - 1)),
      transform: [{ translateY: shift(d, g) }, { scale: 1 - Math.min(a, 2) * 0.08 }],
    };
  });
  return (
    // Not the Press primitive: its shrink on touch-down would flash on every drag that starts on a name.
    <Pressable onPress={onPress} accessible={false} style={{ height: g.P, justifyContent: 'center', paddingLeft: left, paddingRight: space.side }}>
      {/* Never the touch's target, so the press's locationY is always from the row's top (see tapped). */}
      <Animated.View pointerEvents="none" style={[s.word, word]}>
        {/* The line is the row's height, so the font's own line is centred in it and its baseline is 0.329 em below the middle. */}
        <RNText
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit // only if the letter estimate came out short: never cut a name off
          minimumFontScale={0.7}
          style={{ fontFamily: fonts.display, fontSize: size, lineHeight: g.P, letterSpacing: -size / 64, color: colors.text }}
        >
          {name}
          <RNText style={{ color }}>.</RNText>
        </RNText>
      </Animated.View>
    </Pressable>
  );
}

// ---------- behind it all ----------

/**
 * Full screen, behind everything: the centred style's picture, dimmed so the words stay the subject (or a faint tint
 * of its colour when it has none), cross-fading as the wheel turns. On surprise me only the glow, low, behind the dot.
 * `y` is the centred line's height on the screen (null until the wheel is laid out).
 */
export function Backdrop({ genres, pos, y }: { genres: Genre[]; pos: SharedValue<number>; y: number | null }) {
  const { width } = useWindowDimensions();
  const size = width * 1.55;
  const glow = useAnimatedStyle(() => ({ opacity: 0.5 * Math.min(1, Math.max(0, 1 - pos.get())) }));
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      {y !== null && (
        <Animated.View style={[s.abs, { left: space.side + space.s - size / 2, top: y - size / 2 }, glow]}>
          <Glow size={size} keep />
        </Animated.View>
      )}
      {genres.map((g, i) => <Layer key={g.id} g={g} line={i + 1} pos={pos} />)}
    </View>
  );
}

function Layer({ g, line, pos }: { g: Genre; line: number; pos: SharedValue<number> }) {
  const full = g.poster != null ? 0.28 : 0.1;
  const style = useAnimatedStyle(() => ({ opacity: full * Math.max(0, 1 - Math.abs(line - pos.get())) }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, g.poster == null && { backgroundColor: g.color }, style]}>
      {g.poster != null && <Image source={g.poster} style={StyleSheet.absoluteFill} contentFit="cover" />}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  abs: { position: 'absolute' },
  mascot: { position: 'absolute', left: space.side, top: 0 },
  face: { transformOrigin: '40% 50%' },
  winkAt: { transformOrigin: '76% 42%' },
  eye: { position: 'absolute' },
  word: { transformOrigin: 'left center' },
  one: { position: 'absolute', right: space.side, gap: space.xs },
});
