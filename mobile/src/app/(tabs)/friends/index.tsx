import { LinearGradient } from 'expo-linear-gradient';
import { router, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, Share, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Caps, Glow, Grain, Poster, Streak, StyleTag } from '@/components/film';
import { Chip, ErrorLine, Heading, useStackedRows } from '@/components/friends/pieces';
import { PullMascot, usePull } from '@/components/Pull';
import { Avatar, BigWords, Button, Press, Text } from '@/components/ui';
import { useReels, useStore, type Store } from '@/data/store';
import type { User } from '@/data/types';
import { success } from '@/lib/feedback';
import { defaultChannel, radius, space, type, useTheme } from '@/theme';

type Found = Awaited<ReturnType<Store['searchUsers']>>[number];
type Relation = Found['relation'];
type Person = Pick<User, 'id' | 'username' | 'color'>;

// ponytail: no App Store or TestFlight link yet; add it to this line when there is one
const invite = (username: string) =>
  `get on rushes. every night it turns your day's photos and videos into a 20 second reel, and your friends see it. add me: ${username}`;
const nudge = (username: string) => `hey ${username}, film a bit of your day? it goes in your reel tonight at 9.`;

const GAP = space.m;
const FADE = space.xxl;
const SEARCH_WAIT = 200; // ms after the last key before the server is asked

