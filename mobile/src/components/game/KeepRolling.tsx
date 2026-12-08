// Keep rolling: the dot rolls along a strip of today's clips and hops the gaps between them. The rules are in roll.ts;
// this draws them. The game steps on the UI thread (a frame callback) and a finger lands there too: down hops, up
// ends a held hop. Only the count crosses to React, when it changes.
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate, useAnimatedStyle, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, withTiming,
  type FrameInfo, type SharedValue,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { LOGO } from '@/components/brand-data';
import { ClipImage } from '@/components/ClipImage';
import { useFilmstrip } from '@/components/ReelVideo';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { tap } from '@/lib/feedback';
import { radius, useTheme } from '@/theme';
import { FADE, frameDt, Hint, Score, useBest, type GameProps } from './parts';
import {
  dotPose, FRAME, FRAMES, IDLE, newRoll, pressRoll, releaseRoll, rollGeo, RUN, stepRoll, type Roll, type RollGeo,
} from './roll';

const BLINK_S = 0.62;

export function KeepRolling({ running, top, bottom }: GameProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const { roll } = useStore();
  const [items] = useState(() => roll.picked); // fixed for the game: each view keeps its picture
  const geo = useMemo(() => rollGeo(width, items.length), [width, items.length]);
  const [start] = useState(() => newRoll(geo));
  const g = useSharedValue(start);
  const on = useSharedValue(false); // fingers count only while the game runs
  const hint = useSharedValue(1);
  const [count, setCount] = useState(0);
  const [best, offer] = useBest('rushes.best.roll');

  const counted = (n: number) => {
    setCount(n);
    offer(n);
  };

  const tick = useCallback(
    (f: FrameInfo) => {
      'worklet';
      const dt = frameDt(f.timeSincePreviousFrame);
      g.modify((s) => {
        'worklet';
        const { hops, count: was } = s;
        stepRoll(s, geo, dt, reduced);
        if (s.hops !== hops) scheduleOnRN(tap); // a hop saved for the landing
        if (s.count !== was) scheduleOnRN(counted, s.count);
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

  const press = () => {
    'worklet';
    if (!on.get()) return;
    g.modify((s) => {
      'worklet';
      if (s.state === IDLE) hint.set(withTiming(0, FADE));
      const hops = s.hops;
      pressRoll(s, geo);
      if (s.hops !== hops) scheduleOnRN(tap);
      return s;
    });
  };
  const release = () => {
    'worklet';
    g.modify((s) => {
      'worklet';
      releaseRoll(s);
      return s;
    });
  };
  // A finger that lands while another is still down (a thumb resting on the glass) hops too, and any finger up ends
  // a held hop.
  const touch = usePanGesture({
    onBegin: press,
    onTouchesDown: (e) => {
      'worklet';
      if (e.numberOfTouches > e.changedTouches.length) press();
    },
    onTouchesUp: release,
    onFinalize: release,
  });

  // Reduce Motion: no squash or stretch, and the wink rides along without opening.
  const dot = useAnimatedStyle(() => {
    const s = g.get();
    const p = dotPose(s, geo);
    return { opacity: p.opacity, transform: [{ translateX: p.dx }, { translateY: -s.y }, { scaleX: reduced ? 1 : p.sx }, { scaleY: reduced ? 1 : p.sy }] };
  });
  const rolling = useAnimatedStyle(() => ({ transform: [{ rotate: `${g.get().angle}rad` }] }));
  const wink = useAnimatedStyle(() => {
    const s = g.get();
    if (reduced) return { transform: [{ translateX: 0 }, { translateY: s.state === RUN || s.state === IDLE ? -s.y : 0 }, { rotate: '0deg' }] };
    const tilt = Math.min(14, Math.max(-14, (s.wvy * 0.03) / geo.k));
    return { transform: [{ translateX: s.wx }, { translateY: s.wy }, { rotate: `${tilt}deg` }] };
  });
  // Opening: the arc shuts to nothing as a round eye pops open, holds, and closes back into the arc.
  const arc = useAnimatedStyle(() => {
    const shut = interpolate(reduced ? 9 : g.get().blink / BLINK_S, [0, 0.14, 0.72, 0.88], [1, 0, 0, 1], 'clamp');
    return { opacity: shut, transform: [{ scale: shut }] };
  });
  const eye = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(reduced ? 9 : g.get().blink / BLINK_S, [0, 0.16, 0.22, 0.66, 0.8], [0, 1.12, 1, 1, 0], 'clamp') }],
  }));

  // Laid out on the mockup's proportions, from the score row up: the strip, the dot on it, the wink above its shoulder.
  const k = geo.k;
  const road = 96 * k;
  const roadTop = bottom - 152 * k;
  const size = 2 * geo.rad;
  const left = geo.x - geo.rad;
  const winkW = 78 * k;
  const winkH = (winkW * LOGO.h) / LOGO.w;
  const origin = [60 * k, 15 * k, 0];

  return (
    <>
      <GestureDetector gesture={touch}>
        <View accessible accessibilityLabel="Keep rolling" accessibilityHint="Tap to hop the gaps. Hold to hop higher." style={StyleSheet.absoluteFill}>
          {/* Under the strip, so it drops behind the clips into a cut. */}
          <Animated.View style={[s.at, { left, top: roadTop - size, width: size, height: size, transformOrigin: 'center bottom' }, dot]}>
            <Animated.View style={[s.ball, { borderRadius: size / 2, backgroundColor: colors.accent }, rolling]}>
              <View style={[s.shine, { backgroundColor: `${colors.text}21` }]} />
            </Animated.View>
          </Animated.View>
          {Array.from({ length: geo.pool }, (_, j) => (
            <Ground key={j} j={j} g={g} geo={geo} item={items.length ? items[j % items.length] : undefined} top={roadTop} height={road} />
          ))}
          <Animated.View style={[s.at, { left, top: roadTop - 56 * k, width: winkW, height: winkH, transformOrigin: origin }, wink]}>
            <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: origin }, arc]}>
              <Svg width={winkW} height={winkH} viewBox={`0 0 ${LOGO.w} ${LOGO.h}`}>
                <Path d={LOGO.wink} fill="none" stroke={colors.text} strokeWidth={LOGO.winkWidth} strokeLinecap="round" />
              </Svg>
            </Animated.View>
            <Animated.View style={[s.at, { left: 50 * k, top: 5 * k, width: 20 * k, height: 20 * k, borderRadius: 10 * k, backgroundColor: colors.text }, eye]} />
          </Animated.View>
        </View>
      </GestureDetector>
      <Hint text="tap to hop the gaps." top={roadTop - 136 * k} shown={hint} />
      <Score top={bottom} left={['clips', count]} right={['best', best]} />
    </>
  );
}

