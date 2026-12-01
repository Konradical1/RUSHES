import { useEvent, useEventListener } from 'expo';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { AppState, Pressable, Text as RNText, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components/ui';
import { sampleVideos } from '@/data/mock';
import { riser, tick } from '@/lib/feedback';
import { fonts, OnVideo, space, videoChrome } from '@/theme';

/** When "3" appears: after the dot has flooded the screen and the riser has built up. */
const FIRST_COUNT_MS = 1500;
const never = ReduceMotion.Never;

type Props = {
  readyAt: number; // when the fake cut finishes (epoch ms)
  onPlaying: (playing: boolean) => void;
  onKeep: () => void;
};

/**
 * Page 7, drawn over the dot once it has flooded the screen orange: 3, 2, 1 in ink, a hold on 1 while
 * the reel is still cutting, then the reel once, full screen, with sound. "Keep it" when it ends or on a tap.
 */
export function Premiere({ readyAt, onPlaying, onKeep }: Props) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [count, setCount] = useState<number | null>(null);
  const [phase, setPhase] = useState<'count' | 'cutting' | 'reel'>('count');
  const [keep, setKeep] = useState(false);
  const player = useVideoPlayer(sampleVideos[0], (p) => {
    p.loop = false;
    p.muted = false;
  });
  useEventListener(player, 'playToEnd', () => setKeep(true));
  // A reel that fails to load never ends, so it says so and offers "Keep it" straight away.
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const failed = status === 'error';

  useEffect(() => {
    riser();
    const timers = [3, 2, 1].map((n, i) =>
      setTimeout(() => {
        setCount(n);
        tick();
      }, FIRST_COUNT_MS + i * 1000),
    );
    timers.push(setTimeout(() => setPhase(Date.now() >= readyAt ? 'reel' : 'cutting'), FIRST_COUNT_MS + 3000));
    return () => timers.forEach(clearTimeout);
  }, [readyAt]);

  useEffect(() => {
    if (phase !== 'cutting') return;
    const t = setTimeout(() => setPhase('reel'), Math.min(readyAt - Date.now(), 6000));
    return () => clearTimeout(t);
  }, [phase, readyAt]);

  useEffect(() => {
    if (phase !== 'reel') return;
    onPlaying(true);
    player.play();
    // expo-video pauses in the background; pick the reel up again on return unless it already ended.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && player.currentTime < player.duration - 0.1) player.play();
    });
    return () => sub.remove();
  }, [phase]);

  const keepIt = () => {
    player.pause();
    onPlaying(false);
    onKeep();
  };

  const digit = Math.min(width * 0.5, 240);

  return (
    <Animated.View exiting={FadeOut.duration(220).reduceMotion(never)} style={StyleSheet.absoluteFill}>
      {phase !== 'reel' && count !== null && (
        <View style={s.center}>
          <Animated.View
            key={count}
            entering={reduced ? FadeIn.reduceMotion(never) : ZoomIn.springify().mass(1).damping(14).stiffness(220).reduceMotion(never)}
            exiting={FadeOut.duration(120).reduceMotion(never)}
          >
            <RNText
              allowFontScaling={false}
              accessibilityRole="header"
              style={{ fontFamily: fonts.display, fontSize: digit, lineHeight: digit * 1.2, letterSpacing: -digit / 64, color: videoChrome.onAccent }}
            >
              {count}.
            </RNText>
          </Animated.View>
          {phase === 'cutting' && (
            // Just under the digit's baseline (about 0.3 em below the centre), without moving the digit.
            <Animated.View entering={FadeIn.duration(220).reduceMotion(never)} style={[s.cutting, { marginTop: digit * 0.3 + space.xl }]}>
              <Text maxFontSizeMultiplier={2} style={[s.cuttingText, { color: videoChrome.onAccent }]}>
                still cutting. your week was a lot.
              </Text>
            </Animated.View>
          )}
        </View>
      )}
      {phase === 'reel' && (
        <OnVideo>
          <Animated.View entering={FadeIn.duration(220).reduceMotion(never)} style={[StyleSheet.absoluteFill, { backgroundColor: videoChrome.bg }]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setKeep(true)}
              accessibilityRole="button"
              accessibilityLabel="Your first reel"
              accessibilityHint="Shows the Keep it button."
            >
              <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
            </Pressable>
            {/* So the status bar reads over a bright sky. */}
            <LinearGradient
              colors={[`${videoChrome.bg}E6`, `${videoChrome.bg}A6`, `${videoChrome.bg}00`]}
              style={[s.scrimTop, { height: insets.top + space.xxl }]}
              pointerEvents="none"
            />
            {failed && (
              <View style={[StyleSheet.absoluteFill, s.failed]} pointerEvents="none">
                <Text variant="subhead" style={{ color: videoChrome.textMuted }}>This reel didn't load.</Text>
              </View>
            )}
            {(keep || failed) && (
              // Deep where the button sits, clear before the reel's caption in the middle of the frame.
              <LinearGradient colors={[`${videoChrome.bg}00`, `${videoChrome.bg}A6`, `${videoChrome.bg}E6`]} style={s.scrim} pointerEvents="none" />
            )}
            {(keep || failed) && (
              <Animated.View
                entering={FadeIn.duration(220).reduceMotion(never)}
                style={[s.keep, { paddingBottom: insets.bottom + space.s }]}
              >
                <Button title="Keep it" onPress={keepIt} />
              </Animated.View>
            )}
          </Animated.View>
        </OnVideo>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // Opaque, so it also covers the player's own "can't play" glyph.
  failed: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.side, backgroundColor: videoChrome.bg },
  cutting: { position: 'absolute', left: space.side, right: space.side, top: '50%' },
  cuttingText: { textAlign: 'center', fontWeight: '600' },
  keep: { position: 'absolute', left: space.side, right: space.side, bottom: 0 },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '30%' },
  scrimTop: { position: 'absolute', left: 0, right: 0, top: 0 },
});
