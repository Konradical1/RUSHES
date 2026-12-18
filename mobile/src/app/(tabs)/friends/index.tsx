import { LinearGradient } from 'expo-linear-gradient';
import { router, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Keyboard, Share, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedRef, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Badges, saidBadges } from '@/components/badges';
import { Header, useTabAgain } from '@/components/chrome';
import { Grain } from '@/components/film';
import { Ringed, useMyBits } from '@/components/home/Shots';
import {
  Chip, ErrorLine, Heading, INVITE_URL, RelationAction, SearchField, Status, useNewComments, useRelation, useSearch, useStackedRows,
} from '@/components/friends/pieces';
import { PullMascot, usePull, usePullLogo } from '@/components/Pull';
import { SymbolView } from '@/components/Symbol';
import { Avatar, Button, Press, Text, Wave } from '@/components/ui';
import { useInvite } from '@/data/invite';
import { useStore, type Relation } from '@/data/store';
import type { User } from '@/data/types';
import { success } from '@/lib/feedback';
import { countBits } from '@/lib/shots';
import { dark, space, useTheme } from '@/theme';

type Person = Pick<User, 'id' | 'username' | 'color' | 'badges'>;

/** Someone the app has not loaded yet: a warm grey circle, which the ink letter reads on in both modes. */
const NO_COLOUR = dark.textMuted;

/** For a friend who gets no pushes: the same nudge from your share sheet, with the link in case they lost the app. */
const nudge = (username: string) => `hey ${username}, film a bit of your day? it goes in your reel tonight at 9.\n${INVITE_URL}`;

const FADE = space.xxl;
const NEWS_MAX = 5; // rows of new comments; the heading counts them all
const AVATAR = 40; // a row's picture, and how far stacked actions are indented to clear it

