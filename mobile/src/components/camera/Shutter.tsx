import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { Text } from '@/components/ui';
import { FIXED_MAX_SCALE, space, useTheme } from '@/theme';

export const MAX_CLIP_S = 15;
const SIZE = 84;
const STROKE = 6;
const FAR = { top: 1000, bottom: 1000, left: 1000, right: 1000 }; // a thumb that drifts off the ring keeps recording

type ShutterProps = {
  recording: boolean;
  seconds: number; // recorded so far, as the camera reports it
  canRecord: boolean;
  disabled: boolean;
  onPhoto: () => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
};

/** Tap for a photo, hold to record. While recording a red arc fills the ring over 15 s. */
export function Shutter({ recording, seconds, canRecord, disabled, onPhoto, onHoldStart, onHoldEnd }: ShutterProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const fill = recording ? Math.min(seconds / MAX_CLIP_S, 1) : 0;
  const scale = reduceMotion ? 1 : recording ? 1.15 : pressed ? 0.92 : 1;
  // Each half of the arc is a half-ring turning inside a clip that shows one side of the circle.
  const turn = (deg: number) =>
    ({ transform: [{ rotate: `${deg}deg` }], transitionProperty: 'transform', transitionDuration: 250, transitionTimingFunction: 'linear' }) as const;
  // Red, the recording colour: orange is kept for the dot, the main button and the countdown.
  const arc = { borderTopColor: colors.red, borderRightColor: colors.red };

  return (
    <Pressable
      onPress={onPhoto}
      onLongPress={canRecord ? onHoldStart : undefined}
      delayLongPress={300}
      onPressIn={() => setPressed(true)}
      onPressOut={() => {
        setPressed(false);
        onHoldEnd();
      }}
      pressRetentionOffset={FAR}
      hitSlop={space.s}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={recording ? 'Recording' : 'Shutter'}
      accessibilityHint={canRecord ? `Tap for a photo. Hold to record up to ${MAX_CLIP_S} seconds.` : 'Tap for a photo.'}
      accessibilityState={{ disabled }}
      accessibilityActions={canRecord ? [{ name: 'record', label: recording ? 'Stop recording' : 'Record a clip' }] : undefined}
      onAccessibilityAction={() => (recording ? onHoldEnd() : onHoldStart())}
      style={s.root}
    >
      {recording && (
        <View style={s.readout}>
          <View style={[s.recDot, { backgroundColor: colors.red }]} />
          <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.time}>
            0:{String(Math.floor(seconds)).padStart(2, '0')}
          </Text>
        </View>
      )}
      <Animated.View style={[s.ring, { transform: [{ scale }], transitionProperty: 'transform', transitionDuration: 180 }]}>
        <View style={[s.track, { borderColor: recording ? colors.line : colors.text }]} />
        {/* Mounted only while needed: a waiting half-arc leaves an anti-aliased sliver along the seam. */}
        {recording && (
          <View style={[s.half, { left: SIZE / 2 }]}>
            <Animated.View style={[s.arc, arc, { left: -SIZE / 2 }, turn(225 + Math.min(fill, 0.5) * 360)]} />
          </View>
        )}
        {fill > 0.5 && (
          <View style={[s.half, { left: 0 }]}>
            <Animated.View style={[s.arc, arc, { left: 0 }, turn(45 + (fill - 0.5) * 360)]} />
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { alignItems: 'center' },
  ring: { width: SIZE, height: SIZE },
  track: { ...StyleSheet.absoluteFill, borderRadius: SIZE / 2, borderWidth: STROKE },
  half: { position: 'absolute', top: 0, width: SIZE / 2, height: SIZE, overflow: 'hidden' },
  arc: {
    position: 'absolute', top: 0, width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: STROKE,
    borderColor: 'transparent',
  },
  readout: { position: 'absolute', bottom: SIZE + space.l, flexDirection: 'row', alignItems: 'center', gap: space.s },
  recDot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontWeight: '600', fontVariant: ['tabular-nums'] },
});
