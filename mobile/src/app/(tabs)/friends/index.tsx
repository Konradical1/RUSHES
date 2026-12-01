import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Chip, SectionLabel, Streak, useStackedRows } from '@/components/friends/pieces';
import { Avatar, BigWords, Button, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { User } from '@/data/types';
import { success, tap } from '@/lib/feedback';
import { fonts, space, useTheme } from '@/theme';

const INVITE =
  "get on rushes. you film dumb stuff all day, it cuts it into a 20 second trailer, and we all premiere at 9 pm. " +
  "no link yet, it's still a test build. soon.";

export default function Friends() {
  const router = useRouter();
  const { colors } = useTheme();
  const { friends, requests, acceptRequest, ignoreRequest } = useStore();
  const [query, setQuery] = useState('');
  const [nudged, setNudged] = useState<string[]>([]);

  const q = query.trim().toLowerCase();
  const match = (u: User) => u.username.toLowerCase().includes(q);
  const asks = requests.filter(match);
  const filming = friends.filter((f) => f.clipsToday > 0 && match(f));
  const quiet = friends.filter((f) => f.clipsToday === 0 && match(f));
  const nobody = !friends.length && !requests.length;
  const noMatch = !nobody && !asks.length && !filming.length && !quiet.length;

  const open = (u: User) => router.push({ pathname: '/user/[id]', params: { id: u.id } });

  return (
    // A fragment, not a wrapper view: the native large title only tracks a scroll view that is the screen's first child.
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={s.content}
      >
        <Stack.Title large style={{ fontFamily: fonts.display }} largeStyle={{ fontFamily: fonts.display }}>
          Friends
        </Stack.Title>
        <Stack.SearchBar
          placeholder="Search by username"
          autoCapitalize="none"
          onChangeText={(e) => setQuery(e.nativeEvent.text)}
          onCancelButtonPress={() => setQuery('')}
        />

        {nobody && (
          <View style={s.empty}>
            <BigWords words={['no', 'friends', 'yet.']} variant="displayMedium" />
            <Text color="textMuted">it's better with witnesses. invite a few.</Text>
          </View>
        )}
        {noMatch && (
          <Text color="textMuted" numberOfLines={2} style={s.noMatch}>
            nobody called “{query.trim()}”.
          </Text>
        )}

        {asks.length > 0 && <SectionLabel>Requests</SectionLabel>}
        {asks.map((u) => (
          <Row key={u.id} user={u} line="wants to be friends">
            <Chip
              title="Accept"
              accessibilityLabel={`Accept ${u.username}`}
              onPress={() => {
                success();
                acceptRequest(u.id);
              }}
            />
            <Pressable
              onPress={() => {
                tap();
                ignoreRequest(u.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Ignore ${u.username}`}
              style={({ pressed }) => [s.dismiss, pressed && s.pressed]}
            >
              <SymbolView name="xmark" size={15} weight="semibold" tintColor={colors.textMuted} />
            </Pressable>
          </Row>
        ))}

        {filming.length > 0 && <SectionLabel>In tonight's premiere</SectionLabel>}
        {filming.map((u) => (
          <Row key={u.id} user={u} line={`${u.clipsToday} ${u.clipsToday === 1 ? 'clip' : 'clips'} today`} streak={u.streak} onPress={() => open(u)} />
        ))}

        {quiet.length > 0 && <SectionLabel>Nothing yet today</SectionLabel>}
        {quiet.map((u) => {
          const done = nudged.includes(u.id);
          return (
            <Row key={u.id} user={u} line="nothing yet" onPress={() => open(u)}>
              <Chip
                title={done ? 'Nudged' : 'Nudge'}
                disabled={done}
                accessibilityLabel={done ? `Nudged ${u.username}` : `Nudge ${u.username}`}
                onPress={() => {
                  tap();
                  setNudged((ids) => [...ids, u.id]);
                }}
              />
            </Row>
          );
        })}
      </ScrollView>
      {/* Above the tab bar: this bottom safe area includes it. */}
      <SafeAreaView edges={{ bottom: true }} style={s.bar}>
        {/* The list fades out above the button instead of stopping at a hard edge. */}
        <LinearGradient colors={[`${colors.bg}00`, colors.bg]} pointerEvents="none" style={s.fade} />
        <Button title="Invite friends" onPress={() => Share.share({ message: INVITE })} />
      </SafeAreaView>
    </>
  );
}

type RowProps = { user: User; line: string; streak?: number; onPress?: () => void; children?: ReactNode };

const AVATAR = 44;
const FADE = space.xxl;

/** Avatar, username and one muted line; the row opens their page. Trailing controls sit outside the
 *  pressable so VoiceOver reaches them on their own. */
function Row({ user, line, streak = 0, onPress, children }: RowProps) {
  const stacked = useStackedRows();
  return (
    <View style={stacked ? s.rowStacked : s.row}>
      <Pressable
        onPress={onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={`${user.username}, ${line}${streak ? `, ${streak} day streak` : ''}`}
        accessibilityHint={onPress ? 'Opens their page' : undefined}
        style={({ pressed }) => [s.who, stacked && s.top, pressed && onPress && s.pressed]}
      >
        <Avatar user={user} size={AVATAR} />
        <View style={s.names}>
          <Text style={s.name}>{user.username}</Text>
          <Text variant="subhead" color="textMuted">
            {line}
          </Text>
          {stacked && <Streak days={streak} />}
        </View>
        {!stacked && <Streak days={streak} />}
      </Pressable>
      {children && <View style={[s.actions, stacked && s.actionsStacked]}>{children}</View>}
    </View>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingTop: space.m, paddingBottom: FADE + space.s }, // the last row clears the fade
  bar: { flex: 0, paddingHorizontal: space.side, paddingVertical: space.s }, // SafeAreaView defaults to flex 1
  fade: { position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE },
  empty: { gap: space.m, marginTop: space.xxl },
  noMatch: { marginTop: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 64 },
  rowStacked: { paddingBottom: space.s },
  who: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s },
  top: { alignItems: 'flex-start' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  actionsStacked: { paddingLeft: AVATAR + space.m },
  names: { flex: 1 },
  name: { fontWeight: '600' },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.m },
  pressed: { opacity: 0.6 },
});
