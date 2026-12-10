// Pieces shared by the Friends tab, a friend's page, Profile, Privacy and Terms.
import { Stack, useIsFocused, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Alert, Linking, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { Caps, Poster, Shade, Streak, StyleTag } from '@/components/film';
import { BigWords, Press, Text } from '@/components/ui';
import { useReels, useStore, type Relation, type Store } from '@/data/store';
import type { Reel, User } from '@/data/types';
import { success } from '@/lib/feedback';
import { isoDate } from '@/lib/rules';
import { radius, space, type, useTheme } from '@/theme';

/** True at the accessibility text sizes, where rows stack their controls under the label instead of squeezing it. */
export const useStackedRows = () => useWindowDimensions().fontScale >= 1.5;

/** Where an invite sends people: the App Store page, or another link (a public TestFlight one) set at build time. */
export const INVITE_URL = process.env.EXPO_PUBLIC_INVITE_URL || 'https://apps.apple.com/app/id6842667731';
export const invite = (username: string) =>
  `get on rushes. every night it turns your day's photos and videos into a short reel, and your friends see it. add me: ${username}\n${INVITE_URL}`;

type Found = NonNullable<Awaited<ReturnType<Store['searchUsers']>>>[number];
const SEARCH_WAIT = 200; // ms after the last key before the server is asked

/**
 * People whose username has `q` in it, asked once typing pauses. The last answer and the words it was for: it stays up
 * while the next words are asked, so a list never blanks. `list` is null when the search failed.
 */
export function useSearch(q: string) {
  const { searchUsers } = useStore();
  const [found, setFound] = useState<{ q: string; list: Found[] | null } | null>(null);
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
  return found;
}

/** The search box: a pill with a magnifying glass. The caret is the orange dot. */
export function SearchField({ value, onChangeText, style }: { value: string; onChangeText: (t: string) => void; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[s.search, { backgroundColor: colors.surface, borderColor: colors.line }, style]}>
      <SymbolView name="magnifyingglass" size={16} weight="medium" tintColor={colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder="Search by username"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        selectionColor={colors.accent}
        maxLength={20} // as long as a username can be
        accessibilityLabel="Search people by username"
        style={[s.searchInput, { color: colors.text }]}
      />
    </View>
  );
}

/** How someone stands with you now: the store's lists first (they change the moment you tap), else what the server said. */
export function useRelation() {
  const { friends, sent, requests, loaded } = useStore();
  return (id: string, said: Relation = 'none'): Relation =>
    friends.some((f) => f.id === id) ? 'friend'
    : sent.includes(id) ? 'requested'
    : requests.some((r) => r.id === id) ? 'incoming'
    // Once loaded, `sent` has every request you sent: one the server's answer still had was taken back since.
    : said === 'requested' && loaded ? 'none'
    : said;
}

/** Asks before taking back a friend request you sent (a tap on Requested here, in search and on their page). */
export function cancelRequest(username: string, cancel: () => void) {
  Alert.alert(`Cancel your request to ${username}?`, undefined, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Cancel request', style: 'destructive', onPress: cancel },
  ]);
}

/** Friends' comments on your reels since you last looked (seeComments), newest first, with their reel. */
export function useNewComments() {
  const { me, commentsSeenAt } = useStore();
  return useReels(true)
    .filter((r) => r.userId === me.id)
    .flatMap((r) => r.comments.filter((c) => c.userId !== me.id && c.at > commentsSeenAt).map((comment) => ({ reel: r, comment })))
    .sort((a, b) => b.comment.at - a.comment.at);
}

