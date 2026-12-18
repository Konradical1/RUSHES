import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Alert, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, FadeIn, interpolate, LayoutAnimationConfig, useAnimatedStyle, useReducedMotion, useSharedValue,
  withSpring, withTiming,
} from 'react-native-reanimated';
// Not the react-native-screens one used elsewhere: inside a Modal it reports no insets.
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Caps, Poster, Shade } from '@/components/film';
import { GlassButton } from '@/components/Glass';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Press, Text } from '@/components/ui';
import type { RollItem } from '@/data/types';
import { motion, OnVideo, radius, space, videoChrome } from '@/theme';

const OBJECT = motion.object;
const SNAP = motion.snap;
// Plain objects, so a worklet that uses them captures them alone and not all of `motion` (its CSS easing cannot be copied to the UI thread).
const ENTER = { duration: motion.screenMs, easing: motion.ease };
const LEAVE = { duration: motion.swapMs, easing: motion.ease };

const describe = (clip: RollItem, n: number) =>
  `Clip ${n}, a ${clip.kind === 'video' ? 'video' : 'photo'} from ${new Date(clip.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

/** One of today's clips as a poster: the photo itself, or a clip's first frame. A file that will not load leaves the quiet dark frame. */
export function ClipPoster({ clip, children, ...poster }: { clip: RollItem } & Omit<ComponentProps<typeof Poster>, 'source'>) {
  const frame = useFirstFrame(clip.kind === 'video' ? clip.uri : null);
  return (
    <Poster {...poster}>
      <Image source={clip.kind === 'video' ? frame : clip.uri} contentFit="cover" style={StyleSheet.absoluteFill} />
      {children}
    </Poster>
  );
}

// Front to back: degrees of tilt, and an offset as a share of the poster's width. The front one stands straight: it is
// the one that flies in, and a tilted card has to be drawn into a bitmap to keep its edges smooth, which would blur in flight.
const FAN = [{ tilt: 0, x: 0, y: 0 }, { tilt: -5, x: -0.14, y: 0.03 }, { tilt: 7, x: 0.16, y: 0.05 }];

type ClipStackProps = {
  clips: RollItem[]; // oldest first
  width: number; // of one poster
  /** Where a new clip flies in from, relative to its place on the stack: an offset in pt and a starting scale. */
  from: { x: number; y: number; scale: number };
  onOpen: () => void;
};

/**
 * Today's clips as a fanned stack, newest on top; a tap opens the newest. A clip added while the stack is on screen
 * flies in and lands with the object spring (it fades in with Reduce Motion). With no clips it is an empty space of the same size.
 */
export function ClipStack({ clips, width, from, onOpen }: ClipStackProps) {
  const reduced = useReducedMotion();
  const top = clips.slice(-FAN.length);

  const flyIn = () => {
    'worklet';
    return {
      initialValues: { transform: [{ translateX: from.x }, { translateY: from.y }, { scale: from.scale }, { rotate: '-8deg' }] },
      animations: {
        transform: [
          { translateX: withSpring(0, OBJECT) }, { translateY: withSpring(0, OBJECT) },
          { scale: withSpring(1, OBJECT) }, { rotate: withSpring('0deg', OBJECT) },
        ],
      },
    };
  };

  return (
    <Press
      onPress={onOpen}
      disabled={!clips.length}
      accessibilityElementsHidden={!clips.length} // empty, it is only room for the first clip, and VoiceOver skips it
      accessibilityLabel={`${clips.length} ${clips.length === 1 ? 'clip' : 'clips'} today`}
      accessibilityHint="Opens the newest one"
      style={[s.stack, { width }]}
    >
      {/* Nothing flies when the stack first appears, only when a clip joins it. */}
      <LayoutAnimationConfig skipEntering>
        {top.map((clip, i) => {
          const place = FAN[top.length - 1 - i];
          return (
            <Animated.View key={clip.id} entering={reduced ? FadeIn.duration(motion.swapMs) : flyIn} style={StyleSheet.absoluteFill}>
              {/* An older clip slides back as a newer one lands on it. A tilted one is drawn once into a bitmap with a
                  clear margin, so its edges come out smooth instead of stepped. */}
              <Animated.View
                shouldRasterizeIOS={place.tilt !== 0 && !reduced}
                style={[s.margin, {
                  transform: [{ translateX: place.x * width }, { translateY: place.y * width }, { rotate: reduced ? '0deg' : `${place.tilt}deg` }],
                  transitionProperty: 'transform', transitionDuration: motion.screenMs, transitionTimingFunction: motion.easeCss,
                }]}
              >
                <ClipPoster clip={clip} style={{ width }} />
              </Animated.View>
            </Animated.View>
          );
        })}
      </LayoutAnimationConfig>
    </Press>
  );
}

type ClipPreviewProps = {
  clips: RollItem[]; // oldest first, never empty
  onClose: () => void;
  onDelete: (clip: RollItem) => void; // leave it out of the reel, after the system alert confirms it. The last one is passed once the preview has faded out
};

/**
 * Today's clips full screen, opened on the newest: swipe sideways for the others, drag down (or Done) to put them
 * away. The drag is followed 1:1 and released with its own speed. Mount it only while open.
 */
export function ClipPreview({ clips, onClose, onDelete }: ClipPreviewProps) {
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(clips.length - 1);
  const [failed, setFailed] = useState<string[]>([]);
  const shown = useSharedValue(0); // 0 to 1: in on mount, out on close
  const y = useSharedValue(0); // how far it has been dragged down
  const grabbedAt = useSharedValue(0);
  const pages = useRef<ScrollViewInstance>(null);
  const clip = clips[Math.min(index, clips.length - 1)];

  useEffect(() => {
    shown.set(withTiming(1, ENTER));
  }, [shown]);

  const close = () => {
    shown.set(withTiming(0, LEAVE, () => scheduleOnRN(onClose)));
  };

  const drag = usePanGesture({
    activeOffsetY: 12,
    failOffsetX: [-16, 16],
    onBegin: () => {
      cancelAnimation(y); // a finger catches it on its way back up
    },
    onActivate: () => {
      grabbedAt.set(y.get());
    },
    onUpdate: (e) => {
      y.set(Math.max(0, grabbedAt.get() + e.translationY));
    },
    onDeactivate: (e) => {
      if (!e.canceled && (y.get() > height * 0.18 || e.velocityY > 900)) {
        y.set(withSpring(height, { ...SNAP, velocity: e.velocityY }));
        shown.set(withTiming(0, ENTER, () => scheduleOnRN(onClose)));
      } else {
        y.set(withSpring(0, { ...SNAP, velocity: e.velocityY }));
      }
    },
  });

  const backdrop = useAnimatedStyle(() => ({ opacity: shown.get() * interpolate(y.get(), [0, height * 0.6], [1, 0.3], 'clamp') }));
  const card = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: y.get() }, { scale: (0.94 + 0.06 * shown.get()) * (1 - (0.3 * y.get()) / height) }],
  }));

  // The preview stays open on the clip next to it; the last one fades out with the preview.
  const leaveOut = () => {
    if (clips.length === 1) {
      shown.set(withTiming(0, LEAVE, () => scheduleOnRN(onDelete, clip)));
      return;
    }
    // The last page would go out from under the scroll and leave it on nothing: turn back a page first.
    if (clip === clips[clips.length - 1]) pages.current?.scrollTo({ x: (clips.length - 2) * width, animated: true });
    onDelete(clip);
  };

  // It only leaves the reel: the photo or video stays in Photos.
  const confirmDelete = () =>
    Alert.alert("Leave this out of tonight's reel?", Platform.OS === 'ios' ? 'It stays in your Photos.' : 'It stays on your phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave out', style: 'destructive', onPress: leaveOut },
    ]);

  return (
    <Modal visible transparent animationType="none" supportedOrientations={['portrait']} onRequestClose={close}>
      {/* Android draws a Modal in a window of its own, which the app's gesture root is not in: the drag needs its own. */}
      <GestureHandlerRootView style={s.fill}>
        <OnVideo>
          <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, backdrop]} />
          <GestureDetector gesture={drag}>
            <Animated.View style={[s.card, card]}>
              <ScrollView
                ref={pages}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                contentOffset={{ x: (clips.length - 1) * width, y: 0 }}
                // The clip turns over as the page crosses the middle, so its number, Leave out and the playing clip follow the finger.
                scrollEventThrottle={16}
                onScroll={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              >
                {clips.map((c, i) => (
                  <View key={c.id} accessible accessibilityRole="image" accessibilityLabel={describe(c, i + 1)} style={{ width, height }}>
                    {failed.includes(c.id) ? (
                      <NotLoaded />
                    ) : c.kind === 'video' && c === clip ? (
                      <PlayingClip clip={c} />
                    ) : (
                      <StillOf clip={c} onError={() => setFailed((ids) => [...ids, c.id])} />
                    )}
                  </View>
                ))}
              </ScrollView>
              {/* Cover-fit puts the picture under the status bar; the shade keeps the clock, the clip number and Done readable. */}
              <Shade from="top" height={150} />
              <SafeAreaView edges={['top', 'bottom']} pointerEvents="box-none" style={s.chrome}>
                <View pointerEvents="box-none" style={s.top}>
                  <Caps size={28} color="bulb">{`clip ${index + 1}`}</Caps>
                  <GlassButton label="Done" title="Done" onPress={close} />
                </View>
                <GlassButton label="Leave this clip out of tonight's reel" title="Leave out" icon="minus.circle" iconColor={videoChrome.red} onPress={confirmDelete} />
              </SafeAreaView>
            </Animated.View>
          </GestureDetector>
        </OnVideo>
      </GestureHandlerRootView>
    </Modal>
  );
}

/** A photo, or the first frame of a clip that is not the one playing. */
function StillOf({ clip, onError }: { clip: RollItem; onError: () => void }) {
  const frame = useFirstFrame(clip.kind === 'video' ? clip.uri : null);
  if (frame === null) return <NotLoaded />; // a video with no frame to read: Image would get no source, and no error
  return <Image source={clip.kind === 'video' ? frame : clip.uri} contentFit="cover" style={StyleSheet.absoluteFill} onError={onError} />;
}

/** The clip on screen, playing: its first frame stands in until the video shows its own, so it never flashes black. */
function PlayingClip({ clip }: { clip: RollItem }) {
  const frame = useFirstFrame(clip.uri);
  return <ReelVideo source={clip.uri} active muted={false} poster={frame} posterColor={videoChrome.bg} failed="this clip didn't load." />;
}

function NotLoaded() {
  return (
    <View style={[StyleSheet.absoluteFill, s.center]}>
      <Text variant="subhead" color="textMuted">this clip didn't load.</Text>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  stack: { aspectRatio: 9 / 16, zIndex: 1 }, // over its neighbours while a new clip flies in
  margin: { padding: 2, margin: -2 },
  backdrop: { backgroundColor: videoChrome.bg },
  card: { flex: 1, borderRadius: radius.poster, overflow: 'hidden', backgroundColor: videoChrome.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  chrome: { ...StyleSheet.absoluteFill, justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.side, paddingBottom: space.l },
  top: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.s },
});
