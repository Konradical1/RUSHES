import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, Text as RNText, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { useNow } from '@/components/ui';
import { premiereTime, useStore } from '@/data/store';
import { clap, projector, select } from '@/lib/feedback';
import { displayType, videoChrome } from '@/theme';

/**
 * The last ten seconds before the premiere: a film leader takes over the whole screen, tab bar included, and counts
 * 10 to 1 off the clock. A tap skips it. Mounted by Home for as long as Home is; it ticks by itself, so Home does not
 * re-render every second. `onPremiere` is called once when the time being counted to arrives, leader or no leader.
 * `onShow` says when the leader goes up and comes down, so Home can pause the reels under it.
 */
export function Leader({ onPremiere, onShow }: { onPremiere: () => void; onShow: (showing: boolean) => void }) {
  const { demo } = useStore();
  const focused = useIsFocused();
  const now = useNow();
  const to = premiereTime(now, demo);
  const [target, setTarget] = useState(to); // the premiere being counted to; `to` moves on the moment it passes
  const [skipped, setSkipped] = useState(false);
  const due = now >= target;

  useEffect(() => {
    if (due) {
      if (focused) clap();
      onPremiere();
    }
    if (to !== target) {
      setTarget(to);
      setSkipped(false);
    }
  }, [due, to, target]);

  const n = Math.ceil((target - now) / 1000);
  const showing = focused && !skipped && n <= 10;
  useEffect(() => onShow(showing), [showing]);
  if (!showing) return null;
  return <Film n={n} onSkip={() => setSkipped(true)} />;
}

/** Orange flood, ink rings and cross hairs, a hand that sweeps once a second, and the digit. Nothing else. */
function Film({ n, onSkip }: { n: number; onSkip: () => void }) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const stopProjector = useRef<(() => void) | null>(null);

  // A tick you can feel on every second; the projector (a three-second recording) spins up under 3, 2, 1.
  useEffect(() => {
    if (n < 1) return;
    if (n <= 3 && !stopProjector.current) stopProjector.current = projector();
    else select();
  }, [n]);
  useEffect(() => () => stopProjector.current?.(), []);

  const ring = width * 0.86;
  const digit = Math.min(width * 0.5, 240);

  return (
    <Modal transparent animationType="none" statusBarTranslucent onRequestClose={onSkip}>
      <Pressable
        onPressIn={onSkip} // the skip answers on touch-down, as the onboarding leader's does
        accessibilityRole="button"
        accessibilityLabel="Premiere countdown"
        accessibilityHint="Skips the countdown"
        style={s.flood}
      >
        <View style={[s.ink, s.across]} />
        <View style={[s.ink, s.down]} />
        <View style={[s.ring, { width: ring, height: ring, borderRadius: ring / 2 }]} />
        <View style={[s.ring, { width: ring * 0.8, height: ring * 0.8, borderRadius: ring * 0.4 }]} />
        {!reduced && (
          <Animated.View shouldRasterizeIOS style={[s.sweep, { width: ring, height: ring }, sweep]}>
            <View style={[s.ink, s.hand]} />
          </Animated.View>
        )}
        {/* At zero the frame is empty for the instant before the cut to the reel. */}
        {n > 0 && (
          <RNText allowFontScaling={false} style={[displayType(digit), s.digit]}>
            {n}
          </RNText>
        )}
      </Pressable>
    </Modal>
  );
}

// One turn a second for ten seconds: the only long animation in the app. A CSS loop, so it never touches JavaScript.
const sweep = {
  animationName: { from: { transform: [{ rotate: '0deg' }] }, to: { transform: [{ rotate: '360deg' }] } },
  animationDuration: 1000,
  animationTimingFunction: 'linear',
  animationIterationCount: 'infinite',
} as const;

const s = StyleSheet.create({
  flood: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: videoChrome.accent },
  ink: { position: 'absolute', backgroundColor: videoChrome.onAccent },
  across: { left: 0, right: 0, height: 2 },
  down: { top: 0, bottom: 0, width: 2 },
  ring: { position: 'absolute', borderWidth: 3, borderColor: videoChrome.onAccent },
  sweep: { position: 'absolute', alignItems: 'center' },
  hand: { top: 0, width: 4, height: '50%' },
  digit: { marginTop: 0, color: videoChrome.onAccent },
});
