import { LinearGradient } from 'expo-linear-gradient';
import { router, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Header } from '@/components/chrome';
import { Grain, Poster } from '@/components/film';
import {
  Chip, ErrorLine, Heading, INVITE_URL, invite, RelationAction, SearchField, Status, useNewComments, useRelation, useSearch, useStackedRows,
} from '@/components/friends/pieces';
import { PullMascot, usePull } from '@/components/Pull';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { useReels, useStore, type Relation } from '@/data/store';
import type { User } from '@/data/types';
import { success } from '@/lib/feedback';
import { dark, space, useTheme } from '@/theme';

type Person = Pick<User, 'id' | 'username' | 'color'>;

/** Someone the app has not loaded yet: a warm grey circle, which the ink letter reads on in both modes. */
const NO_COLOUR = dark.textMuted;

/** For a friend who gets no pushes: the same nudge from your share sheet, with the link in case they lost the app. */
const nudge = (username: string) => `hey ${username}, film a bit of your day? it goes in your reel tonight at 9.\n${INVITE_URL}`;

const GAP = space.m;
const FADE = space.xxl;
const NEWS_MAX = 5; // rows of new comments; the heading counts them all
const AVATAR = 40; // a row's picture, and how far stacked actions are indented to clear it

export default function Friends() {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const { me, user, error, loaded, genres, friends, requests, suggestions, acceptRequest, ignoreRequest, nudge: push, refresh, seeComments } =
    useStore();
  const pulling = usePull(refresh);
  const safe = useSafeAreaInsets();
  const reels = useReels();
  const relationOf = useRelation();
  const news = useNewComments();
  const [query, setQuery] = useState('');
  const q = query.trim();
  const found = useSearch(q);
  const [nudged, setNudged] = useState<Record<string, true>>({}); // friends nudged from here
  const unNudge = (id: string) => setNudged(({ [id]: _, ...rest }) => rest);
  // A push to them; one who gets no pushes (notifications off, an older app) gets the message from your share sheet,
  // and stays un-nudged if that sheet is closed without sending.
  const nudgeFriend = async (u: Person) => {
    setNudged((n) => ({ ...n, [u.id]: true }));
    const sent = await push(u.id);
    if (sent === null) return unNudge(u.id);
    if (sent === 0 && (await Share.share({ message: nudge(u.username) }).catch(() => null))?.action !== Share.sharedAction) unNudge(u.id);
  };

  const loading = !loaded && !error;
  const filming = friends.filter((f) => f.clipsToday > 0);
  const notYet = friends.filter((f) => f.clipsToday === 0);
  const nobody = !loading && !error && !friends.length && !requests.length;
  const covers = genres.filter((g) => g.poster); // a friend with no reel yet borrows a style's poster

  // Two and a half posters across, so the shelf plainly goes on; a little smaller on a short phone, to fit above the button.
  const posterW = Math.round(Math.min((width - space.side - GAP * 2) / 2.5, height * 0.18));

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
          <Header
            label="Friends"
            right={
              <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
                <Avatar user={user(me.id) ?? { id: me.id, username: me.username, color: NO_COLOUR }} size={36} />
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
                {nobody && (
                  <View style={s.empty}>
                    <Text variant="title" accessibilityRole="header">No Friends Yet</Text>
                    <Text color="textMuted">
                      {suggestions.length
                        ? 'Add people you may know, just below, search for a username above, or invite a few friends.'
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

                {filming.length > 0 && <Heading count={filming.length}>filming today</Heading>}
              </>
            )}
          </View>

          {!q && filming.length > 0 && (
            <View>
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
                  const streak = u.streak ? `${u.streak} ${u.streak === 1 ? 'day' : 'days'} in a row` : '';
                  return (
                    <ShelfPoster key={u.id} person={u} label={`${u.username}, ${clips} today${streak ? `, ${streak}` : ''}`}>
                      <Poster source={reel?.posterUrl ?? covers[i % covers.length]?.poster} shade tilt={i % 2 ? 1 : -1} still style={{ width: posterW }}>
                        <View style={s.credits}>
                          <Text variant="title" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>
                            {u.username}
                          </Text>
                          <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>{clips}</Text>
                          {!!streak && (
                            <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>{streak}</Text>
                          )}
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
              {notYet.map((u, i) => (
                <PersonRow
                  key={u.id}
                  person={u}
                  relation="friend"
                  line={u.streak ? `${u.streak} ${u.streak === 1 ? 'day' : 'days'} in a row` : 'No clips yet today'}
                  divided={i > 0}
                >
                  {nudged[u.id] ? (
                    <Status label={`${u.username} was nudged`}>Nudged</Status>
                  ) : (
                    <Chip title="Nudge" accessibilityLabel={`Nudge ${u.username}`} onPress={() => nudgeFriend(u)} />
                  )}
                </PersonRow>
              ))}

              {suggestions.length > 0 && <Heading count={suggestions.length}>people you may know</Heading>}
              {suggestions.map((p, i) => (
                <PersonRow key={p.id} person={p} relation={relationOf(p.id)} line={mutualLine(p.mutuals)} divided={i > 0}>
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

type PersonRowProps = {
  person: Person; relation: Relation; line?: string; onPress?: () => void; hint?: string;
  divided?: boolean; // a hairline above: every row of a list but its first
  children?: ReactNode;
};

/**
 * A person: avatar, name and a quiet line (two lines at most), opening their page unless `onPress` says otherwise;
 * their actions on the right (under it at large text sizes).
 */
function PersonRow({ person, relation, line, onPress, hint = 'Opens their page', divided, children }: PersonRowProps) {
  const { colors } = useTheme();
  const open = useOpen();
  const stacked = useStackedRows();
  return (
    <View style={[stacked ? s.rowStacked : s.row, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
      <Press
        onPress={onPress ?? (() => open(person, relation))}
        accessibilityLabel={line ? `${person.username}, ${line}` : person.username}
        accessibilityHint={hint}
        style={s.who}
      >
        <Avatar user={person} size={AVATAR} />
        <View style={s.shrink}>
          <Text style={s.bold}>{person.username}</Text>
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
  bold: { fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionsStacked: { paddingLeft: AVATAR + space.m },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -space.m },
  // Not clipped: a scroll view that cuts at its edge draws a hard line through the posters' soft shadows.
  shelfView: { overflow: 'visible' },
  shelf: { gap: GAP, paddingHorizontal: space.side, paddingBottom: space.l },
  credits: { position: 'absolute', left: space.m, right: space.m, bottom: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 60 },
  rowStacked: { paddingBottom: space.s },
  bar: { paddingHorizontal: space.side, paddingVertical: space.s },
  fade: { position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE },
});
