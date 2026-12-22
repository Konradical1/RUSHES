import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '@/components/brand';
import { Press, Text } from '@/components/ui';
import { useGold } from '@/data/gold';
import { radius, space } from '@/theme';
import { GoldCard } from './Card';
import { foil, ui } from './Shared';

const benefits = [
  ['person.2', 'Start your own Crew', 'Choose your banner, set a Fourth Shot and take on another Crew. Joining is free.'],
  ['infinity', 'Motion Shots every day', 'Loop three seconds or play them back and forth. Only your chosen still is scored.'],
  ['chart.bar.fill', 'Know your game', 'Compare scores with rivals, see the judge’s breakdown and find out how people voted.'],
  ['person.crop.circle', 'Gold identity', 'A Gold Card, badge and app icons. Go Incognito to hide your name and avatar on the World board.'],
  ['ticket', 'Bring a friend', 'Gift a friend seven days of Gold with a monthly Golden Ticket.'],
] as const;
export function Offer({
  intent,
  close,
  done,
  join,
}: {
  intent: string;
  close: () => void;
  done: () => void;
  join: () => void;
}) {
  const { data, act, previewFree, failed, reload, loading } = useGold();
  const [year, annual] = useState(false);
  const [busy, wait] = useState(false);
  const [detail, setDetail] = useState(-1);
  const safe = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const focus =
    intent === 'create'
      ? 0
      : intent === 'motion'
        ? 1
        : ['rivals', 'challenge', 'stats'].includes(intent)
          ? 2
          : intent === 'ticket'
            ? 4
            : 3;
  const unlock = async () => {
    if (busy || loading) return;
    if (failed) return reload();
    if (!data.tester) return join();
    wait(true);
    if (data.paid || (await act('trial'))) {
      previewFree(false);
      done();
    }
    wait(false);
  };
  const title = data.paid
    ? 'Back to Gold'
    : failed
      ? 'Try again'
      : loading
        ? 'Checking membership…'
        : !data.tester
          ? 'Enter invite code'
          : data.trial
            ? 'Try Gold for 7 days'
            : 'Preview ended';
  return (
    <LinearGradient colors={['#372919', foil.deep, '#110F0E']} style={{ flex: 1, paddingTop: safe.top }}>
      <View style={[ui.row, { justifyContent: 'space-between', paddingHorizontal: space.side }]}>
        <Press onPress={close} accessibilityLabel="Close Gold" style={[ui.hit, s.ghost]}>
          <SymbolView name="xmark" tintColor={foil.white} size={19} weight="bold" />
        </Press>
        <View style={[ui.row, { gap: space.s }]}>
          <Wordmark width={87} ink={foil.white} />
          <Text variant="button" style={s.gold}>
            GOLD
          </Text>
        </View>
        <Press onPress={reload} accessibilityLabel="Refresh membership" style={ui.hit}>
          <SymbolView name="arrow.clockwise" size={19} tintColor={foil.white} />
        </Press>
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.s, paddingBottom: space.l, gap: space.m }}
      >
        <Animated.View entering={reduced ? undefined : FadeInDown.duration(270)}>
          <GoldCard tilted />
        </Animated.View>
        <Text variant="heading" adjustsFontSizeToFit numberOfLines={2} style={[s.white, s.center]}>
          {benefits[focus][1]}.
        </Text>
        <Text style={[s.muted, s.center]}>{benefits[focus][2]}</Text>
        {benefits.map(([icon, name, line], i) =>
          i === focus ? null : (
            <Press key={name} style={[ui.row, { minHeight: 44 }]} onPress={() => setDetail(detail === i ? -1 : i)}>
              <SymbolView name={icon} tintColor={foil.mid} size={22} />
              <View style={ui.grow}>
                <Text variant="button" style={s.white}>
                  {name}
                </Text>
                {detail === i && (
                  <Text variant="subhead" style={s.muted}>
                    {line}
                  </Text>
                )}
              </View>
              <SymbolView name={detail === i ? 'chevron.up' : 'chevron.down'} size={13} tintColor={foil.mid} />
            </Press>
          ),
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: space.side, paddingBottom: safe.bottom + space.s, gap: space.m }}>
        <View style={ui.row}>
          {['Monthly', 'Annual'].map((name, i) => (
            <Press
              key={i}
              accessibilityRole="radio"
              accessibilityState={{ checked: year === !!i }}
              onPress={() => annual(!!i)}
              style={[ui.grow, s.plan, year === !!i && { borderColor: foil.mid, backgroundColor: '#F4CD7915' }]}
            >
              <View style={ui.row}>
                <Text variant="button" style={[ui.grow, s.white]}>
                  {name}
                </Text>
                <SymbolView name={year === !!i ? 'checkmark.circle.fill' : 'circle'} tintColor={foil.mid} size={19} />
              </View>
              <Text variant="subhead" style={s.muted}>
                {i ? '$14.99 / year' : '$1.99 / month'}
              </Text>
              <Text variant="caption" style={s.gold}>
                {i ? 'Save 37%' : 'Pay monthly'}
              </Text>
            </Press>
          ))}
        </View>
        <Press
          disabled={busy || loading || (data.tester && !data.trial && !data.paid && !failed)}
          onPress={unlock}
          accessibilityRole="button"
        >
          <LinearGradient
            colors={['#D9A145', foil.glint, foil.mid]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.button}
          >
            <Text variant="button" style={{ color: foil.ink }}>
              {busy ? 'Unlocking…' : title}
            </Text>
          </LinearGradient>
        </Press>
        <Text variant="caption" style={[s.muted, s.center]}>
          Private preview · No charge or automatic renewal
        </Text>
      </View>
    </LinearGradient>
  );
}
const s = StyleSheet.create({
  white: { color: foil.white },
  muted: { color: foil.muted },
  gold: { color: foil.mid, fontWeight: '700' },
  center: { textAlign: 'center' },
  ghost: { backgroundColor: '#FFFFFF12' },
  plan: { borderRadius: radius.card, gap: 3, borderWidth: 1.5, borderColor: '#FFFFFF25', padding: space.m },
  button: { height: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
