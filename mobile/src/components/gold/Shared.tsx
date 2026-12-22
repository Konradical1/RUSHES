import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press, Text } from '@/components/ui';
import { useGold } from '@/data/gold';
import { radius, space, useTheme } from '@/theme';

type SymbolName = ComponentProps<typeof SymbolView>['name'];
export function Mark({ size = 17 }: { size?: number }) {
  return (
    <View
      accessibilityLabel="Gold"
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: size / 2,
        backgroundColor: foil.mid,
      }}
    >
      <SymbolView name="crown.fill" size={size * 0.66} tintColor={foil.ink} />
    </View>
  );
}
export function useGoldBadge(id: string) {
  const { data, paid } = useGold();
  const self = data.self?.id === id;
  return self
    ? paid && data.badge
    : data.rivals.some((p) => p.id === id && p.gold) || data.crews.some((c) => c.members.some((p) => p.id === id && p.gold));
}
export function Name({ id, children, big, showMark = true }: { id: string; children: ReactNode; big?: boolean; showMark?: boolean }) {
  const show = useGoldBadge(id);
  return (
    <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center', flexShrink: 1 }}>
      <Text
        color={show ? 'bulb' : 'text'}
        variant={big ? 'title' : 'button'}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ flexShrink: 1 }}
      >
        {children}
      </Text>
      {show && showMark && <Mark size={big ? 20 : 16} />}
    </View>
  );
}
export function Line({
  icon,
  title,
  note,
  onPress,
  trailing,
  gold,
}: {
  icon: SymbolName;
  title: string;
  note?: string;
  onPress: () => void;
  trailing?: ReactNode;
  gold?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="button" style={[ui.line, { borderBottomColor: colors.line }]}>
      <SymbolView name={icon} tintColor={gold ? colors.bulb : colors.text} size={22} weight="medium" />
      <View style={ui.grow}>
        <Text variant="button">{title}</Text>
        {!!note && (
          <Text variant="subhead" color="textMuted">
            {note}
          </Text>
        )}
      </View>
      {trailing ?? (
        <SymbolView name={gold ? 'lock.fill' : 'chevron.right'} tintColor={gold ? colors.bulb : colors.textMuted} size={15} />
      )}
    </Press>
  );
}
export function Switcher({ values, value, choose }: { values: string[]; value: number; choose: (n: number) => void }) {
  const { colors } = useTheme();
  return (
    <View style={[ui.switcher, { backgroundColor: colors.fill }]}>
      {values.map((label, i) => (
        <Press
          key={label}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === i }}
          onPress={() => choose(i)}
          style={[ui.segment, value === i && { backgroundColor: colors.text }]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            variant="subhead"
            color={value === i ? 'bg' : 'textMuted'}
            style={{ fontWeight: '700' }}
          >
            {label}
          </Text>
        </Press>
      ))}
    </View>
  );
}
export function GoldLink({ friends = false }: { friends?: boolean }) {
  const { enabled, data, open, paid, loading, act } = useGold();
  const { colors } = useTheme();
  if (!enabled) return null;
  if (friends)
    return (
      <View style={{ marginVertical: 8 }}>
        <Line
          icon="flag.2.crossed.fill"
          title="Rivals & Challenges"
          note={data.challenges.length ? data.challenges.length + ' today' : 'Go head to head with a friend'}
          gold={!paid && !data.challenges.length}
          onPress={() => open('rivals')}
        />
        <Line
          icon="ticket.fill"
          title="Golden Ticket"
          note="Give a friend seven days of Gold"
          gold={!paid}
          onPress={() => open('ticket')}
        />
      </View>
    );
  return (
    <View style={{ marginTop: 12, marginBottom: 18 }}>
      <Press onPress={() => open('gold')} style={{ marginBottom: 6 }}>
        <LinearGradient
          colors={['#1D1712', '#4D361D']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.5 }}
          style={[ui.row, { padding: 18, borderRadius: 22, borderColor: '#D8A54C55', borderWidth: 1 }]}
        >
          <SymbolView name="crown.fill" size={28} tintColor={foil.mid} />
          <View style={[ui.grow, { gap: 3 }]}>
            <Text variant="button" style={{ color: foil.glint }}>
              {paid ? 'Your RUSHES Gold' : 'Get RUSHES Gold'}
            </Text>
            <Text variant="caption" style={{ color: foil.white }}>
              {loading
                ? 'Checking membership…'
                : paid
                  ? 'Gold Card, app icons and profile'
                  : 'Host a Crew. Make every shot move.'}
            </Text>
          </View>
          <SymbolView name="chevron.right" tintColor={foil.mid} size={16} />
        </LinearGradient>
      </Press>
      <Line
        icon="chart.bar.fill"
        title="Advanced stats"
        note="Judge Report and People’s Verdict"
        gold={!paid}
        onPress={() => open('stats')}
      />
      <Line icon="flag.2.crossed.fill" title="Rivals" note="See who’s winning" gold={!paid} onPress={() => open('rivals')} />
      <Line
        icon="eye.slash.fill"
        title="Incognito mode"
        note={data.incognito ? 'On · Anonymous on the World board' : 'Hide your name and avatar on the World board'}
        gold={!paid}
        onPress={() => (paid ? void act('incognito', { on: !data.incognito }) : open('identity'))}
      />
      <Line
        icon="ticket.fill"
        title="Golden Ticket"
        note="Give a friend seven days of Gold"
        gold={!paid}
        onPress={() => open('ticket')}
      />
    </View>
  );
}
export const foil = {
  ink: '#3F290F',
  deep: '#17130F',
  mid: '#F4CD79',
  glint: '#FFF0BC',
  edge: '#BD8033',
  muted: '#CEBFAF',
  white: '#FFF8EA',
};
export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  grow: { flex: 1 },
  stack: { gap: space.l },
  compact: { gap: space.s },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    minHeight: 64,
    paddingVertical: space.m,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  switcher: { flexDirection: 'row', flex: 1, alignItems: 'center', borderRadius: radius.pill, padding: space.xs },
  segment: {
    minHeight: 36,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: space.s,
  },
  tile: { borderRadius: radius.card, overflow: 'hidden', padding: space.l, gap: space.s },
  hit: { minWidth: 44, minHeight: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
