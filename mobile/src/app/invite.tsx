// Invite Friends: how many joined with your code, the code, the badges it earns, and (in your first two weeks) a field
// for the code or username of whoever invited you. Opened from the Friends tab.
import { useEffect, useState } from 'react';
import { ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, BADGES, INVITE_STEPS } from '@/components/badges';
import { Grain } from '@/components/film';
import { Heading, invite as inviteText } from '@/components/friends/pieces';
import { Button, Text } from '@/components/ui';
import { useInvite } from '@/data/invite';
import { useStore } from '@/data/store';
import type { BadgeId } from '@/data/types';
import { success } from '@/lib/feedback';
import { control, radius, space, type, useTheme } from '@/theme';

// A code is six characters; a username three to twenty, and may be typed with its @.
const NAME_MIN = 3;
const NAME_MAX = 21;

/** What was typed or pasted. The whole invite message (friends/pieces.tsx) gives its code, or the name in it. */
function codeIn(text: string) {
  const found = text.match(/\bcode ([A-Z0-9]{6})\b|add me: ([A-Za-z0-9._]+)/);
  return (found?.[1] ?? found?.[2] ?? text).replace(/[^A-Za-z0-9._@]/g, '').slice(0, NAME_MAX);
}

const friendsWord = (n: number) => (n === 1 ? 'friend' : 'friends');

/** What the next badge takes, in a line. */
function nextLine(n: number) {
  const next = INVITE_STEPS.find((x) => n < x.at);
  if (!next) return 'You have every invite badge. Keep going anyway.';
  const left = next.at - n;
  return `${left} more ${friendsWord(left)} for ${BADGES[next.id].name}.`;
}

export default function InvitePage() {
  const { colors } = useTheme();
  const safe = useSafeAreaInsets();
  const { me, user } = useStore();
  const { invite, failed, redeem, reload } = useInvite();
  const [typed, setTyped] = useState('');
  const [said, setSaid] = useState<{ ok: boolean; words: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Someone may have joined since the app opened, and a first load that failed gets another go.
  useEffect(() => void reload(), []);
  const n = invite?.invites ?? 0;
  const worn = user(me.id)?.badges ?? [];
  // The two you earn by inviting, then the ones you were given, if any.
  const rows: BadgeId[] = [...INVITE_STEPS.map((x) => x.id), ...worn.filter((id) => !INVITE_STEPS.some((x) => x.id === id))];
  const stateOf = (id: BadgeId) => {
    const step = INVITE_STEPS.find((x) => x.id === id);
    if (!step) return null;
    if (!invite) return ''; // not known yet: locked, with nothing said
    return n >= step.at ? null : `${step.at - n} to go`;
  };

  const enter = async () => {
    if (busy) return;
    setBusy(true);
    const result = await redeem(typed);
    setBusy(false);
    if (result.ok) success();
    setSaid(result.ok ? { ok: true, words: `You and ${result.name} are friends now.` } : { ok: false, words: result.words });
    if (result.ok) setTyped('');
  };

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={s.content}
      >
        {invite?.canRedeem && (
          <View style={s.block}>
            <Heading>got a code?</Heading>
            <Text color="textMuted">Enter the code or username of the friend who invited you. You two are friends from the start.</Text>
            <TextInput
              value={typed}
              onChangeText={(t) => setTyped(codeIn(t))}
              placeholder="Code or @username"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              selectionColor={colors.accent}
              onSubmitEditing={() => typed.length >= NAME_MIN && void enter()}
              accessibilityLabel="Invite code or username"
              style={[s.field, { backgroundColor: colors.fill, color: colors.text }]}
            />
            <Button title="Use Code" variant="grey" disabled={typed.length < NAME_MIN} onPress={enter} />
          </View>
        )}
        {said && <Text color={said.ok ? 'text' : 'red'} accessibilityLiveRegion="polite" style={s.said}>{said.words}</Text>}

        <View accessible accessibilityLabel={invite ? `${n} ${friendsWord(n)} joined with your code. ${nextLine(n)}` : 'Friends joined: not loaded yet'} style={s.count}>
          <Text variant="display" style={s.digits}>{invite ? n : '–'}</Text>
          <View style={s.shrink}>
            <Text variant="title">{`${n === 1 ? 'Friend' : 'Friends'} Joined`}</Text>
            {invite && <Text color="textMuted">{nextLine(n)}</Text>}
          </View>
        </View>

        <Heading>your code</Heading>
        <View style={[s.code, { backgroundColor: colors.fill }]}>
          {invite ? (
            <Text selectable accessibilityLabel={`Your code: ${invite.code.split('').join(' ')}`} style={s.letters}>{invite.code}</Text>
          ) : (
            <Text color="textMuted">{failed ? "Couldn't get your code. Check your connection." : 'Getting your code…'}</Text>
          )}
        </View>
        <Text variant="subhead" color="textMuted" style={s.under}>
          A friend who joins enters it, or your username, on their Friends tab. You become friends at once, and it counts for you.
        </Text>

        <Heading>badges</Heading>
        {rows.map((id, i) => {
          const left = stateOf(id);
          return (
            <View
              key={id}
              accessible
              accessibilityLabel={`${BADGES[id].name}. ${BADGES[id].how} ${left ?? 'Earned'}.`}
              style={[s.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}
            >
              <Badge id={id} size={32} locked={left !== null} />
              <View style={s.shrink}>
                <Text style={s.bold}>{BADGES[id].name}</Text>
                <Text variant="subhead" color="textMuted">{BADGES[id].how}</Text>
              </View>
              <Text variant="subhead" color={left === null ? 'accentText' : 'textMuted'} style={s.bold}>{left ?? 'Earned'}</Text>
            </View>
          );
        })}
        <Text variant="subhead" color="textMuted" style={s.under}>Badges show by your name on the Board, in Friends and on your profile.</Text>
        {!!invite?.invitedBy && <Text variant="subhead" color="textMuted" style={s.under}>{`You joined with ${invite.invitedBy}'s code.`}</Text>}
      </ScrollView>
      <View style={[s.bar, { paddingBottom: safe.bottom + space.s, backgroundColor: colors.bg }]}>
        <Button title="Invite Friends" onPress={() => Share.share({ message: inviteText(me.username, invite?.code) }).then(() => undefined, () => undefined)} />
      </View>
      <Grain />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: space.side, paddingTop: space.l, paddingBottom: space.xxl },
  block: { gap: space.m, marginBottom: space.m },
  // Only the size: a line height on a one-line TextInput pushes its words off centre on iOS.
  field: { height: control.pill, borderRadius: radius.pill, paddingHorizontal: space.l, fontSize: type.body.fontSize },
  said: { marginBottom: space.m },
  count: { flexDirection: 'row', alignItems: 'center', gap: space.l, marginTop: space.s },
  digits: { fontVariant: ['tabular-nums'] },
  shrink: { flex: 1, minWidth: 0 },
  code: { minHeight: 72, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  letters: { fontFamily: type.hero.fontFamily, fontSize: type.hero.fontSize, lineHeight: type.hero.lineHeight, letterSpacing: 8 },
  under: { marginTop: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingVertical: space.s },
  bold: { fontWeight: '600' },
  bar: { paddingHorizontal: space.side, paddingTop: space.s },
});
