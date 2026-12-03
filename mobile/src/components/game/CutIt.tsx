// Cut it: today's clips slide past a playhead, each with one cut mark; tap as a mark reaches the dot. The rules are in
// cut.ts; this draws them. The strip moves on the UI thread (a frame callback) and a tap is judged there too, on the
// frame the finger lands. Only the run crosses to React, when it changes.
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming, type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { BigWords } from '@/components/ui';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { land, tap } from '@/lib/feedback';
import { MAX_ITEMS } from '@/lib/make';
import { pickItems } from '@/lib/rules';
import { motion, radius, useTheme } from '@/theme';
import { CLEAN, cut, cutGeo, FAINT, newCut, place, stepCut, WORDS, type Cut, type CutGeo, type Word } from './cut';
import { ease, FADE, frameDt, Hint, overshoot, Score, Still, useBest, type GameProps } from './parts';

// The dot squashes into the cut, then springs back round.
const SQUASH = { duration: 66, easing: motion.ease };
const LAND = motion.object;
// A miss: a 2 pt shake, 0.26 s.
const SHAKE_STEP = { duration: 52 };
// Spelled out, not mapped: an arrow inside a worklet is lifted out by the React Compiler and then cannot run on the UI thread.
function shakeIt() {
  'worklet';
  return withSequence(withTiming(-2, SHAKE_STEP), withTiming(2, SHAKE_STEP), withTiming(-2, SHAKE_STEP), withTiming(1, SHAKE_STEP), withTiming(0, SHAKE_STEP));
}

export function CutIt({ running, top, bottom }: GameProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const { roll } = useStore();
  const [items] = useState(() => pickItems(roll.items, MAX_ITEMS)); // fixed for the game: each slot keeps its picture
  const geo = useMemo(() => cutGeo(width, items.length), [width, items.length]);
  const [start] = useState(() => newCut(geo));
  const g = useSharedValue(start);
  const on = useSharedValue(false); // taps count only while the game runs
  const hint = useSharedValue(1);
  const squash = useSharedValue(0);
  const shake = useSharedValue(0);
  const [run, setRun] = useState(0);
  const [best, offer] = useBest('rushes.best.cut');

  // Under Reduce Motion the strip waits, still, for the first tap.
  const tick = useCallback(
    (f: FrameInfo) => {
      'worklet';
      const dt = frameDt(f.timeSincePreviousFrame);
      g.modify((s) => {
        'worklet';
        stepCut(s, dt, geo, reduced);
        return s;
      });
    },
    [geo, reduced],
  );
  const frame = useFrameCallback(tick, false);
  useEffect(() => {
    on.set(running);
    frame.setActive(running);
  }, [running]);

  const judged = (word: Word, n: number) => {
    setRun(n);
    offer(n);
    if (word === 'clean') land();
    else if (word === 'close') tap();
    AccessibilityInfo.announceForAccessibility(`${word}.`);
  };

  const press = () => {
    'worklet';
    if (!on.get()) return;
    g.modify((s) => {
      'worklet';
      if (!s.started) hint.set(withTiming(0, FADE));
      const word = cut(s, geo, reduced);
      if (!word) return s;
      if (!reduced && word === 'clean') squash.set(withSequence(withTiming(1, SQUASH), withSpring(0, LAND)));
      if (!reduced && (word === 'early' || word === 'late')) shake.set(shakeIt());
      scheduleOnRN(judged, word, s.run);
      return s;
    });
  };
  // A pan's onBegin fires on touch-down, so the tap is judged where the strip stands as the finger lands. A finger that
  // lands while another is still down (a thumb resting on the glass, two thumbs taking turns) arrives as touches-down.
  const touch = usePanGesture({
    onBegin: press,
    onTouchesDown: (e) => {
      'worklet';
      if (e.numberOfTouches > e.changedTouches.length) press();
    },
  });

  const shaking = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));
  const squashing = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 + 0.42 * squash.get() }, { scaleY: 1 - 0.42 * squash.get() }] }));

  // Laid out on the mockup's proportions: the strip in the middle of the room, the playhead's dot above it, the word above that.
  const k = geo.k;
  const stripTop = (top + bottom) / 2 - 116 * k;
  const dot = 22 * k;
  const dotTop = stripTop - 40 * k;

  return (
    <>
      <GestureDetector gesture={touch}>
        <View
          accessible
          accessibilityLabel="Cut it"
          accessibilityHint="Tap when a cut mark reaches the orange dot. Clean cuts in a row speed the strip up."
          style={StyleSheet.absoluteFill}
        >
          {WORDS.map((word, i) => <Said key={word} i={i} word={word} g={g} top={dotTop - 70 * k} k={k} still={reduced} />)}
          <Animated.View style={[s.strip, { top: stripTop, height: geo.h }, shaking]}>
            {Array.from({ length: geo.slots }, (_, i) => (
              <Slot key={i} i={i} g={g} geo={geo} item={items.length ? items[i % items.length] : undefined} still={reduced} />
            ))}
          </Animated.View>
          {/* The playhead: a cream line with the orange dot on top, squashing from its foot. */}
          <View style={[s.line, { left: geo.head - 1, top: dotTop + 20 * k, height: 256 * k, backgroundColor: colors.text }]} />
          <Animated.View
            style={[s.dot, { left: geo.head - dot / 2, top: dotTop, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: colors.accent }, squashing]}
          />
        </View>
      </GestureDetector>
      <Hint text="tap when a cut mark hits the dot." top={stripTop + 260 * k} shown={hint} />
      <Score top={bottom} left={['clean cuts', run]} right={['best run', best]} />
    </>
  );
}