/**
 * One view of the strip's ground: whichever clip is laid in it, as a row of frames of its picture. It moves every
 * frame; its width changes only when a new clip is laid in it, so the layout is touched about once a second. Memo:
 * the count changes with every clip cleared, and nothing here needs React for that.
 */
const Ground = memo(function Ground({ j, g, geo, item, top, height }: { j: number; g: SharedValue<Roll>; geo: RollGeo; item: RollItem | undefined; top: number; height: number }) {
  const { colors } = useTheme();
  const w = useDerivedValue(() => {
    const s = g.get();
    return s.alive[j] ? s.ws[j] : 0;
  });
  const sized = useAnimatedStyle(() => ({ width: w.get(), opacity: w.get() ? 1 : 0 }));
  const placed = useAnimatedStyle(() => {
    const s = g.get();
    return { transform: [{ translateX: s.xs[j] - s.pos }] };
  });
  const fw = FRAME * geo.k;
  // A video runs along its block: each frame is a later moment of it. A photo repeats.
  const strip = useFilmstrip(item?.kind === 'video' ? item.uri : null, FRAMES);
  // ponytail: one image per frame, so a 12-clip day draws up to 108 small stills. One tiled image per clip if expo-image ever repeats.
  return (
    <Animated.View style={[s.ground, { top, height, backgroundColor: colors.surface }, sized, placed]}>
      {!!item &&
        Array.from({ length: FRAMES }, (_, f) => {
          const at = { position: 'absolute' as const, left: f * fw, top: 0, width: fw, height };
          return item.kind === 'video' ? <Image key={f} source={strip?.[f] ?? null} style={at} contentFit="cover" /> : <ClipImage key={f} item={item} style={at} />;
        })}
      <View style={[StyleSheet.absoluteFill, s.edge, { borderColor: colors.line }]} />
    </Animated.View>
  );
});

const s = StyleSheet.create({
  at: { position: 'absolute' },
  ball: { flex: 1, overflow: 'hidden' },
  shine: { position: 'absolute', left: 0, right: 0, top: 0, height: '50%' },
  ground: { position: 'absolute', left: 0, borderRadius: radius.poster, overflow: 'hidden' },
  edge: { borderRadius: radius.poster, borderWidth: 1 },
});