/** What you can do about someone: Add or Accept, or take back a request; once friends, that as words, not a dead button. */
export function RelationAction({ person, said }: { person: Pick<User, 'id' | 'username'>; said?: Relation }) {
  const { sendRequest, acceptRequest, removeFriend } = useStore();
  const relation = useRelation()(person.id, said);
  if (relation === 'none') {
    return <Chip title="Add" accessibilityLabel={`Add ${person.username} as a friend`} onPress={() => sendRequest(person.id)} />;
  }
  if (relation === 'incoming') {
    return (
      <Chip
        title="Accept"
        haptic={false}
        accessibilityLabel={`Accept ${person.username}'s friend request`}
        onPress={() => {
          success();
          acceptRequest(person.id);
        }}
      />
    );
  }
  if (relation === 'friend') return <Status label={`${person.username} is your friend`}>Friends</Status>;
  // Quiet words that can still be tapped: a request sent by mistake can be taken back.
  return (
    <Press
      onPress={() => cancelRequest(person.username, () => removeFriend(person.id))}
      hitSlop={4}
      accessibilityLabel={`Friend request sent to ${person.username}`}
      accessibilityHint="Asks to cancel it"
    >
      <Status label={`Friend request sent to ${person.username}`}>Requested</Status>
    </Press>
  );
}

/** A row's finished state (Requested, Friends, Nudged): quiet words where its button was, readable, not faded. */
export function Status({ children, label }: { children: string; label: string }) {
  return (
    <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.4} accessibilityLabel={label} style={s.status}>
      {children}
    </Text>
  );
}

// A heading grows as iOS's own 22 pt Title 2 does (58 pt at the largest size), so it stays bigger than the body text
// under it (53 pt there). The display cap is for big words on screens that cannot scroll; these screens scroll.
const HEADING_SCALE = 58 / 22;

/** A section heading: the display face, lowercase, with a quiet count after it when there is one (5, "2 of 7"). */
export function Heading({ children, count }: { children: string; count?: number | string }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={count === undefined ? children : `${children}, ${count}`} style={s.heading}>
      <Text variant="displaySmall" maxFontSizeMultiplier={HEADING_SCALE} style={s.headingText}>{children}</Text>
      {count !== undefined && <Text variant="displaySmall" color="textMuted" maxFontSizeMultiplier={HEADING_SCALE} style={s.headingText}>{count}</Text>}
    </View>
  );
}

type ChipProps = { title: string; onPress: () => void; disabled?: boolean; haptic?: boolean; accessibilityLabel: string };

/**
 * Small pill for row actions (Add, Accept, Nudge, Unblock), the same everywhere: an orange outline and orange words, so
 * it reads as something to tap (4.8:1 on cream). 36 pt plus hitSlop makes a 44 pt target. A finished state is <Status>.
 */
export function Chip({ title, onPress, disabled, haptic, accessibilityLabel }: ChipProps) {
  const { colors } = useTheme();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      haptic={haptic}
      hitSlop={4}
      accessibilityLabel={accessibilityLabel}
      style={[s.chip, { borderColor: colors.accentText }]}
    >
      <Text variant="subhead" color="accentText" maxFontSizeMultiplier={1.4} style={s.semibold}>{title}</Text>
    </Press>
  );
}

/** The small mark of a house player (an account RUSHES runs so the board is never empty): two masks, a character. */
export function HouseMark({ size = 17 }: { size?: number }) {
  const { colors } = useTheme();
  return <SymbolView name="theatermasks.fill" size={size} tintColor={colors.textMuted} accessibilityLabel="House player" />;
}

/**
 * A name in the display face, then the streak (a plain number of days) and the lifetime points from the closed contest
 * days. A house player says so, with its mark, where the streak would be.
 */
export function NameAndStreak({ name, streak, points = 0, house = false }: { name: string; streak: number; points?: number; house?: boolean }) {
  const days = `${streak} ${streak === 1 ? 'day' : 'days'}`;
  const total = `${points.toLocaleString('en-US')} ${points === 1 ? 'point' : 'points'}`;
  const said = [name, house ? 'house player' : streak ? `${days} in a row` : null, total].filter(Boolean).join(', ');
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={said} style={s.name}>
      <View style={s.nameRow}>
        <Text variant="displayMedium" numberOfLines={1} adjustsFontSizeToFit style={s.shrink}>{name}</Text>
        {house && <HouseMark size={22} />}
      </View>
      <View style={s.tally}>
        {house ? <Caps size={22} color="textMuted">House player</Caps>
          : streak > 0 ? <Streak days={streak} size={22} />
          : <Text variant="subhead" color="textMuted">no streak yet.</Text>}
        <Caps size={22}>{total}</Caps>
      </View>
    </View>
  );
}

