import { Asset } from 'expo-asset';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useRef } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { GenreTag, Glow, Poster, Shade } from '@/components/film';
import { reportOrBlock } from '@/components/home/moderation';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, Press, Text } from '@/components/ui';
import { genre, ME_ID } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Demo, Reel } from '@/data/types';
import { tap } from '@/lib/feedback';
// Pages are exactly one window tall and never scroll, so their text stops growing at FIXED_MAX_SCALE.
import { FIXED_MAX_SCALE, OnVideo, space, videoChrome } from '@/theme';

export type Insets = { top: number; bottom: number };

/** Which premiere the friends feed shows: tonight's once it has happened, otherwise last night's. */
export const feedPremiere = (demo: Demo): Reel['premiere'] => (demo.afterPremiere ? 'tonight' : 'lastNight');

/** Your reel for tonight is out: it premiered and you had one. Not while Demo is counting down to a premiere. */
export const reelIsOut = (demo: Demo) => demo.afterPremiere && demo.hasReelTonight && demo.premiereAt === null;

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

type Props = {
  reel: Reel;
  height: number;
  insets: Insets;
  near: boolean; // mount the player (the visible page and its neighbours); every other page is its poster
  active: boolean; // the visible page
  muted: boolean;
  onToggleMute: () => void;
  locked: boolean;
};

const DOUBLE_MS = 300;
// The heart lands inside 200 ms; the rest is it fading, which holds nothing up and restarts on the next double tap.
const BURST_MS = 450;
const BURST = 96;

