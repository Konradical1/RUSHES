import { useEvent } from 'expo';
import { useIsFocused } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui';
import { videoChrome } from '@/theme';

export type ReelVideoProps = {
  source: VideoSource; // a require()'d mp4, or a file/remote uri
  active: boolean; // plays only while true (and the app is in front and this screen is focused)
  muted?: boolean; // default true
  fill?: boolean; // absolutely fill the parent; otherwise size it with `style`
  posterColor?: string; // shown until the first frame and when loading fails
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/** One looping reel, always cover-fit, no native controls. Pauses in the background and off-screen. */
export function ReelVideo({ source, active, muted = true, fill = false, posterColor = videoChrome.surface, style, accessibilityLabel }: ReelVideoProps) {
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.muted = muted;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [firstFrame, setFirstFrame] = useState(false);
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  const playing = active && focused && appActive;
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      style={[fill ? StyleSheet.absoluteFill : null, { backgroundColor: posterColor, overflow: 'hidden' }, style]}
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        allowsVideoFrameAnalysis={false}
        onFirstFrameRender={() => setFirstFrame(true)}
      />
      {(!firstFrame || status === 'error') && (
        <View style={[StyleSheet.absoluteFill, s.poster, { backgroundColor: posterColor }]}>
          {status === 'error' && (
            <Text variant="subhead" style={{ color: videoChrome.textMuted }}>
              This reel didn't load.
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  poster: { alignItems: 'center', justifyContent: 'center' },
});
