import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, interpolate, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay,
  withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { SymbolView } from '@/components/Symbol';
import { motion, radius, videoChrome } from '@/theme';

export const MAX_CLIP_S = 15; // held
export const MAX_LOCKED_S = 60; // locked, as Snapchat allows
const SIZE = 84;
const STROKE = 6;
const INNER = SIZE - STROKE * 2 - 8;
const LOCK = 44; // the lock's circle
const HOLD_MS = 250;
// Plain objects, so the worklets below capture them alone and not all of `motion` (its CSS easing cannot be copied).
const SNAP = { ...motion.snap };
const OBJECT = { ...motion.object };
const SWAP_MS = motion.swapMs;
const SCREEN_MS = motion.screenMs;
const PRESS_MS = motion.press.ms;

type ShutterProps = {
  recording: boolean;
  locked: boolean;
  canRecord: boolean;
  disabled: boolean;
  /** How far left of the shutter's centre the lock sits, in pt: over the clip stack's slot, hidden while recording. */
  reach: number;
  onPhoto: () => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
  onLock: () => void;
  onStop: () => void;
};

/**
 * Tap for a photo, hold to record, and while holding slide left onto the lock to keep recording hands-free (Snapchat's
 * gesture). The shutter follows the finger toward the lock; reaching it ticks, closes the lock and springs the shutter
 * home, where its red dot has become a rounded square: tap it to stop. Released before the lock, the clip ends as
 * before. A red arc fills the ring over 15 s held or 60 s locked, on the UI thread: nothing re-renders as it runs.
 */
