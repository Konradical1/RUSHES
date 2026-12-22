import { Four } from '@/components/gold/Four';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { GhostRows } from '@/components/Ghost';
import { Button, Press, Text } from '@/components/ui';
import { useGold, type Crew } from '@/data/gold';
import { useStore } from '@/data/store';
import { fonts, space, useTheme } from '@/theme';
import { Artwork, Shade, useMedia } from './CrewArt';
import { Action, Faces, kit, Lapsed, Ranks, visit } from './CrewKit';
import { Directory } from './CrewSetup';
import { Switcher, ui } from './Shared';

export function BoardScope({ crews, change }: { crews: boolean; change: (on: boolean) => void }) {
  const { colors } = useTheme();
  const { data, selected } = useGold();
  const active = data.crews.find((c) => c.id === selected) ?? data.crews[0];
  return (
    <View style={[ui.row, { paddingHorizontal: space.side, paddingVertical: space.s }]}>
      <View style={[ui.switcher, { backgroundColor: colors.fill }]}>
        {(['World', 'Crews'] as const).map((name, i) => {
          const on = crews === !!i;
          return (
            <Press
              key={name}
              accessibilityLabel={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => change(!!i)}
              style={[ui.segment, ui.row, { gap: space.s, backgroundColor: on ? colors.text : colors.fill }]}
            >
              <SymbolView
                name={i ? 'person.2' : 'globe'}
                size={17}
                weight="semibold"
                tintColor={on ? colors.bg : colors.textMuted}
              />
              <Text variant="button" color={on ? 'bg' : 'textMuted'}>
                {name}
              </Text>
            </Press>
          );
        })}
      </View>
      <Press
        accessibilityLabel="Create or join a Crew"
        style={[ui.hit, { backgroundColor: colors.fill }]}
        onPress={() => visit('list', active?.id)}
      >
        {data.crews.some((c) => c.wars.some((w) => !w.accepted && w.incoming)) && (
          <View style={[s.dot, { backgroundColor: colors.accent }]} />
        )}
        <SymbolView name="plus" size={20} tintColor={colors.text} weight="semibold" />
      </Press>
    </View>
  );
}
export function Crews() {
  const { data, loading, failed, selected, reload } = useGold();
  const crew = data.crews.find((c) => c.id === selected) ?? data.crews[0];
  return (
    <View style={[ui.stack, s.pad]}>
      {failed && <Button title="Couldn’t refresh Crews. Retry" variant="grey" onPress={reload} />}
      {loading ? (
        <GhostRows board label="Loading Crews" />
      ) : crew ? (
        <Team key={crew.id} crew={crew} />
      ) : (
        !failed && <Directory />
      )}
    </View>
  );
}
const tools = [
  ['wars', 'Wars', 'flag.2.crossed.fill'],
  ['trophy', 'Trophy', 'trophy.fill'],
  ['awards', 'Awards', 'medal.fill'],
] as const;
function Team({ crew }: { crew: Crew }) {
  const { me } = useStore();
  const { open, paid } = useGold();
  const { colors } = useTheme();
  const [period, setPeriod] = useState(0);
  const host = crew.host === me.id;
  const mine = crew.photos.some((p) => p.uid === me.id);
  const requests = crew.wars.some((w) => w.incoming && !w.accepted);
  const links = useMedia([crew.cover]);
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(190)} style={{ gap: 12 }}>
      <View>
        <Press accessibilityLabel={'Switch Crews, ' + crew.name} onPress={() => visit('list', crew.id)} style={kit.banner}>
          <Artwork item={crew} links={links} />
          <Shade />
          <View style={[ui.row, { gap: 7 }]}>
            <Text
              variant="heading"
              style={[kit.white, { flexShrink: 1, fontFamily: fonts.title, letterSpacing: -1 }]}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {crew.name}
            </Text>
            <SymbolView name="chevron.down" tintColor="#FFFFFF" weight="bold" size={16} />
          </View>
          <View style={[ui.row, { gap: 5 }]}>
            <Text
              variant="caption"
              style={[ui.grow, kit.white, { fontFamily: fonts.label }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              Hosted by {host ? 'you' : crew.members.find((p) => p.id === crew.host)?.username} · {crew.members.length} member
              {crew.members.length === 1 ? '' : 's'}
            </Text>
            <Faces people={crew.members} />
          </View>
        </Press>
        {host && (
          <Press
            style={[ui.hit, s.edit]}
            accessibilityLabel="Edit Crew banner and access"
            onPress={() => visit('settings', crew.id)}
          >
            <SymbolView name="pencil" weight="semibold" size={20} tintColor="#fff" />
          </Press>
        )}
      </View>
      <Lapsed crew={crew} />
      <Press
        onPress={() => visit('fourth', crew.id)}
        style={[ui.row, s.fourth, { backgroundColor: colors.accent }]}
      >
        <Four size={40} color={colors.onAccent} />
        <View style={[ui.grow, { gap: 4 }]}>
          <Text variant="label" color="onAccent" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 11 }}>
            FOURTH SHOT · {mine ? 'ENTERED' : 'CREW ONLY'}
          </Text>
          <Text
            variant="button"
            color="onAccent"
            numberOfLines={2}
            style={{ fontFamily: fonts.title, fontSize: 16, lineHeight: 20 }}
          >
            {crew.prompt ?? 'No Fourth Shot today'}
          </Text>
        </View>
        <View style={[ui.hit, { backgroundColor: '#FFF5E4' }]}>
          <SymbolView
            name={mine ? 'checkmark' : crew.prompt ? 'camera.fill' : 'lock.fill'}
            tintColor="#191511"
            size={20}
            weight="bold"
          />
        </View>
      </Press>
      <View style={[ui.row, { gap: 8 }]}>
        {tools.map(([view, title, icon]) => (
          <Press key={view} style={[s.tool, { backgroundColor: colors.fill }]} onPress={() => visit(view, crew.id)}>
            <SymbolView name={icon} size={17} tintColor={colors.text} />
            <Text
              variant="subhead"
              style={{ fontFamily: fonts.strong, fontSize: 14, flexShrink: 1 }}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {title}
            </Text>
            {view === 'wars' && requests && <View style={[s.dot, { backgroundColor: colors.accent }]} />}
          </Press>
        ))}
      </View>
      <View style={[ui.row, { marginTop: 7, gap: 8 }]}>
        <Text variant="title" style={{ fontFamily: fonts.title, fontSize: 20, letterSpacing: -0.65 }}>
          Standings
        </Text>
        <Switcher values={['Today', 'Week', 'Month']} value={period} choose={setPeriod} />
      </View>
      <Ranks crew={crew} metric={(['today', 'week', 'month'] as const)[period]} />
      <View>
        {host && !!crew.week && (
          <Action icon="calendar" title="Plan the Week" note={'Tomorrow: ' + crew.week[1].prompt} press={() => visit('plan', crew.id)} />
        )}
        <Action
          icon="person.2.fill"
          title="Crew members"
          note={host ? 'Invite friends and manage your Crew' : 'See who’s playing'}
          press={() => visit('members', crew.id)}
        />
        <Action
          icon="magnifyingglass"
          title="Find a Crew"
          note="Search public and private Crews"
          press={() => visit('search')}
        />
        <Action
          icon="plus"
          title="Create a Crew"
          note="Host your own competition"
          locked={!paid}
          press={() => open('create')}
        />
      </View>
    </Animated.View>
  );
}
const s = StyleSheet.create({
  pad: { paddingHorizontal: space.side, paddingTop: space.s, paddingBottom: space.xxl },
  tool: {
    flex: 1,
    minHeight: 47,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    gap: 6,
    paddingHorizontal: 5,
  },
  fourth: { minHeight: 85, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 11 },
  edit: { position: 'absolute', top: 10, right: 10, backgroundColor: '#120E0C80' },
  dot: { width: 8, height: 8, borderRadius: 4, position: 'absolute', top: 7, right: 8 },
});