export default function Friends() {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const { me, user, error, loaded, genres, friends, requests, suggestions, acceptRequest, ignoreRequest, sendRequest, nudge: push, searchUsers, refresh } = useStore();
  const pulling = usePull(refresh);
  const safe = useSafeAreaInsets();
  const reels = useReels();
  const [query, setQuery] = useState('');
  // The last answer and the words it was for: it stays up while the next words are asked, so the list never blanks.
  const [found, setFound] = useState<{ q: string; list: Found[] } | null>(null);
  const [changed, setChanged] = useState<Record<string, Relation>>({}); // what you did to a search result here
  const [nudged, setNudged] = useState<Record<string, true>>({}); // friends nudged from here
  // A push to them; one who gets no pushes (notifications off, an older app) gets the message from your share sheet.
  const nudgeFriend = async (u: Person) => {
    setNudged((n) => ({ ...n, [u.id]: true }));
    const sent = await push(u.id);
    if (sent === 0) Share.share({ message: nudge(u.username) });
    if (sent === null) setNudged(({ [u.id]: _, ...rest }) => rest);
  };

  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let stale = false;
    const wait = setTimeout(() => searchUsers(q).then((list) => !stale && setFound({ q, list })), SEARCH_WAIT);
    return () => {
      stale = true;
      clearTimeout(wait);
    };
    // searchUsers is a new function on every store change; only the words should ask again.
  }, [q]);

  const loading = !loaded && !error;
  const filming = friends.filter((f) => f.clipsToday > 0);
  const notYet = friends.filter((f) => f.clipsToday === 0);
  const nobody = !loading && !error && !friends.length && !requests.length;
  const covers = genres.filter((g) => g.poster); // a friend with no reel yet borrows a style's poster

  // Two and a half posters across, so the shelf plainly goes on; a little smaller on a short phone, to fit above the button.
  const posterW = Math.round(Math.min((width - space.side - GAP * 2) / 2.5, height * 0.18));

  const relationChip = (p: Found) => {
    const relation = changed[p.id] ?? p.relation;
    if (relation === 'none') {
      return (
        <Chip
          title="Add"
          accessibilityLabel={`Add ${p.username} as a friend`}
          onPress={() => {
            sendRequest(p.id);
            setChanged((c) => ({ ...c, [p.id]: 'requested' }));
          }}
        />
      );
    }
    if (relation === 'incoming') {
      return (
        <Chip
          title="Accept"
          haptic={false}
          accessibilityLabel={`Accept ${p.username}'s friend request`}
          onPress={() => {
            success();
            acceptRequest(p.id);
            setChanged((c) => ({ ...c, [p.id]: 'friend' }));
          }}
        />
      );
    }
    const title = relation === 'friend' ? 'Friends' : 'Requested';
    return <Chip title={title} disabled accessibilityLabel={relation === 'friend' ? `${p.username} is your friend` : `Friend request sent to ${p.username}`} onPress={() => {}} />;
  };

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <SafeAreaView edges={{ top: true, bottom: true }}>
        <Animated.ScrollView
          onScroll={pulling.onScroll}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={pulling.held}
          contentContainerStyle={s.content}
        >
          <View style={s.pad}>
            <View style={s.title}>
              <BigWords words={['friends.']} variant="displayMedium" />
              <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
                <Avatar user={user(me.id) ?? { id: me.id, username: me.username, color: defaultChannel }} size={36} />
              </Press>
            </View>
            <View style={[s.search, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <SymbolView name="magnifyingglass" size={16} weight="medium" tintColor={colors.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search by username"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="while-editing"
                returnKeyType="search"
                selectionColor={colors.accent} // the caret is the dot, as in onboarding's name field
                maxLength={20} // as long as a username can be
                accessibilityLabel="Search people by username"
                style={[s.searchInput, { color: colors.text }]}
              />
            </View>
            <ErrorLine style={s.error} />

            {q ? (
              // Searching: anyone on RUSHES, with what you can do about each.
              !found || (!found.list.length && found.q !== q) ? (
                <Text color="textMuted" style={s.empty}>looking…</Text>
              ) : found.list.length ? (
                found.list.map((p) => (
                  <PersonRow key={p.id} person={p} relation={changed[p.id] ?? p.relation} line={mutualLine(p.mutuals)}>
                    {relationChip(p)}
                  </PersonRow>
                ))
              ) : (
                <Text color="textMuted" numberOfLines={2} style={s.empty}>
                  nobody called “{q}”.
                </Text>
              )
            ) : (
              <>
                {loading && <Text color="textMuted" style={s.empty}>getting your friends…</Text>}
                {nobody && (
                  <View style={s.empty}>
                    <BigWords words={['no', 'friends', 'yet.']} variant="displaySmall" />
                    <Text color="textMuted">
                      {suggestions.length ? 'add people you may know, just below, or invite a few friends.' : 'invite a few friends to get started.'}
                    </Text>
                  </View>
                )}

                {requests.length > 0 && <Heading count={requests.length}>asking to be friends</Heading>}
                {requests.map((u) => (
                  <PersonRow key={u.id} person={u} relation="incoming" line="wants to be friends">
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

                {filming.length > 0 && <Heading count={filming.length}>filming today</Heading>}
              </>
            )}
          </View>

          {!q && filming.length > 0 && (
            <View>
              <Glow size={width * 1.3} style={[s.glow, { left: -width * 0.15, top: (posterW * 8) / 9 - width * 0.65 }]} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={posterW + GAP}
                decelerationRate="fast"
                style={s.shelfView}
                contentContainerStyle={s.shelf}
              >
                {filming.map((u, i) => {
                  const reel = reels.find((r) => r.userId === u.id); // their newest
                  const clips = `${u.clipsToday} ${u.clipsToday === 1 ? 'clip' : 'clips'}`;
                  return (
                    <ShelfPoster key={u.id} person={u} label={`${u.username}, ${clips} today${u.streak ? `, ${u.streak} ${u.streak === 1 ? 'day' : 'days'} in a row` : ''}`}>
                      <Poster source={reel?.posterUrl ?? covers[i % covers.length]?.poster} shade tilt={i % 2 ? 1 : -1} still style={{ width: posterW }}>
                        {reel && <StyleTag id={reel.style} style={s.tag} />}
                        <View style={s.credits}>
                          <Text variant="displaySmall" numberOfLines={1} adjustsFontSizeToFit style={s.castName}>
                            {u.username}
                          </Text>
                          <View style={s.billing}>
                            <Caps>{clips}</Caps>
                            {u.streak > 0 && <Streak days={u.streak} />}
                          </View>
                        </View>
                      </Poster>
                    </ShelfPoster>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {!q && (
            <View style={s.pad}>
              {notYet.length > 0 && <Heading count={notYet.length}>not yet today</Heading>}
              {notYet.map((u) => (
                <PersonRow
                  key={u.id}
                  person={u}
                  relation="friend"
                  line={u.streak ? `${u.streak} ${u.streak === 1 ? 'day' : 'days'} in a row` : 'no clips yet today'}
                >
                  <Chip
                    title={nudged[u.id] ? 'Nudged' : 'Nudge'}
                    disabled={nudged[u.id]}
                    accessibilityLabel={nudged[u.id] ? `${u.username} was nudged` : `Nudge ${u.username}`}
                    onPress={() => nudgeFriend(u)}
                  />
                </PersonRow>
              ))}

              {suggestions.length > 0 && <Heading count={suggestions.length}>people you may know</Heading>}
              {suggestions.map((p) => (
                <PersonRow key={p.id} person={p} relation="none" line={mutualLine(p.mutuals) ?? 'new here'}>
                  <Chip title="Add" accessibilityLabel={`Add ${p.username} as a friend`} onPress={() => sendRequest(p.id)} />
                </PersonRow>
              ))}
            </View>
          )}
        </Animated.ScrollView>
        {/* The list fades out above the button instead of stopping at a hard edge. The bottom safe area includes the tab bar. */}
        <View style={s.bar}>
          <LinearGradient colors={[`${colors.bg}00`, colors.bg]} pointerEvents="none" style={s.fade} />
          <Button title="Invite friends" onPress={() => Share.share({ message: invite(me.username) })} />
        </View>
      </SafeAreaView>
      <Grain />
      {/* Pull down to refresh: the logo, in the gap the pull opens under the status bar. */}
      <PullMascot {...pulling} top={safe.top} />
    </View>
  );
}

/** Opens someone's page, taking their name and colour along: the page has them even for someone the app has not loaded. */
function useOpen() {
  const router = useRouter();
  return (p: Person, relation: Relation) =>
    router.push({ pathname: '/user/[id]', params: { id: p.id, username: p.username, color: p.color, relation } });
}

function ShelfPoster({ person, label, children }: { person: User; label: string; children: ReactNode }) {
  const open = useOpen();
  return (
    <Press onPress={() => open(person, 'friend')} accessibilityLabel={label} accessibilityHint="Opens their page">
      {children}
    </Press>
  );
}

const mutualLine = (n: number) => (n ? `${n} mutual ${n === 1 ? 'friend' : 'friends'}` : undefined);

type PersonRowProps = { person: Person; relation: Relation; line?: string; children: ReactNode };

/** A person: avatar, name and a quiet line, opening their page; their actions on the right (under it at large text sizes). */
function PersonRow({ person, relation, line, children }: PersonRowProps) {
  const open = useOpen();
  const stacked = useStackedRows();
  return (
    <View style={stacked ? s.rowStacked : s.row}>
      <Press
        onPress={() => open(person, relation)}
        accessibilityLabel={line ? `${person.username}, ${line}` : person.username}
        accessibilityHint="Opens their page"
        style={s.who}
      >
        <Avatar user={person} size={40} />
        <View style={s.shrink}>
          <Text style={s.bold}>{person.username}</Text>
          {line && <Text variant="subhead" color="textMuted">{line}</Text>}
        </View>
      </Press>
      <View style={[s.actions, stacked && s.actionsStacked]}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  // The title's glyph tops stand as far under the status bar as Home's wordmark does; the last row clears the fade.
  content: { paddingTop: space.m, paddingBottom: FADE + space.s },
  pad: { paddingHorizontal: space.side },
  title: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, marginTop: space.m, marginBottom: space.xs,
    paddingHorizontal: space.l, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: type.body.fontSize, paddingVertical: space.s },
  error: { marginTop: space.m },
  empty: { gap: space.m, marginTop: space.xl },
  who: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s },
  shrink: { flexShrink: 1 },
  bold: { fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionsStacked: { paddingLeft: 40 + space.m },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.m },
  glow: { position: 'absolute' },
  // Not clipped: a scroll view that cuts at its edge draws a hard line through the posters' soft shadows.
  shelfView: { overflow: 'visible' },
  shelf: { gap: GAP, paddingHorizontal: space.side, paddingBottom: space.l },
  tag: { position: 'absolute', top: space.s, left: space.s },
  credits: { position: 'absolute', left: space.m, right: space.m, bottom: space.m, gap: space.xs },
  castName: { fontSize: 26 },
  // Clips over days.
  billing: { gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 60 },
  rowStacked: { paddingBottom: space.s },
  bar: { paddingHorizontal: space.side, paddingVertical: space.s },
  fade: { position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE },
});
