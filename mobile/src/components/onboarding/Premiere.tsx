import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text as RNText, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useReducedMotion,
  useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Shade } from '@/components/film';
import { Button, Text } from '@/components/ui';
import { genre } from '@/data/mock';
import type { Style } from '@/data/types';
import { clap, holdAudio, projector, select } from '@/lib/feedback';
import { displayType, motion, OnVideo, space, videoChrome } from '@/theme';

const never = ReduceMotion.Never;
const ink = videoChrome.onAccent;
const DOT = 24; // the flood starts as the dot

type Props = {
  style: Style; // the genre of the first reel
  onPlaying: (playing: boolean) => void;
  onKeep: () => void;
};

/**
 * Page 7. The dot floods the screen orange, a film leader counts 3, 2, 1 with the projector running under it, and on
 * the clap it cuts to the first reel, full screen, with sound. A tap anywhere skips the count. "Keep it" appears when
 * the reel ends or on a tap.
 */
export function Premiere({ style, onPlaying, onKeep }: Props) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const g = genre[style];
  const [count, setCount] = useState(0); // 0 while the orange floods in, then 3, 2, 1
  const [reel, setReel] = useState(false);
  const [keep, setKeep] = useState(false);
  const flood = useSharedValue(0);
  const clock = useSharedValue(0); // seconds of leader run, 0 to 3: the sweep hand and the digits both read it
  const stopProjector = useRef(() => {});

  const player = useVideoPlayer(g.video);
  useEventListener(player, 'playToEnd', () => setKeep(true));
  // A reel that fails to load never ends, so it says so and offers "Keep it" straight away.
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const failed = status === 'error';

  const cut = () => setReel(true);
  const digit = (n: number) => {
    setCount(n);
    select();
  };
  const roll = () => {
    digit(3);
    clock.set(withTiming(3, { duration: 3000, easing: Easing.linear, reduceMotion: never }, (finished) => {
      if (finished) scheduleOnRN(cut);
    }));
  };

  useEffect(() => {
    stopProjector.current = projector(); // it spins up under the flood
    flood.set(withTiming(1, { duration: motion.screenMs, easing: motion.ease, reduceMotion: never }, (finished) => {
      if (finished) scheduleOnRN(roll);
    }));
    return () => stopProjector.current();
  }, []);

  useAnimatedReaction(
    () => Math.floor(clock.get()),
    (second, was) => {
      if (was !== null && second !== was && second < 3) scheduleOnRN(digit, 3 - second);
    },
  );

  useEffect(() => {
    if (!reel) return;
    cancelAnimation(flood); // a tap during the flood skips the leader too
    cancelAnimation(clock);
    stopProjector.current();
    holdAudio(player, true); // the reel has sound: UI sounds leave the audio session alone until it is done
    clap();
    onPlaying(true);
    player.play();
    // expo-video pauses in the background; pick the reel up again on return unless it already ended.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && player.currentTime < player.duration - 0.1) player.play();
    });
    return () => {
      sub.remove();
      holdAudio(player, false);
    };
  }, [reel]);

  const keepIt = () => {
    player.pause();
    onPlaying(false);
    onKeep();
  };

  const cover = Math.hypot(width, height) * 1.05;
  const flooding = useAnimatedStyle(() =>
    reduced ? { opacity: flood.get() } : { transform: [{ scale: DOT / cover + (1 - DOT / cover) * flood.get() }] },
  );
  const sweeping = useAnimatedStyle(() => ({ transform: [{ rotate: `${clock.get() * 360}deg` }] }));
  // The same leader as Home's last ten seconds (Leader.tsx): two rings, full-ink cross hairs, the same digit size.
  const ring = width * 0.86;

  if (reel) {
    return (
      <OnVideo>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: videoChrome.bg }]}>
          <Image source={g.poster} style={StyleSheet.absoluteFill} contentFit="cover" />
          <Pressable
            style={StyleSheet.absoluteFill}
            onPressIn={() => setKeep(true)}
            accessibilityRole="button"
            accessibilityLabel="Your first reel"
            accessibilityHint="Shows the Keep it button."
          >
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
          </Pressable>
          {/* So the status bar reads over a bright sky. */}
          <Shade from="top" height={insets.top + space.xxl} />
          {failed && (
            <View style={[StyleSheet.absoluteFill, s.failed]} pointerEvents="none">
              <Text variant="subhead" color="textMuted">This reel didn't load.</Text>
            </View>
          )}
          {(keep || failed) && <Shade height="30%" />}
          {(keep || failed) && (
            <Animated.View entering={FadeIn.duration(motion.swapMs).reduceMotion(never)} style={[s.keep, { paddingBottom: insets.bottom + space.s }]}>
              <Button title="Keep it" onPress={keepIt} />
            </Animated.View>
          )}
        </View>
      </OnVideo>
    );
  }

  return (
    <Pressable
      style={[StyleSheet.absoluteFill, s.centre]}
      onPressIn={cut}
      accessibilityRole="button"
      accessibilityLabel={count ? `${count}. Your first premiere is starting.` : 'Your first premiere is starting.'}
      accessibilityHint="Skips the countdown."
    >
      <Animated.View style={[s.flood, { width: cover, height: cover, borderRadius: cover / 2 }, flooding]} />
      {count > 0 && (
        <>
          <View style={[s.hair, { width: '100%', height: 2 }]} />
          <View style={[s.hair, { height: '100%', width: 2 }]} />
          <View style={[s.ring, { width: ring, height: ring, borderRadius: ring / 2 }]} />
          <View style={[s.ring, { width: ring * 0.8, height: ring * 0.8, borderRadius: ring * 0.4 }]} />
          {!reduced && (
            <Animated.View style={[s.sweep, { width: ring, height: ring }, sweeping]}>
              <View style={[s.hand, { height: ring / 2 }]} />
            </Animated.View>
          )}
          {/* A cut, like a real leader: the hand is what moves. */}
          <RNText allowFontScaling={false} style={[displayType(Math.min(width * 0.5, 240)), s.digit]}>{count}</RNText>
        </>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  centre: { alignItems: 'center', justifyContent: 'center' },
  flood: { position: 'absolute', backgroundColor: videoChrome.accent },
  hair: { position: 'absolute', backgroundColor: ink },
  ring: { position: 'absolute', borderWidth: 3, borderColor: ink },
  sweep: { position: 'absolute', alignItems: 'center' },
  hand: { width: 4, backgroundColor: ink },
  // Standing on its 1.3 em line the digit's ink sits a little low; the margin puts it on the crosshair.
  digit: { color: ink, marginTop: 0, textAlign: 'center' },
  // Opaque, so it also covers the player's own "can't play" glyph.
  failed: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.side, backgroundColor: videoChrome.bg },
  keep: { position: 'absolute', left: space.side, right: space.side, bottom: 0 },
});
