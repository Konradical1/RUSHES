import { BlurView } from 'expo-blur';
import { Asset } from 'expo-asset';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, useExclusiveGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { reportOrBlock } from '@/components/home/moderation';
import { ReelVideo } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, Text } from '@/components/ui';
import { ME_ID, styleNames } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Demo, Reel } from '@/data/types';
import { tap } from '@/lib/feedback';
import { nextPremiere } from '@/lib/premiere';
// Pages are exactly one window tall and never scroll, so their text stops growing at FIXED_MAX_SCALE.
import { FIXED_MAX_SCALE, OnVideo, space, videoChrome } from '@/theme';

export type Insets = { top: number; bottom: number };

/** Which premiere the friends feed shows: tonight's once it has happened, otherwise last night's. */
export const feedPremiere = (demo: Demo): Reel['premiere'] => (demo.afterPremiere ? 'tonight' : 'lastNight');

/** The 21:00 the countdowns run to. With "It's after the premiere" on, today's has happened, so it is tomorrow's. */
export function countdownPremiere(now: Date, demo: Demo) {
  const next = nextPremiere(now);
  return demo.afterPremiere && next.getDate() === now.getDate() ? nextPremiere(next) : next;
}

/** The line under "not here." wherever a reel is missing. */
export const REEL_GONE = "this reel was removed, or it's from someone you blocked.";

/** Post-to-see: friends' reels from the latest premiere stay locked until you have a reel for it. */
export const isLocked = (reel: Reel, demo: Demo) =>
  !demo.hasReelTonight && reel.userId !== ME_ID && reel.premiere === feedPremiere(demo);

export function premiereLabel(premiere: Reel['premiere']) {
  if (premiere === 'tonight') return 'tonight';
  if (premiere === 'lastNight') return 'last night';
  const [y, m, d] = premiere.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Soft dark scrim under text on video, so it reads on any footage. From the bottom it is mid-dark 30% of the way up. */
export function Scrim({ height, from = 'bottom' }: { height: number; from?: 'top' | 'bottom' }) {
  const clear = `${videoChrome.bg}00`;
  const mid = `${videoChrome.bg}A6`;
  const deep = `${videoChrome.bg}E6`;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={from === 'bottom' ? [clear, mid, deep] : [deep, mid, clear]}
      locations={from === 'bottom' ? [0, 0.3, 1] : null}
      style={[s.scrim, from === 'bottom' ? { bottom: 0 } : { top: 0 }, { height }]}
    />
  );
}

type Props = {
  reel: Reel;
  height: number;
  insets: Insets;
  near: boolean; // mount the player (the visible page and its neighbours)
  active: boolean; // the visible page
  muted: boolean;
  onToggleMute: () => void;
  locked: boolean;
};

