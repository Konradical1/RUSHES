// The camera-roll pictures of onboarding: Roll (page 7, and page 5 with photos off), Wall (page 5), Picks (page 7: the
// first reel's picks to review) and Making (page 7 while the first reel is made). Photos are read here, shown here and
// kept nowhere.
import { LinearGradient } from 'expo-linear-gradient';
import { AssetField, Query } from 'expo-media-library';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Animated, {
  Easing, FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Caps, Poster, Shade } from '@/components/film';
import { Press } from '@/components/ui';
import type { RollItem } from '@/data/types';
import { shutter } from '@/lib/feedback';
import { motion, radius, space, useTheme, videoChrome } from '@/theme';
import { CLIPS, landing } from './Pictures';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LAUNDRY = require('../../../assets/clips/clip4.jpg');
const REDACTED = [0.82, 0.6, 0.7]; // the bars across the poster while photos are off, as parts of its width
const OBJECT = motion.object;

type Box = { w: number; h: number };

// The shutter goes off once per launch: pages are re-keyed as their state changes, and each would fire it again.
let shot = false;
const shutterOnce = () => {
  if (shot) return;
  shot = true;
  shutter();
};

/**
 * Up to `limit` of the last seven days' photos and videos, newest first, as ids expo-image shows (`ph://...`). null
 * until read (and while `on` is false); [] for an empty week or a failed read (the page's words come from the store).
 */
function useWeek(on: boolean, limit: number) {
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    new Query()
      .gte(AssetField.CREATION_TIME, Date.now() - WEEK_MS)
      .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
      .limit(limit)
      .exeForMetadata()
      .then((items) => live && setIds(items.map((a) => a.id)))
      .catch(() => live && setIds([]));
    return () => {
      live = false;
    };
  }, [on]);
  return ids;
}

/**
 * A poster for the camera roll, on a still of somebody's floor of laundry. Once photos are allowed, up to eight from
 * the last seven days land on it as a growing stack of posters. Denied, the poster is redacted.
 */
export function Roll({ w, h, photos }: Box & { photos: 'allowed' | 'denied' }) {
  const week = useWeek(photos === 'allowed', 8);
  const ids = week && [...week].reverse(); // oldest at the back, newest lands last, on top
  useEffect(() => {
    if (week?.length) shutterOnce();
  }, [week]);

  const posterW = Math.min(w * 0.54, ((h - space.xl * 2) * 9) / 16);
  const posterH = (posterW * 16) / 9;
  const n = ids?.length ?? 0;
  // The stack fans out sideways as far as the screen allows; the back is tilted most, the front nearly straight.
  const step = n > 1 ? Math.min(posterW * 0.3, (w - posterW - space.side * 4) / (n - 1)) : 0;
  const billing = photos === 'denied' ? 'photos off' : 'last 7 days';

  return (
    <View
      style={s.fill}
      accessible
      accessibilityRole="image"
      accessibilityLabel={n ? `${n} of your photos from the last 7 days` : `A poster: your camera roll, ${billing}.`}
    >
      <View style={[s.slot, { left: (w - posterW) / 2, top: (h - posterH) / 2 }]}>
        <Poster source={LAUNDRY} shade tilt={-1.5} style={{ width: posterW }}>
          <Shade from="top" height="30%" />
          {photos === 'denied' && (
            <View style={s.redacted}>
              {REDACTED.map((x) => <View key={x} style={[s.bar, { width: posterW * x, height: posterW * 0.1 }]} />)}
            </View>
          )}
          <View style={s.top}>
            <Caps color="bulb">{billing}</Caps>
          </View>
          <View style={s.bottom}>
            <Caps size={Math.max(20, posterW * 0.14)} allowFontScaling={false}>Your camera roll</Caps>
          </View>
        </Poster>
      </View>
      {ids?.map((id, i) => (
        <Animated.View
          key={id}
          entering={landing(i * 70)}
          style={[s.slot, { left: (w - posterW) / 2 + (i - (n - 1) / 2) * step, top: (h - posterH) / 2 + (i % 2 ? 8 : -8) }]}
        >
          <Poster source={{ uri: id }} tilt={(i % 2 ? 1 : -1) * (n > 1 ? 7 - (5 * i) / (n - 1) : 2)} style={{ width: posterW }} />
        </Animated.View>
      ))}
    </View>
  );
}

// ---------- page 5: the dot opens into your week ----------

const GAP = 6;
const SEED = 44;
const BURST = { duration: 280, easing: motion.ease };

/** `entering` for a photo bursting out of the dot: from the centre, `dx`, `dy` from its place, springing there. */
const burst = (dx: number, dy: number, delay: number) => () => {
  'worklet';
  const spring = (to: number) => withDelay(delay, withSpring(to, OBJECT));
  return {
    initialValues: { opacity: 0, transform: [{ translateX: dx }, { translateY: dy }, { scale: 0.1 }] },
    animations: {
      opacity: withDelay(delay, withTiming(1, { duration: 60 })),
      transform: [{ translateX: spring(0) }, { translateY: spring(0) }, { scale: spring(1) }],
    },
  };
};

