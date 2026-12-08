import { useEvent, useEventListener } from 'expo';
import { Image, type ImageProps } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { createVideoPlayer, useVideoPlayer, VideoView, type VideoPlayer, type VideoSource, type VideoThumbnail } from 'expo-video';
import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import { holdAudio } from '@/lib/feedback';
import { radius, space, videoChrome } from '@/theme';

type ReelVideoProps = {
  source: VideoSource; // a require()'d mp4, or a file/remote uri
  active: boolean; // plays only while true (and the app is in front and this screen is focused)
  muted?: boolean; // default true
  poster?: ImageProps['source']; // a frame of the video (a reel's `poster`), shown until the first frame and when loading fails
  posterColor?: string; // the ground under the poster, or instead of one
  failed?: string | null; // said over the poster when it can't load; null leaves the poster alone
  accessibilityLabel?: string;
  onEnd?: () => void; // each time it plays to the end, before it loops
  onError?: () => void; // it couldn't load (a link that ran out, no connection)
  ref?: Ref<VideoPlayer>; // the player, to read or set where it is (notes)
};

/** One looping reel filling its parent, always cover-fit, no native controls. Pauses in the background and off-screen. */
export function ReelVideo({ source, active, muted = true, poster, posterColor = videoChrome.surface, failed = "this reel didn't load.", accessibilityLabel, onEnd, onError, ref }: ReelVideoProps) {
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.muted = muted;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  useEventListener(player, 'playToEnd', () => onEnd?.());
  useEffect(() => {
    if (status === 'error') onError?.();
  }, [status]);
  useImperativeHandle(ref, () => player, [player]);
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

  // While this reel plays with sound it owns the audio session, and UI sounds leave the session alone.
  useEffect(() => {
    holdAudio(player, playing && !muted);
    return () => holdAudio(player, false);
  }, [player, playing, muted]);

  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      style={[StyleSheet.absoluteFill, { backgroundColor: posterColor, overflow: 'hidden' }]}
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
          {poster != null && <Image source={poster} style={StyleSheet.absoluteFill} contentFit="cover" />}
          {status === 'error' && !!failed && (
            <Text variant="subhead" style={s.failed}>
              {failed}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

// One first frame per video, made once per session. Bundled reels ship a poster image; this is only for the clips filmed
// or picked today, which have no picture of their own.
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
      // Home's big picture is about 1000 px wide on a 3x phone. ponytail: one full-size frame per video, kept for the
      // session (about 8 MB each); make a small one for thumbnails too if a day of many videos shows up in memory.
      .then(() => player.generateThumbnailsAsync(0, { maxWidth: 1080 }))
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
  // On a pill of its own, so it reads over any poster.
  failed: { color: videoChrome.text, backgroundColor: `${videoChrome.bg}CC`, paddingHorizontal: space.m, paddingVertical: space.xs, borderRadius: radius.pill, overflow: 'hidden' },
});