/**
 * One clip: two halves that meet at its cut mark, and the mark. A clean cut leaves a 2 pt seam and parts it for a beat.
 * Memo: the run changes on every tap, and nothing here needs React for that.
 */
const Slot = memo(function Slot({ i, g, geo, item, still }: { i: number; g: SharedValue<Cut>; geo: CutGeo; item: RollItem | undefined; still: boolean }) {
  const { colors } = useTheme();
  const nx = geo.notch[i];
  const left = useAnimatedStyle(() => {
    const p = place(g.get(), i, geo, still);
    return { transform: [{ translateX: p.x - p.inner - (p.mark === CLEAN ? 1 : 0) }] };
  });
  const right = useAnimatedStyle(() => {
    const p = place(g.get(), i, geo, still);
    return { transform: [{ translateX: p.x + nx + p.inner + (p.mark === CLEAN ? 1 : 0) }] };
  });
  // Gone once cut clean, faint once judged close or late.
  const mark = useAnimatedStyle(() => {
    const p = place(g.get(), i, geo, still);
    const to = p.mark === CLEAN ? 0 : p.mark === FAINT ? 0.3 : 1;
    return { opacity: 1 + (to - 1) * ease(p.fade), transform: [{ translateX: p.x + nx - 1.5 }] };
  });
  const piece = { height: geo.h, backgroundColor: colors.surface };
  return (
    <>
      <Animated.View style={[s.piece, piece, s.leftHalf, { width: nx }, left]}>
        <Still item={item} width={geo.w} height={geo.h} />
      </Animated.View>
      <Animated.View style={[s.piece, piece, s.rightHalf, { width: geo.w - nx }, right]}>
        <Still item={item} width={geo.w} height={geo.h} left={-nx} />
      </Animated.View>
      <Animated.View style={[s.notch, { top: -10 * geo.k, height: 24 * geo.k, backgroundColor: colors.text }, mark]} />
    </>
  );
});

/** A judgment over the playhead: it pops up, holds and goes, 1.9 s. With Reduce Motion it just shows for 1.6 s. */
const Said = memo(function Said({ i, word, g, top, k, still }: { i: number; word: Word; g: SharedValue<Cut>; top: number; k: number; still: boolean }) {
  const saying = useAnimatedStyle(() => {
    const s = g.get();
    const t = s.clock - s.sayT;
    let opacity = 0;
    let y = 0;
    let scale = 1;
    if (s.say === i && still) opacity = t < 1.6 ? 1 : 0;
    else if (s.say === i && t < 0.266) {
      const u = overshoot(t / 0.266);
      opacity = Math.min(1, u);
      y = 10 * k * (1 - u);
      scale = 0.86 + 0.14 * u;
    } else if (s.say === i && t < 1.596) opacity = 1;
    else if (s.say === i && t < 1.9) {
      const u = ease((t - 1.596) / 0.304);
      opacity = 1 - u;
      y = -6 * k * u;
    }
    return { opacity, transform: [{ translateY: y }, { scale }] };
  });
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.said, { top }, saying]}>
      <BigWords words={[`${word}.`]} size={44 * k} style={s.centre} />
    </Animated.View>
  );
});

const s = StyleSheet.create({
  strip: { position: 'absolute', left: 0, right: 0 },
  piece: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  leftHalf: { borderTopLeftRadius: radius.poster, borderBottomLeftRadius: radius.poster },
  rightHalf: { borderTopRightRadius: radius.poster, borderBottomRightRadius: radius.poster },
  // A dark ring keeps the cream mark and line readable over a bright picture.
  notch: { position: 'absolute', left: 0, width: 3, borderRadius: 2, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 1.5, shadowOffset: { width: 0, height: 0 } },
  line: { position: 'absolute', width: 2, borderRadius: 1, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 1, shadowOffset: { width: 0, height: 0 } },
  dot: { position: 'absolute', transformOrigin: 'center bottom' },
  said: { position: 'absolute', left: 0, right: 0 },
  centre: { justifyContent: 'center' },
});
