// The camera-roll pictures of onboarding: Wall (page 9 while it asks for photos) and Roll (page 9 with photos off,
// and beside the AI consent). Photos are read here, shown here and kept nowhere.
import { Image } from 'expo-image';
import { AssetField, Query } from 'expo-media-library';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';

import { Shade } from '@/components/film';
import { Text } from '@/components/ui';
import { shutter } from '@/lib/feedback';
import { motion, radius, space, useTheme, videoChrome } from '@/theme';
import { landing, Photo } from './Pictures';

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
        <Photo source={LAUNDRY} shade tilt={-1.5} style={{ width: posterW }}>
          <Shade from="top" height="30%" />
          {photos === 'denied' && (
            <View style={s.redacted}>
              {REDACTED.map((x) => <View key={x} style={[s.bar, { width: posterW * x, height: posterW * 0.1 }]} />)}
            </View>
          )}
          <View style={s.top}>
            <Text variant="label" allowFontScaling={false}>{billing.toUpperCase()}</Text>
          </View>
          <View style={s.bottom}>
            <Text variant="title" allowFontScaling={false}>Your Camera Roll</Text>
          </View>
        </Photo>
      </View>
      {ids?.map((id, i) => (
        <Animated.View
          key={id}
          entering={landing(i * 70)}
          style={[s.slot, { left: (w - posterW) / 2 + (i - (n - 1) / 2) * step, top: (h - posterH) / 2 + (i % 2 ? 8 : -8) }]}
        >
          <Photo source={{ uri: id }} tilt={(i % 2 ? 1 : -1) * (n > 1 ? 7 - (5 * i) / (n - 1) : 2)} style={{ width: posterW }} />
        </Animated.View>
      ))}
    </View>
  );
}

// ---------- page 9: the dot opens into your week ----------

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
        style={[s.slot, { width: SEED, height: SEED, borderRadius: SEED / 2, left: (w - SEED) / 2, top: (h - SEED) / 2, backgroundColor: colors.accent }, seed]}
      />
      {ids?.map((id, i) => {
        const x = ((i % 4) - (cols - 1) / 2) * (tw + GAP);
        const y = (Math.floor(i / 4) - (rows - 1) / 2) * (th + GAP);
        return (
          <Animated.View key={id} entering={reduced ? undefined : burst(-x, -y, i * 30)} style={[s.slot, { left: (w - tw) / 2 + x, top: (h - th) / 2 + y }]}>
            <Image source={id} contentFit="cover" style={[s.tile, { width: tw, backgroundColor: colors.fill }]} />
          </Animated.View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  slot: { position: 'absolute' },
  tile: { aspectRatio: 3 / 4, borderRadius: radius.tile },
  top: { position: 'absolute', left: 0, right: 0, top: space.l, alignItems: 'center' },
  bottom: { position: 'absolute', left: space.m, right: space.m, bottom: space.l, gap: space.s },
  redacted: { position: 'absolute', left: 0, right: 0, top: '30%', alignItems: 'center', gap: space.s, transform: [{ rotate: '-3deg' }] },
  bar: { backgroundColor: videoChrome.bg },
});
