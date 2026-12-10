// The contest's pictures in onboarding: Three (page 2, today's three shots), Judge (page 3, a score counting up and the
// judge's line) and Podium (page 4, the board and voting). Made of the bundled stills, so nothing is read or sent.
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { Caps, Poster } from '@/components/film';
import { Text } from '@/components/ui';
import { KINDS } from '@/data/contest';
import { shotsOn } from '@/data/shots';
import { contestDay } from '@/lib/contest';
import { land } from '@/lib/feedback';
import { radius, space, useTheme } from '@/theme';
import { CLIPS, landing } from './Pictures';

type Box = { w: number; h: number };

// The stills: pancakes for a thing, the laundry floor for a place, the dog asleep for a moment.
const STILLS = [CLIPS[1], CLIPS[3], CLIPS[0]];

/** Today's three (the contest day, New York), side by side: what each is, and its words. */
export function Three({ w, h }: Box) {
  const [words] = useState(() => shotsOn(contestDay(Date.now())).shots.map((s) => s.words));
  useEffect(() => {
    land();
  }, []);
  const posterW = Math.min((w - space.side * 2 - space.s * 2) / 3, ((h - space.xl * 2) * 9) / 16);
  const size = Math.max(15, Math.round(posterW * 0.13));
  return (
    <View style={s.centre} accessible accessibilityLabel={`Today's three: ${KINDS.map((k, i) => `${k}, ${words[i]}`).join('; ')}.`}>
      <View style={s.row}>
        {STILLS.map((still, i) => (
          <Animated.View key={i} entering={landing(i * 90)}>
            <Poster source={still} shade tilt={(i - 1) * 3} style={{ width: posterW }}>
              <View style={s.top}>
                <Caps size={size} color="bulb" allowFontScaling={false}>{KINDS[i]}</Caps>
              </View>
              <View style={s.foot}>
                <Caps size={size} numberOfLines={3} allowFontScaling={false}>{words[i]}</Caps>
              </View>
            </Poster>
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

/** A number that counts up to `to` in `ms` after `delay`, eased out; with Reduce Motion it is simply there. */
function useCount(to: number, ms: number, delay: number) {
  const reduced = useReducedMotion();
  const [n, setN] = useState(reduced ? to : 0);
  useEffect(() => {
    if (reduced) return;
    const start = Date.now() + delay;
    let frame = 0;
    const step = () => {
      const t = Math.min(1, Math.max(0, (Date.now() - start) / ms));
      setN(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return n;
}

const SCORE = 342; // the judge's part of a good photo: 400 at most
const LINE = 'that dog has clearly earned this nap.';

/** One entry as Home shows it: the photo, the judge's score counting up on it, and the judge's line landing under. */
export function Judge({ w, h }: Box) {
  const { colors, isDark } = useTheme();
  const score = useCount(SCORE, 900, 250);
  useEffect(() => {
    land();
  }, []);
  const posterW = Math.min(w * 0.5, ((h - space.xxl * 3) * 9) / 16);
  return (
    <View style={s.centre} accessible accessibilityLabel={`A photo of a sleeping dog, scored ${SCORE} of 400 by the judge, who says: ${LINE}`}>
      <Animated.View entering={landing()}>
        <Poster source={CLIPS[0]} shade tilt={-2} style={{ width: posterW }}>
          <View style={s.top}>
            <Caps color="bulb">{KINDS[2]}</Caps>
          </View>
          <View style={s.foot}>
            <Caps size={Math.round(posterW * 0.3)} color="bulb" allowFontScaling={false}>{String(score)}</Caps>
            <Caps allowFontScaling={false}>of 400</Caps>
          </View>
        </Poster>
      </Animated.View>
      <Animated.View
        entering={landing(700)}
        style={[s.card, { maxWidth: w - space.side * 2, backgroundColor: colors.surface, borderColor: colors.line, shadowOpacity: isDark ? 0.5 : 0.2 }]}
      >
        <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3}>the judge</Text>
        <Text variant="subhead" maxFontSizeMultiplier={1.3}>{LINE}</Text>
      </Animated.View>
    </View>
  );
}

// Second, first, third: the podium's order, with each one's score and its step's height (parts of a poster's).
const PODIUM = [
  { rank: 2, still: CLIPS[1], score: 874, step: 0.2, tilt: -3 },
  { rank: 1, still: CLIPS[0], score: 912, step: 0.32, tilt: 0 },
  { rank: 3, still: CLIPS[2], score: 790, step: 0.12, tilt: 3 },
];

/** The day's board: the top three on a podium, their scores on their photos, and five stars to vote with. */
export function Podium({ w, h }: Box) {
  const { colors } = useTheme();
  useEffect(() => {
    land();
  }, []);
  const stars = 22;
  const posterW = Math.min((w - space.side * 2 - space.s * 2) / 3, ((h - stars - space.xl * 2 - space.s) / 1.32 / 16) * 9); // the tallest step is 0.32 of a poster
  const posterH = (posterW * 16) / 9;
  return (
    <View style={s.centre} accessible accessibilityLabel="A podium: three photos ranked first, second and third with their scores, and five stars to vote with.">
      <View style={s.row}>
        {PODIUM.map((p, i) => (
          <Animated.View key={p.rank} entering={landing([1, 0, 2][i] * 90)} style={s.column}>
            <Poster source={p.still} shade tilt={p.tilt} style={{ width: posterW }}>
              <View style={s.foot}>
                <Caps size={Math.round(posterW * 0.2)} color="bulb" allowFontScaling={false}>{String(p.score)}</Caps>
              </View>
            </Poster>
            <View style={[s.step, { width: posterW, height: Math.max(28, posterH * p.step), backgroundColor: colors.surface, borderColor: colors.line }]}>
              <Caps size={Math.round(posterW * 0.16)} color={p.rank === 1 ? 'bulb' : 'textMuted'} allowFontScaling={false}>{String(p.rank)}</Caps>
            </View>
          </Animated.View>
        ))}
      </View>
      <View style={s.stars}>
        {Array.from({ length: 5 }, (_, i) => (
          <Animated.View key={i} entering={landing(450 + i * 80)}>
            <SymbolView name="star.fill" size={stars} tintColor={colors.bulb} />
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  column: { alignItems: 'center' },
  top: { position: 'absolute', top: space.s, left: space.s, right: space.s },
  foot: { position: 'absolute', left: space.s, right: space.s, bottom: space.m, gap: space.xs },
  card: {
    marginTop: -space.xl, marginHorizontal: space.side, gap: space.xs, padding: space.m, borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth, shadowColor: '#000', shadowRadius: 16, shadowOffset: { width: 0, height: 8 },
  },
  step: {
    marginTop: space.s, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: radius.poster,
    borderTopRightRadius: radius.poster, borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0,
  },
  stars: { flexDirection: 'row', gap: space.s, marginTop: space.xl },
});