export function Shutter({ recording, locked, canRecord, disabled, reach, onPhoto, onHoldStart, onHoldEnd, onLock, onStop }: ShutterProps) {
  const reduced = useReducedMotion();
  const fill = useSharedValue(0); // 0 to 1 of the clip's limit
  const pressed = useSharedValue(0);
  const x = useSharedValue(0); // the shutter's slide toward the lock, <= 0
  const lockedNow = useSharedValue(false); // set on the UI thread the frame the lock is reached
  const rolling = useSharedValue(false); // `recording`, for the slide: with no clip rolling there is nothing to lock
  const lockShown = useSharedValue(0); // the lock's circle: 0 hidden, 1 shown
  const lockPop = useSharedValue(1);
  const grown = useSharedValue(0); // 1 while recording: the ring is a little bigger
  const holdOnStop = useSharedValue(false); // this hold began on the stop square

  useEffect(() => {
    rolling.set(recording);
    grown.set(withTiming(recording ? 1 : 0, { duration: reduced ? 0 : SWAP_MS }));
    // The arc is the only clock on screen, so it runs with Reduce Motion too.
    if (recording) fill.set(withTiming(1, { duration: MAX_CLIP_S * 1000, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    else {
      cancelAnimation(fill);
      fill.set(0);
    }
  }, [recording]);

  // The lock comes up beside the shutter once a hold is recording, and goes once it has done its job.
  useEffect(() => {
    // Locked only while a locked clip rolls: a clip that ended (at 15 s, or a call) can never leave a dead stop square.
    lockedNow.set(recording && locked);
    if (recording && !locked) lockShown.set(withSpring(1, OBJECT));
    else if (recording && locked) {
      lockPop.set(withSequence(withSpring(1.25, SNAP), withSpring(1, SNAP)));
      lockShown.set(withDelay(450, withTiming(0, { duration: SCREEN_MS })));
      // The arc now counts to 60 s: it eases back to where those seconds sit on the longer clock, then runs on.
      const seconds = fill.get() * MAX_CLIP_S;
      cancelAnimation(fill);
      fill.set(withSequence(
        withTiming(seconds / MAX_LOCKED_S, { duration: SCREEN_MS, reduceMotion: ReduceMotion.Never }),
        withTiming(1, { duration: Math.max(0, (MAX_LOCKED_S - seconds) * 1000 - SCREEN_MS), easing: Easing.linear, reduceMotion: ReduceMotion.Never }),
      ));
    } else lockShown.set(withTiming(0, { duration: SWAP_MS }));
  }, [recording, locked]);

  // Photo on a quick tap; with a locked clip rolling the same tap is Stop.
  const tap = useTapGesture({
    enabled: !disabled,
    maxDuration: HOLD_MS,
    onBegin: () => {
      pressed.set(withTiming(1, { duration: PRESS_MS }));
    },
    onActivate: () => {
      if (lockedNow.get()) scheduleOnRN(onStop);
      else scheduleOnRN(onPhoto);
    },
    onFinalize: () => {
      pressed.set(withTiming(0, { duration: SWAP_MS }));
    },
  });

  // A hold starts the clip; the drag that follows it is the slide to the lock.
  const hold = usePanGesture({
    enabled: !disabled && canRecord,
    activateAfterLongPress: HOLD_MS,
    onBegin: () => {
      holdOnStop.set(lockedNow.get());
      pressed.set(withTiming(1, { duration: PRESS_MS }));
    },
    onActivate: () => {
      if (!lockedNow.get()) scheduleOnRN(onHoldStart);
    },
    onUpdate: (e) => {
      if (lockedNow.get() || !rolling.get()) return;
      // 1:1 toward the lock, a little rubber band the other way.
      const dx = e.translationX < 0 ? Math.max(e.translationX, -reach) : e.translationX * 0.15;
      x.set(dx);
      if (-dx >= reach - LOCK / 2) {
        lockedNow.set(true);
        x.set(withSpring(0, SNAP));
        scheduleOnRN(onLock);
      }
    },
    onDeactivate: () => {
      // A hold on the stop square stops on release; locked during this hold, the clip rolls on; otherwise it ends.
      x.set(withSpring(0, SNAP));
      if (holdOnStop.get()) scheduleOnRN(onStop);
      else if (!lockedNow.get()) scheduleOnRN(onHoldEnd);
    },
    onFinalize: () => {
      pressed.set(withTiming(0, { duration: SWAP_MS }));
    },
  });

  const gesture = useCompetingGestures(hold, tap);

  // Each half of the arc is a half-ring turning inside a clip that shows one side of the circle.
  const firstHalf = useAnimatedStyle(() => ({ transform: [{ rotate: `${225 + Math.min(fill.get(), 0.5) * 360}deg` }] }));
  // Hidden until it is needed: a waiting half-arc leaves an anti-aliased sliver along the seam.
  const secondHalf = useAnimatedStyle(() => ({
    opacity: fill.get() > 0.5 ? 1 : 0,
    transform: [{ rotate: `${45 + Math.max(fill.get() - 0.5, 0) * 360}deg` }],
  }));
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { scale: (1 + 0.15 * grown.get()) * (1 - 0.06 * pressed.get()) }],
  }));
  // The lock grows a little as the shutter nears it, so the finger knows it is going the right way.
  const lockStyle = useAnimatedStyle(() => {
    const near = interpolate(-x.get(), [0, reach - LOCK / 2], [0, 1], 'clamp');
    return {
      opacity: lockShown.get(),
      transform: [
        { translateX: interpolate(lockShown.get(), [0, 1], [24, 0]) },
        { scale: (0.7 + 0.3 * lockShown.get()) * (1 + 0.18 * near) * lockPop.get() },
      ],
    };
  });

  const morph = {
    transitionProperty: ['transform', 'borderRadius', 'backgroundColor'] as ('transform' | 'borderRadius' | 'backgroundColor')[],
    transitionDuration: reduced ? 0 : SCREEN_MS,
    transitionTimingFunction: motion.easeCss,
  } as const;

  return (
    <View>
      <Animated.View pointerEvents="none" style={[s.lock, { left: SIZE / 2 - reach - LOCK / 2 }, lockStyle]}>
        <SymbolView name={locked ? 'lock.fill' : 'lock.open.fill'} size={18} weight="semibold" tintColor={locked ? videoChrome.red : videoChrome.text} />
      </Animated.View>
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={locked ? 'Stop recording' : recording ? 'Recording' : 'Take photo'}
          accessibilityHint={!recording && canRecord ? 'Swipe up or down to film a clip.' : undefined}
          accessibilityState={{ disabled }}
          accessibilityActions={canRecord ? [{ name: 'record', label: recording ? 'Stop recording' : 'Record a clip' }] : undefined}
          // VoiceOver cannot hold and slide: its record action starts a locked clip, and the same action stops it.
          onAccessibilityAction={() => {
            if (disabled) return;
            if (recording) onStop();
            else {
              onHoldStart();
              onLock(); // locks only if the clip started (no microphone yet: the hold asked for it instead)
            }
          }}
          onAccessibilityTap={() => !disabled && (locked ? onStop() : onPhoto())}
          hitSlop={8}
          style={[s.ring, slide]}
        >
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
          {/* Red, the recording colour: orange is kept for the dot, the main button and the countdown. Locked, it is
              the stop square. */}
          <Animated.View
            style={[s.button, morph, {
              backgroundColor: recording ? videoChrome.red : videoChrome.text,
              borderRadius: locked ? radius.card : INNER / 2,
              transform: [{ scale: locked ? 0.42 : recording ? 0.5 : 1 }],
            }]}
          />
        </Animated.View>
      </GestureDetector>
    </View>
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
  button: { width: INNER, height: INNER },
  // The ink at 55%, not Glass: the lock fades in and out, and glass must never be faded with opacity.
  lock: {
    position: 'absolute', top: (SIZE - LOCK) / 2, width: LOCK, height: LOCK, borderRadius: LOCK / 2,
    alignItems: 'center', justifyContent: 'center', backgroundColor: `${videoChrome.bg}8C`,
    borderWidth: StyleSheet.hairlineWidth, borderColor: videoChrome.line,
  },
});
