// The contest's pictures in onboarding: Three (page 2, today's three shots), Judge (page 3, a score counting up and the
// judge's line) and Podium (page 4, the board and voting). Made of the bundled stills, so nothing is read or sent.
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { Card } from '@/components/chrome';
import { Shade } from '@/components/film';
import { Text } from '@/components/ui';
import { KINDS } from '@/data/contest';
import { shotsOn } from '@/data/shots';
import { contestDay } from '@/lib/contest';
import { land } from '@/lib/feedback';
import { radius, space, useTheme } from '@/theme';
import { CLIPS, landing, Photo } from './Pictures';

type Box = { w: number; h: number };

// The stills: pancakes for a thing, the laundry floor for a place, the dog asleep for a moment.
const STILLS = [CLIPS[1], CLIPS[3], CLIPS[0]];

/** Today's three (the contest day, New York), side by side: what each is, and its words. */
export function Three({ w, h }: Box) {
  const [words] = useState(() => shotsOn(contestDay(Date.now())).shots.map((s) => s.words));
  // A long word ("something", "decoration") is wider than a card at full size and would break in the middle.
  const long = words.some((line) => line.split(' ').some((word) => word.length > 8));
  useEffect(() => {
    land();
  }, []);
  const posterW = Math.min((w - space.side * 2 - space.s * 2) / 3, ((h - space.xl * 2) * 9) / 16);
  return (
    <View style={s.centre} accessible accessibilityLabel={`Today's three: ${KINDS.map((k, i) => `${k}, ${words[i]}`).join('; ')}.`}>
      <View style={s.row}>
        {STILLS.map((still, i) => (
          <Animated.View key={i} entering={landing(i * 90)}>
            <Photo source={still} shade tilt={(i - 1) * 3} style={{ width: posterW }}>
              <Shade from="top" height="30%" />
              <View style={s.top}>
                <Text variant="label" allowFontScaling={false}>{KINDS[i].toUpperCase()}</Text>
              </View>
              <View style={s.foot}>
                <Text variant="button" numberOfLines={3} allowFontScaling={false} style={long && s.long}>{words[i]}</Text>
              </View>
            </Photo>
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
const LINE = 'That dog has clearly earned this nap.';

/** One entry as Home shows it: the photo, the judge's score counting up on it, and the judge's line landing under. */
export function Judge({ w, h }: Box) {
  const score = useCount(SCORE, 900, 250);
  useEffect(() => {
    land();
  }, []);
  const posterW = Math.min(w * 0.5, ((h - space.xxl * 3) * 9) / 16);
  return (
    <View style={s.centre} accessible accessibilityLabel={`A photo of a sleeping dog, scored ${SCORE} of 400 by the judge, who says: ${LINE}`}>
      <Animated.View entering={landing()}>
        <Photo source={CLIPS[0]} shade tilt={-2} style={{ width: posterW }}>
          <Shade from="top" height="30%" />
          <View style={s.top}>
            <Text variant="label" allowFontScaling={false}>{KINDS[2].toUpperCase()}</Text>
          </View>
          <View style={s.foot}>
            <Text variant="displayMedium" allowFontScaling={false}>{String(score)}</Text>
            <Text variant="label" allowFontScaling={false}>OF 400</Text>
          </View>
        </Photo>
      </Animated.View>
      <Animated.View entering={landing(700)} style={[s.note, { maxWidth: w - space.side * 2 }]}>
        <Card style={s.noteCard}>
          <Text variant="label" color="textMuted" maxFontSizeMultiplier={1.3}>THE JUDGE</Text>
          <Text maxFontSizeMultiplier={1.3}>{LINE}</Text>
        </Card>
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
            <Photo source={p.still} shade tilt={p.tilt} style={{ width: posterW }}>
              <View style={s.foot}>
                <Text variant="displaySmall" allowFontScaling={false}>{String(p.score)}</Text>
              </View>
            </Photo>
            <View style={[s.step, { width: posterW, height: Math.max(28, posterH * p.step), backgroundColor: colors.fill }]}>
              <Text variant="title" color={p.rank === 1 ? 'text' : 'textMuted'} allowFontScaling={false}>{String(p.rank)}</Text>
            </View>
          </Animated.View>
        ))}
      </View>
      <View style={s.stars}>
        {Array.from({ length: 5 }, (_, i) => (
          <Animated.View key={i} entering={landing(450 + i * 80)}>
            <SymbolView name="star.fill" size={stars} tintColor={colors.accent} />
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
  top: { position: 'absolute', top: space.m, left: space.m, right: space.s }, // clear of the card's corner
  foot: { position: 'absolute', left: space.s, right: space.s, bottom: space.m, gap: space.xs },
  long: { fontSize: 14, lineHeight: 18 },
  note: { marginTop: -space.xl, marginHorizontal: space.side },
  noteCard: { gap: space.xs, padding: space.l },
  step: { marginTop: space.s, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: radius.tile, borderTopRightRadius: radius.tile },
  stars: { flexDirection: 'row', gap: space.s, marginTop: space.xl },
});