/**
 * The store's last failure in plain words and a way to put it away; Try again (reloads everything) only when the words
 * say a retry can help. VoiceOver hears it on the screen in front. Nothing when all is well.
 */
export function ErrorLine({ style }: { style?: StyleProp<ViewStyle> }) {
  const { error, clearError, refresh } = useStore();
  const { colors } = useTheme();
  const focused = useIsFocused();
  useEffect(() => {
    if (error && focused) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);
  if (!error) return null;
  // ponytail: read from the words (the store's offline and server lines say "Try again"; "Try another", a limit, don't).
  // A flag from the store's load paths if a message ever needs Try again without saying it.
  const retry = /try again/i.test(error);
  return (
    <View style={[s.error, { backgroundColor: colors.surface }, style]}>
      <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>
      {retry && (
        <Chip
          title="Try again"
          accessibilityLabel="Try again"
          onPress={() => {
            clearError();
            refresh();
          }}
        />
      )}
      <Press onPress={clearError} accessibilityLabel="Dismiss" style={s.dismiss}>
        <SymbolView name="xmark" size={14} weight="semibold" tintColor={colors.textMuted} />
      </Press>
    </View>
  );
}

/** A reel's day as people say it: today, yesterday, or "Mon 30 Nov". */
export function dayLabel(day: string): string {
  const now = new Date();
  if (day === isoDate(now)) return 'today';
  if (day === isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'yesterday';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const GAP = space.m;

/**
 * Split a list into the rows of a poster wall: the first item alone at the top, then rows of two, then rows of
 * three, sized so that no row is left short. (Two items are one row of two.)
 */
function billed<T>(items: T[]): T[][] {
  const n = items.length;
  const rest = n - 1;
  const twos = (3 - (rest % 3)) % 3; // rows of two needed before the rest divides by three
  const sizes = n < 3 ? [n] : [1, ...Array<number>(twos).fill(2), ...Array<number>((rest - twos * 2) / 3).fill(3)];
  let at = 0;
  return sizes.filter(Boolean).map((size) => items.slice(at, (at += size)));
}
if (__DEV__) {
  for (let n = 0; n < 40; n++) {
    const rows = billed(Array.from({ length: n }, (_, i) => i));
    console.assert(rows.flat().length === n && rows.every((r, i) => r.length >= 1 && r.length <= 3 && (i === 0 || r.length > 1)), `billed(${n})`);
  }
}

/**
 * Reels as a wall of posters, newest first: the newest on its own at the top, the next ones two to a row, older ones
 * three, and the last row is always full. A poster opens its reel. No glow: it belongs to the welcome, style and making
 * pages, not lists.
 */
export function ReelsWall({ reels }: { reels: Reel[] }) {
  const { width } = useWindowDimensions();
  const inner = width - space.side * 2;
  return (
    <View style={s.wall}>
      {billed(reels).map((row, i) => {
        const top = row.length === 1;
        const w = top ? Math.round(inner * 0.62) : (inner - GAP * (row.length - 1)) / row.length;
        return (
          <View key={i} style={s.wallRow}>
            {row.map((r) => (
              <ReelPoster key={r.id} reel={r} width={w} top={top} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

function ReelPoster({ reel, width, top }: { reel: Reel; width: number; top: boolean }) {
  const router = useRouter();
  const g = useStore().genre(reel.style);
  const date = dayLabel(reel.day);
  // A reel nobody else can see yet says so: only its author gets it before it is posted.
  const when = reel.postedAt ? date : `${date} · only you`;
  return (
    <Press
      onPress={() => router.push({ pathname: '/reel/[id]', params: { id: reel.id } })}
      accessibilityLabel={`${g.name} reel, ${when}`}
      accessibilityHint="Plays the reel"
    >
      <Poster source={reel.posterUrl} tilt={top ? -1.5 : 0} still style={{ width }}>
        <Shade />
        {/* The top poster's title already names its style, so it carries no tag. */}
        {!top && <StyleTag id={reel.style} style={s.tag} />}
        <View style={s.credits}>
          {top && <BigWords words={`${g.name}.`.split(' ')} size={Math.round(width * 0.15)} dot={g.color} />}
          <Caps size={top ? 20 : 15} color="bulb">{when}</Caps>
        </View>
      </Poster>
    </Press>
  );
}

/**
 * A text from docs/legal as the app shows it, under a header with Back (onboarding opens it too). Blocks are split by
 * blank lines: "# " is the big words, "## " a heading, "> " the draft note, lines starting "- " a list (each line its
 * own bullet, wrapping under its words, not under the dot); the rest are paragraphs. An email address opens Mail.
 */
export function Legal({ title, text }: { title: string; text: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.legal}>
      <Stack.Screen options={{ headerShown: true, title }} />
      {text
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) =>
          block.startsWith('# ') ? (
            <BigWords key={i} words={block.slice(2).split(' ')} variant="displayMedium" style={s.legalTitle} />
          ) : block.startsWith('## ') ? (
            <Heading key={i}>{block.slice(3)}</Heading>
          ) : block.startsWith('> ') ? (
            <Text key={i} color="accentText" style={[s.p, s.semibold]}>{block.slice(2)}</Text>
          ) : block.startsWith('- ') ? (
            <View key={i} style={s.p}>
              {block.split('\n').map((line, j) => (
                <View key={j} style={s.bullet}>
                  <Text accessibilityElementsHidden>•</Text>
                  <Text style={s.grow}>{withMail(line.replace(/^- /, ''))}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text key={i} style={s.p}>{withMail(block)}</Text>
          ),
        )}
    </ScrollView>
  );
}

const EMAIL = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/; // ends on a letter, so a sentence's full stop stays out

/** A paragraph's words with each email address as a link that opens Mail. */
function withMail(text: string) {
  return text.split(EMAIL).map((part, i) =>
    i % 2 ? (
      <Text key={i} color="accentText" accessibilityRole="link" accessibilityHint="Opens Mail" onPress={() => Linking.openURL(`mailto:${part}`)} style={s.mail}>
        {part}
      </Text>
    ) : (
      part
    ),
  );
}

const s = StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.s, marginTop: space.xl, marginBottom: space.m },
  headingText: { fontSize: 22 },
  semibold: { fontWeight: '600' },
  chip: {
    minHeight: 36, minWidth: 44, borderRadius: radius.pill, borderWidth: 1.5, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center',
  },
  status: { paddingHorizontal: space.l, paddingVertical: space.s },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, marginTop: space.m, marginBottom: space.xs,
    paddingHorizontal: space.l, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: type.body.fontSize, paddingVertical: space.s },
  name: { alignItems: 'flex-start', gap: space.s, paddingTop: space.l },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, maxWidth: '100%' },
  shrink: { flexShrink: 1 },
  tally: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.l, rowGap: space.s },
  error: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, borderRadius: radius.card, paddingLeft: space.l, paddingVertical: space.s },
  errorText: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  wall: { gap: GAP },
  wallRow: { flexDirection: 'row', justifyContent: 'center', gap: GAP },
  tag: { position: 'absolute', top: space.s, left: space.s },
  credits: { position: 'absolute', left: space.s, right: space.s, bottom: space.s, gap: space.xs },
  legal: { paddingHorizontal: space.side, paddingTop: space.l, paddingBottom: space.xxl },
  legalTitle: { marginBottom: space.s },
  p: { marginTop: space.m },
  bullet: { flexDirection: 'row', gap: space.s },
  grow: { flex: 1 },
  mail: { textDecorationLine: 'underline' },
});