export default function Friends() {
  const { colors } = useTheme();
  const { me, user, error, loaded, genres, friends, requests, suggestions, acceptRequest, ignoreRequest, nudge: push, refresh, seeComments } =
    useStore();
  const pulling = usePull(refresh);
  const myBits = useMyBits();
  const pullLogo = usePullLogo(pulling);
  const safe = useSafeAreaInsets();
  const relationOf = useRelation();
  const news = useNewComments();
  const { invite } = useInvite();
  const [query, setQuery] = useState('');
  const q = query.trim();
  // Friends pressed while Friends is showing: back to the top, the search cleared.
  const list = useAnimatedRef<Animated.ScrollView>();
  const reduced = useReducedMotion();
  useTabAgain('friends', () => {
    Keyboard.dismiss();
    setQuery('');
    list.current?.scrollTo({ y: 0, animated: !reduced });
  });
  const found = useSearch(q);
  const [nudged, setNudged] = useState<Record<string, true>>({}); // friends nudged from here
  const unNudge = (id: string) => setNudged(({ [id]: _, ...rest }) => rest);
  // A push to them; one who gets no pushes (notifications off, an older app) gets the message from your share sheet,
  // and stays un-nudged if that sheet is closed without sending. Android's sheet always answers shared, so there the
  // nudge stands either way (the server has counted it, and refuses another for a few hours all the same).
  const nudgeFriend = async (u: Person) => {
    setNudged((n) => ({ ...n, [u.id]: true }));
    const sent = await push(u.id);
    if (sent === null) return unNudge(u.id);
    if (sent === 0 && (await Share.share({ message: nudge(u.username) }).catch(() => null))?.action !== Share.sharedAction) unNudge(u.id);
  };

  const loading = !loaded && !error;
  // Friends by today's three, most first: the ring says how many each has, the row says it in words.
  const byShots = [...friends].sort((a, b) => countBits(b.shotsToday) - countBits(a.shotsToday));
  const all3 = friends.filter((f) => countBits(f.shotsToday) === 3).length;
  const nobody = !loading && !error && !friends.length && !requests.length;

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <SafeAreaView edges={{ top: true, bottom: true }}>
        <Animated.ScrollView
          ref={list}
          onScroll={pulling.onScroll}
          refreshControl={pulling.refreshControl}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={pulling.held}
          contentContainerStyle={s.content}
        >
          <Header
            logo={pullLogo.logo}
            right={
              <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
                <Ringed user={user(me.id) ?? { id: me.id, username: me.username, color: NO_COLOUR }} bits={myBits} size={32} />
              </Press>
            }
          />
          <View style={s.pad}>
            <SearchField value={query} onChangeText={setQuery} />

            {q ? (
              // Searching: anyone on RUSHES, with what you can do about each.
              !found || (found.q !== q && !found.list?.length) ? (
                <Text color="textMuted" style={s.empty}>Looking…</Text>
              ) : !found.list ? (
                <Text color="textMuted" style={s.empty}>Couldn't search right now. Check your connection.</Text>
              ) : found.list.length ? (
                found.list.map((p, i) => (
                  <PersonRow key={p.id} person={p} relation={relationOf(p.id, p.relation)} line={mutualLine(p.mutuals)} divided={i > 0}>
                    <RelationAction person={p} said={p.relation} />
                  </PersonRow>
                ))
              ) : (
                <Text color="textMuted" numberOfLines={2} style={s.empty}>
                  Nobody called “{q}”.
                </Text>
              )
            ) : (
              <>
                {loading && <Text color="textMuted" style={s.empty}>Getting your friends…</Text>}
                {/* Someone new: the code of whoever invited them goes in here, for their first two weeks. */}
                {invite?.canRedeem && (
                  <View style={s.code}>
                    <View style={s.shrink}>
                      <Text style={s.bold}>Got an invite code?</Text>
                      <Text variant="subhead" color="textMuted">Enter it and you two are friends.</Text>
                    </View>
                    <Chip title="Enter" accessibilityLabel="Enter an invite code" onPress={() => router.push('/invite')} />
                  </View>
                )}
                {nobody && (
                  <View style={s.empty}>
                    <Text variant="title" accessibilityRole="header">No Friends Yet</Text>
                    <Text color="textMuted">
                      {suggestions.length
                        ? 'Add suggested friends just below, search for a username above, or invite a few friends.'
                        : "Search for a friend's username above, or invite a few friends to get started."}
                    </Text>
                  </View>
                )}

                {news.length > 0 && <Heading count={news.length}>new on your reels</Heading>}
                {news.slice(0, NEWS_MAX).map(({ reel, comment }, i) => {
                  const who = user(comment.userId) ?? { id: comment.userId, username: 'someone', color: NO_COLOUR };
                  return (
                    <PersonRow
                      key={comment.id}
                      person={who}
                      relation={relationOf(who.id)}
                      line={`“${comment.text.replace(/\s+/g, ' ')}”`}
                      hint="Opens the comments"
                      divided={i > 0}
                      onPress={() => {
                        seeComments();
                        router.push(`/comments/${reel.id}`);
                      }}
                    />
                  );
                })}

                {requests.length > 0 && <Heading count={requests.length}>asking to be friends</Heading>}
                {requests.map((u, i) => (
                  <PersonRow key={u.id} person={u} relation="incoming" line="Wants to be friends" divided={i > 0}>
                    <Chip
                      title="Accept"
                      haptic={false}
                      accessibilityLabel={`Accept ${u.username}`}
                      onPress={() => {
                        success();
                        acceptRequest(u.id);
                      }}
                    />
                    <Press onPress={() => ignoreRequest(u.id)} accessibilityLabel={`Ignore ${u.username}'s request`} style={s.dismiss}>
                      <SymbolView name="xmark" size={15} weight="semibold" tintColor={colors.textMuted} />
                    </Press>
                  </PersonRow>
                ))}

              </>
            )}
          </View>

          {!q && (
            <View style={s.pad}>
              {friends.length > 0 && <Heading count={`${all3} of ${friends.length} done`}>today's three</Heading>}
              {byShots.map((u, i) => {
                const n = countBits(u.shotsToday);
                return (
                  <PersonRow
                    key={u.id}
                    person={u}
                    bits={u.shotsToday}
                    relation="friend"
                    line={n === 3 ? 'all three today' : n ? `${n} of 3 today` : 'none yet today'}
                    divided={i > 0}
                  >
                    {n === 3 ? null : nudged[u.id] ? (
                      <Status label={`${u.username} was nudged`}>Nudged</Status>
                    ) : (
                      <Chip title="Nudge" accessibilityLabel={`Nudge ${u.username}`} onPress={() => nudgeFriend(u)} after={<Wave size={15} />} />
                    )}
                  </PersonRow>
                );
              })}

              {suggestions.length > 0 && <Heading count={suggestions.length}>suggested friends</Heading>}
              {suggestions.map((p, i) => (
                <PersonRow key={p.id} person={p} relation={relationOf(p.id)} line={mutualLine(p.mutuals) ?? 'on rushes'} divided={i > 0}>
                  <RelationAction person={p} />
                </PersonRow>
              ))}
            </View>
          )}
        </Animated.ScrollView>
        {/* The list fades out above the button instead of stopping at a hard edge. The bottom safe area includes the tab bar. */}
        <View style={s.bar}>
          <LinearGradient colors={[`${colors.bg}00`, colors.bg]} pointerEvents="none" style={s.fade} />
          <ErrorLine style={s.error} />
          <Button title="Invite Friends" accessibilityHint="Your invite code and the badges it earns" onPress={() => router.push('/invite')} />
        </View>
      </SafeAreaView>
      <Grain />
      {/* Pull down to refresh: the logo, in the gap the pull opens under the status bar. */}
      <PullMascot {...pulling} top={safe.top} from={pullLogo.from} />
    </View>
  );
}

