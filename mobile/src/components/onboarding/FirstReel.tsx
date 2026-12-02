import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Shade } from '@/components/film';
import { Button, Text } from '@/components/ui';
import type { Reel } from '@/data/types';
import { holdAudio } from '@/lib/feedback';
import { motion, OnVideo, space, videoChrome } from '@/theme';

type Props = {
  reel: Reel; // your first reel, with its videoUrl
  onPlaying: (playing: boolean) => void;
  onKeep: () => void;
};

/**
 * Page 8: your first reel, full screen with sound, from its link. "Keep it" appears when the reel ends, on a tap, or
 * at once when it fails to load.
 */
export function FirstReel({ reel, onPlaying, onKeep }: Props) {
  const insets = useSafeAreaInsets();
  const [keep, setKeep] = useState(false);
  const player = useVideoPlayer(reel.videoUrl);
  useEventListener(player, 'playToEnd', () => setKeep(true));
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const failed = status === 'error';

  useEffect(() => {
    holdAudio(player, true); // the reel has sound: UI sounds leave the audio session alone until it is done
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
  }, []);

  const keepIt = () => {
    player.pause();
    onPlaying(false);
    onKeep();
  };

  return (
    <OnVideo>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: videoChrome.bg }]}>
        {reel.posterUrl && <Image source={reel.posterUrl} style={StyleSheet.absoluteFill} contentFit="cover" />}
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
            <Text variant="subhead" color="textMuted" style={s.centred}>Your reel didn't load. It's saved, and you can watch it on Home.</Text>
          </View>
        )}
        {(keep || failed) && <Shade height="30%" />}
        {(keep || failed) && (
          <Animated.View entering={FadeIn.duration(motion.swapMs).reduceMotion(ReduceMotion.Never)} style={[s.keep, { paddingBottom: insets.bottom + space.s }]}>
            <Button title="Keep it" onPress={keepIt} />
          </Animated.View>
        )}
      </View>
    </OnVideo>
  );
}

const s = StyleSheet.create({
  // Opaque, so it also covers the player's own "can't play" glyph.
  failed: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.side, backgroundColor: videoChrome.bg },
  centred: { textAlign: 'center' },
  keep: { position: 'absolute', left: space.side, right: space.side, bottom: 0 },
});
