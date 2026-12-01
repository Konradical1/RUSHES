import { AssetField, Query } from 'expo-media-library';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Billing, Laurels, Poster, Shade } from '@/components/film';
import { shutter } from '@/lib/feedback';
import { space, videoChrome } from '@/theme';
import { landing } from './Pictures';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LAUNDRY = require('../../../assets/clips/clip4.jpg');
const REDACTED = [0.82, 0.6, 0.7]; // the bars across a classified poster, as parts of its width

type Props = {
  w: number;
  h: number;
  photos: 'ask' | 'allowed' | 'denied';
  onNone: () => void; // allowed, and nothing from the last seven days
};

/**
 * Page 4: a teaser poster for the camera roll, on a still of somebody's floor of laundry. Once photos are allowed, up to
 * eight from the last seven days land on it as a growing stack of posters. They are read here, shown here and kept
 * nowhere. Denied, the teaser is redacted.
 */
export function Roll({ w, h, photos, onNone }: Props) {
  const [ids, setIds] = useState<string[] | null>(null); // null until read; [] when the week is empty

  useEffect(() => {
    if (photos !== 'allowed') return;
    let live = true;
    new Query()
      .gte(AssetField.CREATION_TIME, Date.now() - WEEK_MS)
      .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
      .limit(8)
      .exeForMetadata()
      .then((items) => {
        if (!live) return;
        setIds(items.map((a) => a.id).reverse()); // oldest at the back, newest lands last, on top
        if (!items.length) return onNone();
        shutter();
      })
      .catch(() => {}); // a failed read is not "nothing": the teaser just stays
    return () => {
      live = false;
    };
  }, [photos]);

  const posterW = Math.min(w * 0.54, ((h - space.xl * 2) * 9) / 16);
  const posterH = (posterW * 16) / 9;
  const n = ids?.length ?? 0;
  // The stack fans out sideways as far as the screen allows; the back is tilted most, the front nearly straight.
  const step = n > 1 ? Math.min(posterW * 0.3, (w - posterW - space.side * 4) / (n - 1)) : 0;
  const billing = photos === 'denied' ? 'classified' : ids?.length === 0 ? 'still in production' : 'coming soon';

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
            <Laurels>{billing}</Laurels>
          </View>
          <View style={s.bottom}>
            <Billing size={Math.max(20, posterW * 0.14)} allowFontScaling={false}>Your camera roll</Billing>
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

const s = StyleSheet.create({
  fill: { flex: 1 },
  slot: { position: 'absolute' },
  top: { position: 'absolute', left: 0, right: 0, top: space.l, alignItems: 'center' },
  bottom: { position: 'absolute', left: space.m, right: space.m, bottom: space.l, gap: space.s },
  redacted: { position: 'absolute', left: 0, right: 0, top: '30%', alignItems: 'center', gap: space.s, transform: [{ rotate: '-3deg' }] },
  bar: { backgroundColor: videoChrome.bg },
});