/** Opens someone's page, taking their name and colour along: the page has them even for someone the app has not loaded. */
function useOpen() {
  const router = useRouter();
  return (p: Person, relation: Relation) =>
    router.push({ pathname: '/user/[id]', params: { id: p.id, username: p.username, color: p.color, relation } });
}

const mutualLine = (n: number) => (n ? `${n} mutual ${n === 1 ? 'friend' : 'friends'}` : undefined);

type PersonRowProps = {
  person: Person; relation: Relation; line?: string; onPress?: () => void; hint?: string;
  divided?: boolean; // a hairline above: every row of a list but its first
  bits?: number; // a friend's shots today: their face in the three-part ring
  children?: ReactNode;
};

/**
 * A person: avatar, name and a quiet line (two lines at most), opening their page unless `onPress` says otherwise;
 * their actions on the right (under it at large text sizes).
 */
function PersonRow({ person, relation, line, onPress, hint = 'Opens their page', divided, bits, children }: PersonRowProps) {
  const { colors } = useTheme();
  const open = useOpen();
  const stacked = useStackedRows();
  return (
    <View style={[stacked ? s.rowStacked : s.row, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
      <Press
        onPress={onPress ?? (() => open(person, relation))}
        accessibilityLabel={line ? `${person.username}${saidBadges(person.badges)}, ${line}` : person.username + saidBadges(person.badges)}
        accessibilityHint={hint}
        style={s.who}
      >
        {bits === undefined ? <Avatar user={person} size={AVATAR} /> : <Ringed user={person} bits={bits} />}
        <View style={s.shrink}>
          <View style={s.name}>
            <Text numberOfLines={1} style={[s.bold, s.shrink]}>{person.username}</Text>
            <Badges ids={person.badges} />
          </View>
          {line && <Text variant="subhead" color="textMuted" numberOfLines={2}>{line}</Text>}
        </View>
      </Press>
      {children && <View style={[s.actions, stacked && s.actionsStacked]}>{children}</View>}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  // The header sits straight under the safe area, as on every tab; the last row clears the fade.
  content: { paddingBottom: FADE + space.s },
  pad: { paddingHorizontal: space.side },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  error: { marginBottom: space.s },
  empty: { gap: space.m, marginTop: space.xl },
  who: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s },
  shrink: { flexShrink: 1 },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  code: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, marginTop: space.m },
  bold: { fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionsStacked: { paddingLeft: AVATAR + space.m },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 60 },
  rowStacked: { paddingBottom: space.s },
  bar: { paddingHorizontal: space.side, paddingVertical: space.s },
  fade: { position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE },
});
