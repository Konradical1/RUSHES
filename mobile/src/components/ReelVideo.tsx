import { useEvent } from 'expo';
import { useIsFocused } from 'expo-router';
import { createVideoPlayer, useVideoPlayer, VideoView, type VideoSource, type VideoThumbnail } from 'expo-video';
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

// One first frame per video (a require()'d reel or a clip's file uri), made once per session.
const frames = new Map<number | string, Promise<VideoThumbnail | null>>();

function firstFrame(video: number | string) {
  let frame = frames.get(video);
  if (!frame) {
    const player = createVideoPlayer(video);
    const settled = (status: string) => status === 'readyToPlay' || status === 'error';
    // Wait for the item to load: before that, iOS has nothing to read a frame from and returns none.
    frame = new Promise<void>((resolve) => {
      if (settled(player.status)) return resolve();
      const sub = player.addListener('statusChange', ({ status }) => {
        if (settled(status)) {
          sub.remove();
          resolve();
        }
      });
    })
      .then(() => player.generateThumbnailsAsync(0, { maxWidth: 360 }))
      .then(([t]) => t ?? null, () => null)
      .finally(() => player.release());
    frames.set(video, frame);
  }
  return frame;
}

/** A video's first frame for a thumbnail: undefined while it loads, null if it can't be read. Pass null to skip. */
export function useFirstFrame(video: number | string | null) {
  const [frame, setFrame] = useState<VideoThumbnail | null | undefined>(undefined);
  useEffect(() => {
    if (video === null) return;
    let live = true;
    firstFrame(video).then((f) => live && setFrame(f));
    return () => {
      live = false;
    };
  }, [video]);
  return frame;
}

const s = StyleSheet.create({
  poster: { alignItems: 'center', justifyContent: 'center' },
});