/**
 * The orange dot alone, pulsing, until photos are allowed. Then it bursts into a grid of up to twelve of the week's
 * photos, four across, each flying out of the centre to its place (with Reduce Motion the grid is simply there). An
 * empty week leaves the dot, still.
 */
export function Wall({ w, h, allowed }: Box & { allowed: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const ids = useWeek(allowed, 12);
  const n = ids?.length ?? 0;
  const grow = useSharedValue(1);
  const fade = useSharedValue(1);

  useEffect(() => {
    if (n) shutterOnce();
    if (reduced) fade.set(n ? 0 : 1);
    else if (n) {
      grow.set(withTiming(7, BURST));
      fade.set(withTiming(0, BURST));
    } else if (!ids) {
      grow.set(withRepeat(withSequence(withTiming(1.14, { duration: 400 }), withTiming(1, { duration: 400, easing: motion.ease }), withTiming(1, { duration: 700 })), -1));
    } else grow.set(1); // nothing to open into
  }, [ids]);

  const seed = useAnimatedStyle(() => ({ opacity: fade.get(), transform: [{ scale: grow.get() }] }));
  const tw = Math.min((w - space.side * 2 - GAP * 3) / 4, ((h - space.l * 2 - GAP * 2) / 3) * 0.75);
  const th = (tw * 4) / 3;
  const cols = Math.min(n, 4);
  const rows = Math.ceil(n / 4);

  return (
    <View
      style={s.fill}
      accessible
      accessibilityRole="image"
      accessibilityLabel={n ? `${n} of your photos from the last 7 days` : 'The orange dot, where your photos will show.'}
    >
      <Animated.View
        style={[s.seed, { width: SEED, height: SEED, borderRadius: SEED / 2, left: (w - SEED) / 2, top: (h - SEED) / 2 }, { backgroundColor: colors.accent, shadowColor: colors.accent }, seed]}
      />
      {ids?.map((id, i) => {
        const x = ((i % 4) - (cols - 1) / 2) * (tw + GAP);
        const y = (Math.floor(i / 4) - (rows - 1) / 2) * (th + GAP);
        return (
          <Animated.View key={id} entering={reduced ? undefined : burst(-x, -y, i * 30)} style={[s.slot, { left: (w - tw) / 2 + x, top: (h - th) / 2 + y }]}>
            <Poster source={id} style={{ width: tw, aspectRatio: 3 / 4 }} />
          </Animated.View>
        );
      })}
    </View>
  );
}

// ---------- page 7: the picks, to review ----------

const PICKS_GAP = 8;
const PICKS_COLS = 3; // big enough to tell one moment from another; the rest scrolls

/**
 * The first reel's picks, three across, oldest first: a tap on one leaves it out (the store puts the next best in its
 * place), the + tile opens iOS's photo picker. Scrolls when there are more than fit.
 */
export function Picks({ items, onLeaveOut, onAdd, canAdd }: { items: RollItem[]; onLeaveOut: (id: string) => void; onAdd: () => void; canAdd: boolean }) {
  const { colors } = useTheme();
  // The screen's width, not the stage's: the stage is measured while the page cuts in, smaller than it ends up.
  const { width } = useWindowDimensions();
  const tw = Math.floor((width - space.side * 2 - PICKS_GAP * (PICKS_COLS - 1)) / PICKS_COLS);
  const tile = { width: tw, aspectRatio: 3 / 4 }; // Poster's own 9:16 would win over a height
  const clear = `${colors.bg}00`;
  return (
    <View style={s.fill}>
      <ScrollView contentContainerStyle={s.picks} showsVerticalScrollIndicator={false}>
        {items.map((item) => (
          <Animated.View key={item.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
            <Press
              onPress={() => onLeaveOut(item.id)}
              accessibilityLabel={`${item.kind === 'video' ? 'Video' : 'Photo'} from ${new Date(item.at).toLocaleDateString(undefined, { weekday: 'long' })}`}
              accessibilityHint="Leaves it out of your reel"
            >
              {/* No shadow: three across, the shadows run together and the scroll edge cuts them. */}
              <Poster source={item.id} style={[tile, s.flat]} />
              <View style={s.out}>
                <SymbolView name="xmark" size={12} weight="bold" tintColor={videoChrome.text} />
              </View>
              {item.kind === 'video' && (
                <View style={s.video}>
                  <SymbolView name="play.fill" size={11} tintColor={videoChrome.text} />
                </View>
              )}
            </Press>
          </Animated.View>
        ))}
        {canAdd && (
          <Animated.View layout={LinearTransition}>
            <Press onPress={onAdd} accessibilityLabel="Add photos or videos" style={[tile, s.plus, { borderColor: colors.accent }]}>
              <SymbolView name="plus" size={26} weight="semibold" tintColor={colors.accent} />
            </Press>
          </Animated.View>
        )}
      </ScrollView>
      {/* The grid fades into the page at its edges instead of being cut. */}
      <LinearGradient colors={[colors.bg, clear]} pointerEvents="none" style={[s.edgeFade, { top: 0 }]} />
      <LinearGradient colors={[clear, colors.bg]} pointerEvents="none" style={[s.edgeFade, { bottom: 0 }]} />
    </View>
  );
}

// ---------- page 7: photos fly into the dot ----------

// Where each photo waits beside the dot, in points from the centre of a 390 x 480 room, and its tilt (Making.dc.html).
const SLOTS = [
  { x: -128, y: -150, tilt: -8 }, { x: 124, y: -160, tilt: 6 }, { x: -138, y: 40, tilt: 5 },
  { x: 134, y: 30, tilt: -6 }, { x: -70, y: 168, tilt: -3 }, { x: 84, y: 170, tilt: 7 },
];
const SIT_MS = 720; // a photo lands and sits this long, then is pulled in; the next lands GONE_MS later
const GONE_MS = 280;
const PULL = { duration: 400, easing: Easing.bezier(0.6, 0, 0.9, 0.5) }; // slow away, fast in
const GULP = 1.28;

/** `exiting` for a photo pulled into the dot `dx`, `dy` away, which gulps as it arrives. */
const pull = (dx: number, dy: number, gulp: SharedValue<number>) => () => {
  'worklet';
  return {
    initialValues: { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] },
    animations: { transform: [{ translateX: withTiming(dx, PULL) }, { translateY: withTiming(dy, PULL) }, { scale: withTiming(0.14, PULL) }] },
    callback: (finished: boolean) => {
      'worklet';
      if (finished) gulp.set(withSequence(withTiming(GULP, { duration: 120 }), withTiming(1, { duration: 220 })));
    },
  };
};

/**
 * While the first reel is made: a big orange dot, and the week's photos landing beside it one a second and being
 * pulled in, a gulp each, round and round for as long as the making takes. The bundled stills stand in if no photo can
 * be read. With Reduce Motion, the dot over a small stack of them.
 */
export function Making({ w, h }: Box) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const week = useWeek(true, 12);
  const [beat, setBeat] = useState(0); // even: photo beat / 2 sits beside the dot; odd: it has gone in
  const gulp = useSharedValue(1);

  useEffect(() => {
    if (reduced || !week) return;
    const next = setTimeout(() => setBeat((b) => b + 1), beat % 2 ? GONE_MS : SIT_MS);
    return () => clearTimeout(next);
  }, [beat, week, reduced]);

  const gulping = useAnimatedStyle(() => ({ transform: [{ scale: gulp.get() }] }));
  const photos: (string | number)[] = week?.length ? week : CLIPS;
  const k = Math.min(w / 390, h / 480);
  const tw = 72 * k;
  const th = (tw * 16) / 9;
  const dot = 56 * k;
  const i = Math.floor(beat / 2);
  const slot = SLOTS[i % SLOTS.length];

  return (
    <View style={s.fill} accessible accessibilityRole="image" accessibilityLabel="Your photos going into your reel.">
      {reduced && photos.slice(0, 3).map((p, j) => (
        <Poster key={j} source={p} style={[s.slot, { width: tw, left: (w - tw) / 2 + (j - 1) * tw * 0.6, top: (h - th) / 2 }]} />
      ))}
      {!reduced && week && beat % 2 === 0 && (
        <Animated.View
          key={beat}
          entering={landing()}
          exiting={pull(-slot.x * k, -slot.y * k, gulp)}
          style={[s.slot, { left: w / 2 + slot.x * k - tw / 2, top: h / 2 + slot.y * k - th / 2 }]}
        >
          <Poster source={photos[i % photos.length]} tilt={slot.tilt} style={{ width: tw }} />
        </Animated.View>
      )}
      <Animated.View
        style={[s.seed, { width: dot, height: dot, borderRadius: dot / 2, left: (w - dot) / 2, top: (h - dot) / 2 }, { backgroundColor: colors.accent, shadowColor: colors.accent }, gulping]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  slot: { position: 'absolute' },
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: PICKS_GAP, paddingHorizontal: space.side, paddingTop: space.m, paddingBottom: space.xl },
  flat: { shadowOpacity: 0 },
  out: {
    position: 'absolute', top: space.s, right: space.s, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: `${videoChrome.bg}B3`,
  },
  video: { position: 'absolute', left: space.s, bottom: space.s },
  edgeFade: { position: 'absolute', left: 0, right: 0, height: space.m },
  plus: { borderWidth: 2, borderStyle: 'dashed', borderRadius: radius.poster, alignItems: 'center', justifyContent: 'center' },
  seed: { position: 'absolute', shadowOpacity: 0.5, shadowRadius: 22, shadowOffset: { width: 0, height: 0 } },
  top: { position: 'absolute', left: 0, right: 0, top: space.l, alignItems: 'center' },
  bottom: { position: 'absolute', left: space.m, right: space.m, bottom: space.l, gap: space.s },
  redacted: { position: 'absolute', left: 0, right: 0, top: '30%', alignItems: 'center', gap: space.s, transform: [{ rotate: '-3deg' }] },
  bar: { backgroundColor: videoChrome.bg },
});
