import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';

import { Press } from '@/components/ui';
import { motion, space, videoChrome } from '@/theme';

export const MAX_CLIP_S = 15;
const SIZE = 84;
const STROKE = 6;
const FAR = { top: 1000, bottom: 1000, left: 1000, right: 1000 }; // a thumb that drifts off the ring keeps recording

type ShutterProps = {
  recording: boolean;
  canRecord: boolean;
  disabled: boolean;
  onPhoto: () => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
};

/**
 * Tap for a photo, hold to record. It shrinks the moment a finger lands (Press does that natively). While recording
 * the button turns red and a red arc fills the ring over 15 s, on the UI thread: nothing re-renders as it runs.
 */
export function Shutter({ recording, canRecord, disabled, onPhoto, onHoldStart, onHoldEnd }: ShutterProps) {
  const reduced = useReducedMotion();
  const fill = useSharedValue(0); // 0 to 1 of the 15 s

  useEffect(() => {
    // The arc is the only clock on screen, so it runs with Reduce Motion too.
    if (recording) fill.set(withTiming(1, { duration: MAX_CLIP_S * 1000, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    else {
      cancelAnimation(fill);
      fill.set(0);
    }
  }, [recording, fill]);

  // Each half of the arc is a half-ring turning inside a clip that shows one side of the circle.
  const firstHalf = useAnimatedStyle(() => ({ transform: [{ rotate: `${225 + Math.min(fill.get(), 0.5) * 360}deg` }] }));
  // Hidden until it is needed: a waiting half-arc leaves an anti-aliased sliver along the seam.
  const secondHalf = useAnimatedStyle(() => ({
    opacity: fill.get() > 0.5 ? 1 : 0,
    transform: [{ rotate: `${45 + Math.max(fill.get() - 0.5, 0) * 360}deg` }],
  }));

  const grow = { transitionProperty: 'transform', transitionDuration: reduced ? 0 : motion.swapMs, transitionTimingFunction: motion.easeCss } as const;

  return (
    <Press
      haptic={false} // the photo and the hold fire their own; the Taptic engine is off while the camera runs anyway
      onPress={onPhoto}
      onLongPress={canRecord ? onHoldStart : undefined}
      delayLongPress={250}
      onPressOut={onHoldEnd}
      pressRetentionOffset={FAR}
      hitSlop={space.s}
      disabled={disabled}
      accessibilityLabel={recording ? 'Recording' : 'Shutter'}
      accessibilityHint={canRecord ? `Tap for a photo. Hold to record up to ${MAX_CLIP_S} seconds.` : 'Tap for a photo.'}
      accessibilityActions={canRecord ? [{ name: 'record', label: recording ? 'Stop recording' : 'Record a clip' }] : undefined}
      onAccessibilityAction={() => (recording ? onHoldEnd() : onHoldStart())}
    >
      <Animated.View style={[s.ring, grow, { transform: [{ scale: recording ? 1.15 : 1 }] }]}>
        <View style={[s.track, { borderColor: recording ? videoChrome.line : videoChrome.text }]} />
        {recording && (
          <>
            <View style={[s.half, { left: SIZE / 2 }]}>
              <Animated.View style={[s.arc, { left: -SIZE / 2 }, firstHalf]} />
            </View>
            <View style={[s.half, { left: 0 }]}>
              <Animated.View style={[s.arc, { left: 0 }, secondHalf]} />
            </View>
          </>
        )}
        {/* Red, the recording colour: orange is kept for the dot, the main button and the countdown. */}
        <Animated.View
          style={[s.button, grow, { backgroundColor: recording ? videoChrome.red : videoChrome.text, transform: [{ scale: recording ? 0.5 : 1 }] }]}
        />
      </Animated.View>
    </Press>
  );
}

const s = StyleSheet.create({
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  track: { ...StyleSheet.absoluteFill, borderRadius: SIZE / 2, borderWidth: STROKE },
  half: { position: 'absolute', top: 0, width: SIZE / 2, height: SIZE, overflow: 'hidden' },
  arc: {
    position: 'absolute', top: 0, width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: STROKE,
    borderColor: 'transparent', borderTopColor: videoChrome.red, borderRightColor: videoChrome.red,
  },
  button: { width: SIZE - STROKE * 2 - 8, height: SIZE - STROKE * 2 - 8, borderRadius: SIZE / 2 },
});