/** One friend reel, full bleed: tap for sound, double-tap to like, actions on the right. */
export function ReelPage({ reel, height, insets, near, active, muted, onToggleMute, locked }: Props) {
  const { user, toggleLike, block } = useStore();
  const author = user(reel.userId);
  const name = author?.username ?? 'someone';
  const mine = reel.userId === ME_ID;
  const [burst, setBurst] = useState<{ id: number; x: number; y: number } | null>(null);
  const sharing = useRef(false);

  const like = () => {
    tap();
    toggleLike(reel.id);
  };
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    maxDelay: 300, // a single tap (sound) waits this long to rule out a second one
    runOnJS: true,
    onActivate: (e) => {
      tap();
      if (!reel.likedByMe) toggleLike(reel.id);
      setBurst({ id: Date.now(), x: e.x, y: e.y });
    },
  });
  const singleTap = useTapGesture({ runOnJS: true, onActivate: onToggleMute });
  const taps = useExclusiveGestures(doubleTap, singleTap);

  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    try {
      // The share sheet needs a file on disk; a bundled reel is copied to the cache first.
      const [file] = await Asset.loadAsync(reel.video);
      if (!file.localUri) throw new Error('no local file');
      await Sharing.shareAsync(file.localUri);
    } catch {
      Alert.alert("Couldn't share this reel", 'Try again in a moment.');
    } finally {
      sharing.current = false;
    }
  };

  const byline = (
    <Pressable
      onPress={() => router.push(mine ? '/profile' : `/user/${reel.userId}`)}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${styleNames[reel.style]}, ${premiereLabel(reel.premiere)}`}
      accessibilityHint={mine ? 'Opens your profile' : 'Opens their page'}
      style={s.byline}
    >
      {author && <Avatar user={author} size={40} />}
      <View style={s.shrink}>
        <Text style={s.name} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{name}</Text>
        <Text variant="subhead" style={s.meta} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {styleNames[reel.style]} · {premiereLabel(reel.premiere)}
        </Text>
      </View>
    </Pressable>
  );

  return (
    <OnVideo>
      <View style={[s.page, { height }]}>
        {near && <ReelVideo source={reel.video} active={active && !locked} muted={muted} />}
        {/* Locked: soft enough that you can tell a real reel is behind it, too soft to read anything in it. */}
        {locked && <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill} />}
        {/* Same top scrim as your own reel: the status bar, the pill and a back button read on bright footage. */}
        <Scrim from="top" height={insets.top + 96} />
        {/* Unlocked it starts under the captions' band and is mid-dark by the top of the action column. Locked it is
            the ground for the words and the button only; the rest of the frame stays footage. */}
        <Scrim height={Math.round(height * (locked ? 0.5 : 0.45))} />
        {locked ? (
          <View style={[s.lock, { paddingBottom: insets.bottom + space.l }]}>
            <View style={s.lockWords}>
              <View style={s.lockByline}>{byline}</View>
              <BigWords words={['post', 'to', 'see.']} />
              <Text style={s.meta} maxFontSizeMultiplier={FIXED_MAX_SCALE}>your friends' reels unlock when yours exists.</Text>
            </View>
            {/* Shown full screen (reel/[id]) it must pop back to the tabs first; on Home, dismissTo does nothing. */}
            <Button title="Open camera" onPress={() => (router.canDismiss() ? router.dismissTo('/camera') : router.navigate('/camera'))} />
          </View>
        ) : (
          <>
            <GestureDetector gesture={taps}>
              <View
                style={StyleSheet.absoluteFill}
                accessible
                accessibilityRole="button"
                accessibilityLabel={`${name}'s reel, sound ${muted ? 'off' : 'on'}`}
                accessibilityHint={`Turns sound ${muted ? 'on' : 'off'}`}
                onAccessibilityTap={onToggleMute}
              />
            </GestureDetector>
            {burst && <HeartBurst key={burst.id} x={burst.x} y={burst.y} />}
            {/* Sound sits up top, level with the pill: the reels' burned-in captions fill the middle band of the frame
                (about 42-54% of its height), so the column below stays short enough to start under it. */}
            <View style={[s.sound, { top: insets.top + space.xs }]}>
              <Action
                icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'}
                label={muted ? 'Turn sound on' : 'Turn sound off'}
                onPress={onToggleMute}
              />
            </View>
            <View pointerEvents="box-none" style={[s.chrome, { paddingBottom: insets.bottom + space.l }]}>
              <View style={s.grow}>{byline}</View>
              <View style={s.actions}>
                <Action
                  icon="heart.fill"
                  tint={reel.likedByMe ? videoChrome.red : undefined}
                  count={reel.likes}
                  label={`Like, ${reel.likes} likes`}
                  selected={reel.likedByMe}
                  onPress={like}
                />
                <Action
                  icon="bubble.right.fill"
                  count={reel.comments.length}
                  label={`Comments, ${reel.comments.length}`}
                  onPress={() => router.push(`/comments/${reel.id}`)}
                />
                <Action icon="arrowshape.turn.up.right.fill" label="Share reel" onPress={share} />
                {!mine && <Action icon="ellipsis" label="More" onPress={() => reportOrBlock('reel', name, () => block(reel.userId))} />}
              </View>
            </View>
          </>
        )}
      </View>
    </OnVideo>
  );
}

type ActionProps = { icon: SFSymbol; label: string; onPress: () => void; count?: number; tint?: string; selected?: boolean };

function Action({ icon, label, onPress, count, tint = videoChrome.text, selected }: ActionProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [s.action, pressed && s.pressed]}
    >
      <SymbolView name={icon} size={28} tintColor={tint} />
      {count !== undefined && (
        // Capped lower than the other lines: at 1.5x a count fills its 64 pt step and reads as the next icon's.
        // The number is in the button's label too.
        <Text variant="caption" style={s.count} maxFontSizeMultiplier={1.2}>
          {count}
        </Text>
      )}
    </Pressable>
  );
}

/** The one flourish: a heart that pops at the double-tap point. With Reduce Motion it only fades. */
function HeartBurst({ x, y }: { x: number; y: number }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withTiming(1, { duration: 700, reduceMotion: ReduceMotion.Never }));
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(t.get(), [0, 0.15, 0.6, 1], [0, 1, 1, 0]),
    transform: [{ scale: reduced ? 1 : interpolate(t.get(), [0, 0.25, 0.4, 1], [0.4, 1.2, 1, 1.1]) }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[s.burst, { left: x - BURST / 2, top: y - BURST / 2 }, style]}>
      <SymbolView name="heart.fill" size={BURST} tintColor={videoChrome.red} />
    </Animated.View>
  );
}

const BURST = 96;

const s = StyleSheet.create({
  page: { backgroundColor: videoChrome.bg, overflow: 'hidden' },
  scrim: { position: 'absolute', left: 0, right: 0 },
  chrome: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'flex-end', paddingLeft: space.side, paddingRight: space.s, gap: space.m },
  grow: { flex: 1 },
  byline: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44, paddingBottom: space.xs },
  shrink: { flexShrink: 1 },
  name: { fontWeight: '600' },
  // On video the second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
  meta: { color: `${videoChrome.text}CC` },
  // The empty foot of the last step hangs into the bottom margin, so the last icon lines up with the avatar.
  actions: { alignItems: 'center', marginBottom: -space.l },
  sound: { position: 'absolute', right: space.s },
  // No shadow: the bottom scrim already sits behind this column, and a shadow on a clear view is slow to draw.
  // Every action is one 64 pt step with its icon at the same height, count or not, so the icons sit evenly spaced.
  action: { width: 52, height: 64, alignItems: 'center', paddingTop: space.s },
  pressed: { opacity: 0.6 },
  count: { fontWeight: '600', marginTop: 2 },
  burst: { position: 'absolute', width: BURST, height: BURST },
  lock: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', paddingHorizontal: space.side, gap: space.xl },
  lockWords: { gap: space.m },
  lockByline: { marginBottom: space.l },
});