/** One friend reel, full bleed: tap for sound, double-tap to like, one critic's quote, actions on the right. */
export function ReelPage({ reel, height, insets, near, active, muted, onToggleMute, locked }: Props) {
  const { user, toggleLike, block } = useStore();
  const reduced = useReducedMotion();
  const author = user(reel.userId);
  const name = author?.username ?? 'someone';
  const mine = reel.userId === ME_ID;
  const quote = reel.comments.at(0);
  const critic = quote ? (user(quote.userId)?.username ?? 'someone') : '';
  const sharing = useRef(false);
  const lastTap = useSharedValue(0);
  const heart = useSharedValue(1); // how far the burst has run; 1 is over
  const heartX = useSharedValue(0);
  const heartY = useSharedValue(0);

  // Sound answers the first tap at once. If a second one follows, it takes the toggle back and likes instead.
  const onTap = (second: boolean) => {
    tap();
    onToggleMute();
    if (second && !reel.likedByMe) toggleLike(reel.id);
  };
  const taps = useTapGesture({
    onActivate: (e) => {
      const now = Date.now();
      const second = now - lastTap.get() < DOUBLE_MS;
      lastTap.set(second ? 0 : now);
      if (second) {
        heartX.set(e.x);
        heartY.set(e.y);
        heart.set(0);
        heart.set(withTiming(1, { duration: BURST_MS, reduceMotion: ReduceMotion.Never }));
      }
      scheduleOnRN(onTap, second);
    },
  });
  // With Reduce Motion the heart only fades in and out.
  const burst = useAnimatedStyle(() => ({
    opacity: interpolate(heart.get(), [0, 0.1, 0.6, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: heartX.get() - BURST / 2 },
      { translateY: heartY.get() - BURST / 2 },
      { scale: reduced ? 1 : interpolate(heart.get(), [0, 0.3, 0.45, 1], [0.6, 1.2, 1, 1.05]) },
    ],
  }));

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
  const openComments = () => router.push(`/comments/${reel.id}`);

  return (
    <OnVideo>
      <View style={[s.page, { height }]}>
        {/* The poster is always there, so a page is never blank; behind the lock it is all there is, blurred. */}
        <Image source={reel.poster} blurRadius={locked ? 28 : 0} style={StyleSheet.absoluteFill} contentFit="cover" />
        {near && !locked && <ReelVideo source={reel.video} poster={reel.poster} active={active} muted={muted} />}
        {/* The status bar, the pill and a back button read on bright footage. */}
        <Shade from="top" height={insets.top + 96} />
        {locked ? (
          <Locked reel={reel} name={name} height={height} insets={insets} />
        ) : (
          <>
            <Shade height="45%" />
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
            <Animated.View pointerEvents="none" style={[s.burst, burst]}>
              <SymbolView name="heart.fill" size={BURST} tintColor={videoChrome.red} />
            </Animated.View>
            {/* Sound sits up top, level with the pill: the reels' burned-in captions fill the middle band of the frame
                (about 42-54% of its height), so the column below stays short enough to start under it. */}
            <View style={[s.sound, { top: insets.top + space.xs }]}>
              <Action icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggleMute} />
            </View>
            <View pointerEvents="box-none" style={[s.chrome, { paddingBottom: insets.bottom + space.l }]}>
              <View pointerEvents="box-none" style={s.grow}>
                {quote && (
                  // One run of text, the critic straight after the quote: kept short, it stays under the band where the
                  // reels burn in their captions (down to about 76% of the frame on the recap hook).
                  <Press onPress={openComments} accessibilityLabel={`${critic} says: ${quote.text}`} accessibilityHint="Opens the reviews" style={s.quote}>
                    <Text variant="subhead" style={s.quoteText} numberOfLines={2} maxFontSizeMultiplier={1.3}>
                      “{quote.text}”<Text variant="subhead" style={s.critic}>{`  ${critic}`}</Text>
                    </Text>
                  </Press>
                )}
                <Press
                  onPress={() => router.push(mine ? '/profile' : `/user/${reel.userId}`)}
                  accessibilityLabel={`${name}, ${genre[reel.style].name}, ${premiereLabel(reel.premiere)}`}
                  accessibilityHint={mine ? 'Opens your profile' : 'Opens their page'}
                  style={s.byline}
                >
                  {author && <Avatar user={author} size={40} />}
                  <View style={s.who}>
                    <Text style={s.name} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{name}</Text>
                    <View style={s.tagRow}>
                      <GenreTag id={reel.style} />
                      <Text variant="subhead" style={s.meta} numberOfLines={1} maxFontSizeMultiplier={1.3}>{premiereLabel(reel.premiere)}</Text>
                    </View>
                  </View>
                </Press>
              </View>
              <View style={s.actions}>
                <Action
                  icon={reel.likedByMe ? 'heart.fill' : 'heart'}
                  tint={reel.likedByMe ? videoChrome.red : undefined}
                  count={reel.likes}
                  label={`Like, ${reel.likes} likes`}
                  selected={reel.likedByMe}
                  onPress={() => toggleLike(reel.id)}
                />
                <Action icon="bubble.right.fill" count={reel.comments.length} label={`Reviews, ${reel.comments.length}`} onPress={openComments} />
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

/**
 * Post-to-see, drawn as the exchange it is: your poster for theirs, side by side, and theirs stays out of focus
 * until yours exists. No player is mounted behind it.
 */
function Locked({ reel, name, height, insets }: { reel: Reel; name: string; height: number; insets: Insets }) {
  const { clips } = useStore();
  const { width, fontScale } = useWindowDimensions();
  const newest = clips.at(-1);
  const frame = useFirstFrame(newest?.kind === 'video' ? newest.uri : null);
  // The two posters take the height the words and the button leave, and never more than half the width each.
  const room = height - insets.top - insets.bottom - 300 - 80 * (Math.min(fontScale, FIXED_MAX_SCALE) - 1);
  const inner = width - 2 * space.side;
  const w = Math.max(72, Math.min(inner * 0.56, (room * 0.9 * 9) / 16));
  const title = w * 0.2;

  return (
    <>
      <View style={s.dim} />
      <Shade height="60%" />
      <View style={[s.lock, { paddingTop: insets.top + 60, paddingBottom: insets.bottom + space.l }]}>
        <View style={s.trade} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Poster tilt={-4} style={{ width: w }}>
            {newest ? (
              <>
                <Image source={newest.kind === 'video' ? (frame ?? null) : newest.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
                <Shade />
              </>
            ) : (
              <Glow size={w * 2} style={s.art} />
            )}
            <BigWords words={['yours.']} size={title} style={s.owner} />
          </Poster>
          {/* On a tall phone the two are wide enough to overlap, like cards held in one hand. */}
          <Poster tilt={4} style={{ width: w, marginLeft: Math.min(space.xl, inner - 2 * w) }}>
            <Image source={reel.poster} blurRadius={16} style={StyleSheet.absoluteFill} contentFit="cover" />
            <Shade />
            <GenreTag id={reel.style} style={s.tag} />
            <BigWords words={[`${name}'s.`]} size={Math.min(title, (w - 2 * space.m) / (0.58 * (name.length + 2.4)))} dot={genre[reel.style].color} style={s.owner} />
          </Poster>
        </View>
        <View style={s.lockWords}>
          <BigWords words={['post', 'to', 'see.']} variant="displayMedium" />
          <Text style={s.meta} maxFontSizeMultiplier={FIXED_MAX_SCALE}>a reel for a reel. your friends' reels unlock when yours exists.</Text>
        </View>
        {/* Shown full screen (reel/[id]) it must pop back to the tabs first; on Home, dismissTo does nothing. */}
        <Button title="Open camera" onPress={() => (router.canDismiss() ? router.dismissTo('/camera') : router.navigate('/camera'))} />
      </View>
    </>
  );
}

type ActionProps = { icon: SFSymbol; label: string; onPress: () => void; count?: number; tint?: string; selected?: boolean };

/** One step of the rail. It shrinks under the finger at once (Press), and a changed icon is swapped by the symbol itself. */
export function Action({ icon, label, onPress, count, tint = videoChrome.text, selected }: ActionProps) {
  return (
    <Press onPress={onPress} accessibilityLabel={label} accessibilityState={selected === undefined ? undefined : { selected }} style={s.action}>
      <Image source={`sf:${icon}`} tintColor={tint} transition={SWAP} style={s.icon} />
      {count !== undefined && (
        // Capped lower than the other lines: at 1.5x a count fills its 64 pt step and reads as the next icon's.
        // The number is in the button's label too.
        <Text variant="caption" style={s.count} maxFontSizeMultiplier={1.2}>
          {count}
        </Text>
      )}
    </Press>
  );
}

const SWAP = { effect: 'sf:replace', duration: 140 } as const;

const s = StyleSheet.create({
  page: { backgroundColor: videoChrome.bg, overflow: 'hidden' },
  chrome: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'flex-end', paddingLeft: space.side, paddingRight: space.s, gap: space.m },
  grow: { flex: 1 },
  quote: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  quoteText: { fontWeight: '600' },
  critic: { fontWeight: '400', color: `${videoChrome.text}CC` },
  byline: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.m, minHeight: 44, paddingBottom: space.xs },
  who: { flexShrink: 1, gap: 2 },
  name: { fontWeight: '600' },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  // On video the second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
  meta: { color: `${videoChrome.text}CC` },
  // The empty foot of the last step hangs into the bottom margin, so the last icon lines up with the avatar.
  actions: { alignItems: 'center', marginBottom: -space.l },
  sound: { position: 'absolute', right: space.s },
  // No shadow: the bottom shade already sits behind this column, and a shadow on a clear view is slow to draw.
  // Every action is one 64 pt step with its icon at the same height, count or not, so the icons sit evenly spaced.
  action: { width: 52, height: 64, alignItems: 'center', paddingTop: space.s },
  icon: { width: 30, height: 30, fontSize: 28 },
  count: { fontWeight: '600', marginTop: 2 },
  burst: { position: 'absolute', left: 0, top: 0, width: BURST, height: BURST },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: `${videoChrome.bg}73` },
  lock: { ...StyleSheet.absoluteFill, paddingHorizontal: space.side, gap: space.xl },
  trade: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  art: { position: 'absolute', alignSelf: 'center', top: '-10%' },
  owner: { position: 'absolute', left: space.m, right: space.m, bottom: space.m },
  tag: { position: 'absolute', left: space.s, top: space.s },
  lockWords: { gap: space.m },
});
