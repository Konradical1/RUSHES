// What the two games share: the props the game screen gives them, the teaching line, the scores along the bottom,
// the best score kept on the phone, and the curves their frame-driven motion uses.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, LayoutAnimationConfig, useAnimatedStyle, withSpring, type SharedValue } from 'react-native-reanimated';

import { ClipImage } from '@/components/ClipImage';
import { Text } from '@/components/ui';
import type { RollItem } from '@/data/types';
import { FIXED_MAX_SCALE, motion, space } from '@/theme';

/**
 * What the game screen gives a game: whether it runs (on screen, the app in front, no panel up), and the room it has
 * in window pt, from under the step row (`top`) to the top of the score row (`bottom`), which the game draws.
 */
export type GameProps = { running: boolean; top: number; bottom: number };

/** motion.ease as a function, for motion worked out frame by frame. */
export const ease = motion.ease.factory();
/** The mockup's landing curve (one small overshoot), for the same. */
export const overshoot = Easing.bezierFn(0.34, 1.56, 0.64, 1);
/** At most one frame's worth of time, so a hitch or a pause never jumps the game. */
export const frameDt = (ms: number | null) => {
  'worklet';
  return Math.min(0.05, (ms ?? 0) / 1000);
};
export const FADE = { duration: 300, easing: motion.ease };

/** The best score, kept on the phone under `key`. `offer(n)` keeps n if it beats it. */
export function useBest(key: string) {
  const [best, setBest] = useState(0);
  const kept = useRef(0);
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((saved) => {
        const n = Number(saved);
        if (n > kept.current) {
          kept.current = n;
          setBest(n);
        }
      })
      .catch(() => {});
  }, [key]);
  const offer = (n: number) => {
    if (n <= kept.current) return;
    kept.current = n;
    setBest(n);
    AsyncStorage.setItem(key, String(n)).catch(() => {});
  };
  return [best, offer] as const;
}

/** A clip as a still, `width` by `height` at `left` in its card. Nothing on a day with no clips: the card stays plain. */
export function Still({ item, width, height, left = 0 }: { item: RollItem | undefined; width: number; height: number; left?: number }) {
  return item ? <ClipImage item={item} style={{ position: 'absolute', left, top: 0, width, height }} /> : null;
}

/** The one teaching line, until the first tap fades it (`shown` from 1 to 0). */
export function Hint({ text, top, shown }: { text: string; top: number; shown: SharedValue<number> }) {
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.hint, { top }, fade]}>
      <Text variant="subhead" style={s.centre} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{text}</Text>
    </Animated.View>
  );
}

/** The two small scores along the bottom ("clean cuts: 3", "best run: 6"). A number that changes pops. */
export function Score({ top, left, right }: { top: number; left: [string, number]; right: [string, number] }) {
  return (
    <View accessible accessibilityLabel={`${left[0]}: ${left[1]}. ${right[0]}: ${right[1]}.`} pointerEvents="none" style={[s.score, { top }]}>
      <Count label={left[0]} value={left[1]} />
      <Count label={right[0]} value={right[1]} />
    </View>
  );
}

const BUMP = motion.object;
function bump() {
  'worklet';
  return { initialValues: { transform: [{ scale: 1.4 }] }, animations: { transform: [{ scale: withSpring(1, BUMP) }] } };
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <View style={s.count}>
      <Text variant="caption" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`${label}: `}</Text>
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={value} entering={bump}>
          <Text variant="caption" style={s.value} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{value}</Text>
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}

const s = StyleSheet.create({
  hint: { position: 'absolute', left: space.side, right: space.side },
  centre: { textAlign: 'center' },
  score: { position: 'absolute', left: space.side, right: space.side, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { flexDirection: 'row', alignItems: 'center' },
  value: { fontWeight: '600', fontVariant: ['tabular-nums'] },
});
