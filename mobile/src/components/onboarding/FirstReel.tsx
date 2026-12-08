import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Shade } from '@/components/film';
import { PostButton, PostStamp, usePost } from '@/components/home/Post';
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
 * Page 8: your first reel, full screen with sound, from its link. Post (and "Not now") appear when the reel ends or on
 * a tap; posted, the stamp lands and "Keep going" moves on. "Keep going" alone, at once, when it fails to load. Its
 * poster and a spinner cover it until the first frame is drawn.
 */
export function FirstReel({ reel, onPlaying, onKeep }: Props) {
  const insets = useSafeAreaInsets();
  const [keep, setKeep] = useState(false);
  const [ended, setEnded] = useState(false);
  const [shown, setShown] = useState(false); // the first frame is on screen
  const p = usePost(reel);
  const player = useVideoPlayer(reel.videoUrl);
  useEventListener(player, 'playToEnd', () => {
    setKeep(true);
    setEnded(true);
  });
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
        <Pressable
          style={StyleSheet.absoluteFill}
          onPressIn={() => setKeep(true)}
          accessibilityRole="button"
          accessibilityLabel="Your first reel"
          accessibilityHint="Shows the Post button."
        >
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            nativeControls={false}
            allowsVideoFrameAnalysis={false}
            onFirstFrameRender={() => setShown(true)}
          />
        </Pressable>
        {!shown && !failed && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.loading]}>
            {reel.posterUrl && <Image source={reel.posterUrl} style={StyleSheet.absoluteFill} contentFit="cover" />}
            <ActivityIndicator color={videoChrome.text} accessibilityLabel="Loading your reel" />
          </View>
        )}
        {/* So the status bar reads over a bright sky. */}
        <Shade from="top" height={insets.top + space.xxl} />
        {failed && (
          <View style={[StyleSheet.absoluteFill, s.failed]} pointerEvents="none">
            <Text variant="subhead" color="textMuted" style={s.centred}>your reel didn't load here. it's saved, and it'll be on Home.</Text>
          </View>
        )}
        {!failed && <PostStamp p={p} style={s.stampAt} />}
        {(keep || failed) && <Shade height="30%" />}
        {(keep || failed) && (
          <Animated.View entering={FadeIn.duration(motion.swapMs).reduceMotion(ReduceMotion.Never)} style={[s.keep, { paddingBottom: insets.bottom + space.s }]}>
            {failed ? (
              <Button title="Keep going" onPress={keepIt} />
            ) : (
              <>
                <PostButton p={p} ended={ended} lineStyle={s.centred} style={p.done && s.middle} />
                {/* Posting stays a choice: the reel is on Home either way. */}
                {p.done ? <Button title="Keep going" onPress={keepIt} /> : <Button variant="quiet" title="Not now" onPress={keepIt} />}
              </>
            )}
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
  loading: { alignItems: 'center', justifyContent: 'center' },
  keep: { position: 'absolute', left: space.side, right: space.side, bottom: 0, gap: space.xs },
  middle: { justifyContent: 'center' },
  stampAt: { position: 'absolute', right: space.xxl, top: '30%' },
});
