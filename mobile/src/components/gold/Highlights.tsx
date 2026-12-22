import { useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { Avatar, Press, Text } from '@/components/ui';
import { useGold, type Player } from '@/data/gold';
import { fonts, useTheme } from '@/theme';
import { kit } from './CrewKit';
import { foil, ui } from './Shared';

export function Ticket() {
  const { data } = useGold();
  const { colors } = useTheme();
  return (
    <LinearGradient
      colors={[foil.edge, foil.glint, foil.mid, '#EBA844']}
      start={{ x: 0, y: 1 }}
      end={{ x: 1, y: 0 }}
      style={[ui.row, s.ticket]}
    >
      <View style={[s.notch, { left: -10, backgroundColor: colors.bg }]} />
      <View style={[ui.grow, ui.compact]}>
        <Text variant="label" style={kit.dark}>
          GOLD · GUEST PASS
        </Text>
        <Text variant="displayMedium" style={[kit.dark, { fontSize: 41 }]}>
          7 days
        </Text>
        <Text variant="subhead" style={[kit.dark, { fontFamily: fonts.strong }]}>
          {data.ticket ? '1 left this month' : 'Used this month'}
        </Text>
      </View>
      <SymbolView name="ticket.fill" size={58} style={{ transform: [{ rotate: '-15deg' }] }} tintColor={foil.ink} />
      <View style={[s.notch, { right: -10, backgroundColor: colors.bg }]} />
    </LinearGradient>
  );
}
export function Week() {
  const { data } = useGold();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [chosen, choose] = useState<number | null>(null);
  const selected = chosen === null ? null : new Date(Date.parse(data.day + 'T12:00:00Z') + (chosen - 6) * 86400000);
  const max = Math.max(...data.weekScores, 1);
  const played = data.weekScores.filter((n) => n > 0);
  const dow = new Date(data.day + 'T12:00:00Z').getUTCDay();
  const days = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  return (
    <View style={[ui.tile, { backgroundColor: colors.fill, gap: 14, padding: 20 }]}>
      <Text variant="label" color="textMuted">
        {selected
          ? selected
              .toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' })
              .toUpperCase()
          : 'AVERAGE ON DAYS YOU PLAYED'}
      </Text>
      <Text variant="displayMedium">
        {(chosen === null ? Math.round(played.reduce((a, b) => a + b, 0) / Math.max(1, played.length)) : data.weekScores[chosen]).toLocaleString()}
      </Text>
      <View style={ui.row}>
        {data.weekScores.map((n, i) => (
          <Animated.View key={i} entering={reduced ? undefined : FadeInDown.duration(215).delay(35 * i)} style={ui.grow}>
            <Press
              accessibilityLabel={days[(dow + i + 1) % 7] + ', ' + n + ' points'}
              accessibilityState={{ selected: chosen === i }}
              onPress={() => choose(chosen === i ? null : i)}
              style={{ height: 100, justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
            >
              <View
                style={{
                  height: Math.max(5, Math.round((72 * n) / max)),
                  width: '90%',
                  maxWidth: 35,
                  borderRadius: 7,
                  backgroundColor: i === (chosen ?? 6) ? colors.accent : n ? colors.text : colors.line,
                }}
              />
              <Text
                variant="caption"
                color={i === (chosen ?? 6) ? 'accentText' : 'textMuted'}
                style={{ fontFamily: fonts.strong }}
              >
                {days[(dow + i + 1) % 7]}
              </Text>
            </Press>
          </Animated.View>
        ))}
      </View>
    </View>
  );
}
export function Duel({ self, rival, metric }: { self: Player; rival?: Player; metric: 'today' | 'week' | 'month' }) {
  const { colors } = useTheme();
  const diff = self[metric] - (rival?.[metric] ?? 0);
  return (
    <LinearGradient colors={['#392923', '#1C1714']} style={[ui.tile, { gap: 14, padding: 22, alignItems: 'center' }]}>
      <Text variant="label" style={{ color: foil.mid }}>
        HEAD TO HEAD
      </Text>
      <View style={ui.row}>
        {[self, rival].map((p, i) =>
          !p ? (
            <View key="empty" style={[kit.center, ui.grow, { gap: 8 }]}>
              <View
                style={[
                  kit.center,
                  {
                    width: 70,
                    height: 70,
                    borderRadius: 35,
                    backgroundColor: '#FFFFFF0D',
                    borderColor: foil.muted,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                  },
                ]}
              >
                <SymbolView name="person.fill" size={32} tintColor={foil.muted} />
              </View>
              <Text variant="button" style={kit.white}>
                Your rival
              </Text>
              <Text variant="displaySmall" style={kit.white}>
                —
              </Text>
            </View>
          ) : (
            <View key={p.id} style={[kit.center, ui.grow, { gap: 8 }]}>
              <Avatar user={p} size={70} />
              <Text variant="button" style={kit.white} numberOfLines={1} adjustsFontSizeToFit>
                {i ? p.username : 'You'}
              </Text>
              <Text variant="displaySmall" style={kit.white} numberOfLines={1} adjustsFontSizeToFit>
                {p[metric].toLocaleString()}
              </Text>
            </View>
          ),
        )}
        <View style={[StyleSheet.absoluteFill, kit.center]}>
          <Text variant="displaySmall" style={{ fontSize: 21, color: colors.accent }}>
            VS
          </Text>
        </View>
      </View>
      <Text variant="subhead" style={kit.white}>
        {!rival
          ? 'Add a friend to compare scores.'
          : !diff
            ? 'You’re tied.'
            : 'You’re ' +
              Math.abs(diff).toLocaleString() +
              ' ' +
              (Math.abs(diff) === 1 ? 'point' : 'points') +
              (diff > 0 ? ' ahead.' : ' behind.')}
      </Text>
    </LinearGradient>
  );
}
export function Ratings({ slot }: { slot: number }) {
  const { data } = useGold();
  const { colors } = useTheme();
  const ratings = data.ratings.filter((r) => r.slot === slot);
  const total = ratings.reduce((n, r) => n + r.n, 0);
  return (
    <>
      {[5, 4, 3, 2, 1].map((stars) => {
        const count = ratings.find((r) => r.stars === stars)?.n ?? 0;
        return (
          <View key={stars} style={ui.row}>
            <Text variant="button">{stars} ★</Text>
            <View style={[ui.grow, { backgroundColor: colors.fill, borderRadius: 10 }]}>
              <View
                style={{
                  width: ((count / Math.max(1, total)) * 100 + '%') as `${number}%`,
                  height: 10,
                  borderRadius: 10,
                  backgroundColor: colors.accent,
                }}
              />
            </View>
            <Text variant="button" style={{ minWidth: 30, textAlign: 'right' }}>
              {count}
            </Text>
          </View>
        );
      })}
      <Text variant="subhead" color="textMuted">
        Votes are anonymous. A head-to-head win counts as five stars and a loss as one.
      </Text>
    </>
  );
}
const s = StyleSheet.create({
  ticket: { padding: 24, borderRadius: 20, overflow: 'hidden' },
  notch: { position: 'absolute', top: '50%', width: 22, height: 22, borderRadius: 11, marginTop: -11 },
});
