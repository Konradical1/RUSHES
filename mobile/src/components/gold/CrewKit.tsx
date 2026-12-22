import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps, ReactNode } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { useGold, type Crew, type Player } from '@/data/gold';
import { CONSENT, useStore, yes } from '@/data/store';
import { fonts, radius, space, type as typography, useTheme } from '@/theme';
import { Name, ui } from './Shared';
export const pageTitles = {
  list: 'Crews',
  search: 'Crew search',
  members: 'Crew members',
  settings: 'Edit Crew',
  wars: 'Crew Wars',
  opponent: 'Choose an opponent',
  trophy: 'Crew trophy',
  awards: 'Crew Awards',
  fourth: 'Fourth Shot',
  editor: 'Fourth Shot',
  plan: 'Fourth Shot',
  photo: 'Crew entry',
};
export type CrewView = keyof typeof pageTitles;
export const visit = (view: CrewView, id = '', photo = '') => router.push({ pathname: '/crew', params: { view, id, photo } });
export const showBoard = () => router.dismissTo({ pathname: '/board', params: { crews: String(Date.now()) } });
export const playerCount = (n: number) => n + ' player' + (n === 1 ? '' : 's');
export const confirm = (title: string, note: string, action: string, run: () => unknown) =>
  Alert.alert(title, note, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: () => void run() },
  ]);
/** Crew pictures go to the same AI as entries: true once that is agreed to, asked here for anyone who has not said yet. */
export function useAgree() {
  const { me, setMe } = useStore();
  return () =>
    me.aiConsentAt
      ? Promise.resolve(true)
      : new Promise<boolean>((done) =>
          Alert.alert('One thing first', 'Every Crew photo is checked by Anthropic’s AI before anyone sees it. ' + CONSENT, [
            { text: 'Not now', style: 'cancel', onPress: () => done(false) },
            { text: 'I agree', onPress: () => void setMe(yes()).then(done) },
          ]),
        );
}
/** What happens to a Crew whose host's Gold ran out: a week as it was, then read-only. Nothing while all is well. */
export function Lapsed({ crew }: { crew: Crew }) {
  const { me } = useStore();
  const { open } = useGold();
  if (!crew.asleep && !crew.ends) return null;
  const host = crew.host === me.id;
  const day = crew.ends && new Date(crew.ends).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  return (
    <View style={ui.compact}>
      <Text variant="button">{crew.asleep ? 'Read-only for now' : 'Read-only from ' + day}</Text>
      <Text variant="subhead" color="textMuted">
        {(host ? 'Your Gold has ended. ' : 'The host’s Gold has ended. ') +
          'Everyone keeps the Crew and its scores. New Fourth Shots and Wars ' + (crew.asleep ? 'start again' : 'keep going') + ' when ' +
          (host ? 'you have' : 'they have') + ' Gold.'}
      </Text>
      {host && <Button title="Get Gold" variant="grey" onPress={() => open('offer')} />}
    </View>
  );
}
export function Hero({ title, note }: { title: string; note?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="hero" style={{ fontSize: 32, letterSpacing: -1.2 }}>
        {title}
      </Text>
      {!!note && <Text color="textMuted">{note}</Text>}
    </View>
  );
}
type Icon = ComponentProps<typeof SymbolView>['name'];
export function Action({
  icon,
  title,
  note,
  press,
  locked = false,
  trailing,
}: {
  icon: Icon;
  title: string;
  note?: string;
  press: () => void;
  locked?: boolean;
  trailing?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Press onPress={press} style={[ui.row, { minHeight: 66, paddingVertical: 8 }]}>
      <View style={[kit.center, { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.fill }]}>
        <SymbolView name={icon} tintColor={colors.text} size={21} weight="semibold" />
      </View>
      <View style={[ui.grow, { gap: 3 }]}>
        <Text variant="button" style={{ fontFamily: fonts.title, fontSize: 16 }}>
          {title}
        </Text>
        {!!note && (
          <Text variant="subhead" color="textMuted" style={{ fontFamily: fonts.label, fontSize: 14 }}>
            {note}
          </Text>
        )}
      </View>
      {trailing ?? (
        <SymbolView
          name={locked ? 'lock.fill' : 'chevron.right'}
          tintColor={locked ? colors.bulb : colors.textMuted}
          size={15}
          weight="semibold"
        />
      )}
    </Press>
  );
}
export function Field(props: ComponentProps<typeof TextInput>) {
  const { colors } = useTheme();
  return (
    <TextInput
      autoCorrect={false}
      selectionColor={colors.accent}
      placeholderTextColor={colors.textMuted}
      {...props}
      style={[kit.input, { backgroundColor: colors.fill, color: colors.text }, props.style]}
    />
  );
}
export function Faces({ people }: { people: Player[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', paddingLeft: 9 }}>
      {people.slice(0, 4).map((p) => (
        <View key={p.id} style={{ marginLeft: -9, borderRadius: 24, borderColor: colors.bg, borderWidth: 1.5 }}>
          <Avatar user={p} size={27} />
        </View>
      ))}
    </View>
  );
}
export function Ranks({ crew, metric = 'today' }: { crew: Crew; metric?: 'today' | 'week' | 'month' }) {
  const { me } = useStore();
  const { colors } = useTheme();
  const sorted = [...crew.members].sort((a, b) => b[metric] - a[metric] || a.username.localeCompare(b.username));
  return (
    <View>
      {sorted.map((p) => {
        const self = me.id === p.id;
        const rank = sorted.findIndex((m) => m[metric] === p[metric]) + 1;
        return (
          <Press
            key={p.id}
            onPress={() => (self ? router.push('/profile') : router.push({ pathname: '/user/[id]', params: { id: p.id } }))}
            style={[
              ui.row,
              {
                minHeight: 62,
                paddingHorizontal: 10,
                borderRadius: 17,
                backgroundColor: self ? colors.accent + '19' : undefined,
              },
            ]}
          >
            <Text variant="button" color={self ? 'accentText' : 'textMuted'} style={{ minWidth: 20, textAlign: 'center' }}>
              {rank}
            </Text>
            <Avatar user={p} size={39} />
            <View style={ui.grow}>
              <Name id={p.id}>{p.username}</Name>
            </View>
            <Text variant="displaySmall" style={{ fontSize: 21 }}>
              {p[metric].toLocaleString()}
            </Text>
          </Press>
        );
      })}
    </View>
  );
}
export function Shortcuts({ crew }: { crew?: Crew }) {
  const { open, paid } = useGold();
  return (
    <View>
      <Action icon="link" title="Join with a code" note="Free for everyone" press={() => open('join')} />
      <Action
        icon="plus"
        title="Create a Crew"
        note="Set prompts and start Crew Wars"
        locked={!paid}
        press={() => open('create')}
      />
      {!!crew && <Action icon="person.2" title="View members" note={crew.name} press={() => visit('members', crew.id)} />}
    </View>
  );
}
export const kit = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  thumbnail: { height: 58, width: 58, borderRadius: 18, overflow: 'hidden' },
  banner: { borderRadius: 24, overflow: 'hidden', minHeight: 164, padding: 18, justifyContent: 'flex-end', gap: 6 },
  white: { color: '#FFFAF2' },
  dark: { color: '#191411' },
  input: { ...typography.button, padding: 16, borderRadius: 16, minHeight: 54 },
  header: { paddingHorizontal: space.side, paddingVertical: 7, justifyContent: 'space-between' },
  listRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pill: { minHeight: 40, borderRadius: radius.pill, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center' },
});
