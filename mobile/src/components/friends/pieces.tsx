// Pieces shared by the Friends tab, a friend's page, Profile, Privacy and Terms.
import { Stack, useIsFocused, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Alert, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type HostInstance, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Badges, saidBadges } from '@/components/badges';
import { Poster, Shade } from '@/components/film';
import { SymbolView } from '@/components/Symbol';
import { Avatar, Flame, Press, Text } from '@/components/ui';
import type { Opened, Rect } from '@/components/board/Viewer';
import { KINDS, type BestShot, type BoardRow, type DayShot, type Trophies } from '@/data/contest';
import { shotsOn, useShotList } from '@/data/shots';
import { usePhoto, useReels, useStore, type Relation, type Store } from '@/data/store';
import type { BadgeId, Reel, User } from '@/data/types';
import { success } from '@/lib/feedback';
import { isoDate } from '@/lib/rules';
import { control, motion, radius, scrim, space, type, useTheme, videoChrome } from '@/theme';

/** True at the accessibility text sizes, where rows stack their controls under the label instead of squeezing it. */
export const useStackedRows = () => useWindowDimensions().fontScale >= 1.5;

/**
 * Where an invite sends people: the App Store page, or another link (a public TestFlight one) set at build time. From
 * Android, rushes.day/get, which sends an Android phone to Google Play and any other to the App Store (site/vercel.json):
 * the friend's phone decides, not the sender's.
 */
export const INVITE_URL =
  process.env.EXPO_PUBLIC_INVITE_URL || (Platform.OS === 'android' ? 'https://rushes.day/get' : 'https://apps.apple.com/app/id6842667731');

/** For a friend who gets no pushes: the same nudge from your share sheet, with the link in case they lost the app. */
export const nudgeText = (username: string) => `hey ${username}, film a bit of your day? it goes in your reel tonight at 9.\n${INVITE_URL}`;
/** The invite, with your code when the server has given one (data/invite.ts): they type it in on Friends after joining. */
export const invite = (username: string, code?: string) =>
  code
    ? `get on rushes. three photos a day, each one scored, and a board to beat me on. join with my code ${code} and we're friends from the start.\n${INVITE_URL}`
    : `get on rushes. three photos a day, each one scored, and a board to beat me on. add me: ${username}\n${INVITE_URL}`;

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

/** The search box: a grey pill with a magnifying glass. The caret is orange. */
export function SearchField({ value, onChangeText, style }: { value: string; onChangeText: (t: string) => void; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[s.search, { backgroundColor: colors.fill }, style]}>
      <SymbolView name="magnifyingglass" size={17} weight="semibold" tintColor={colors.textMuted} />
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
      {/* iOS's field has its own clear button (clearButtonMode); Android's has none. */}
      {Platform.OS === 'android' && !!value && (
        <Press onPress={() => onChangeText('')} accessibilityLabel="Clear search" hitSlop={space.s}>
          <SymbolView name="xmark" size={17} tintColor={colors.textMuted} />
        </Press>
      )}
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

// A heading grows as iOS's own 28 pt Title 1 does (58 pt at the largest size), so it stays bigger than the body text under it.
const HEADING_SCALE = 58 / type.heading.fontSize;

// Small words stay lowercase in a title unless they come first. The rest of each word is left as written ("AI").
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'the', 'to', 'with']);
const titleCase = (words: string) => words.replace(/\S+/g, (w, at: number) => (at > 0 && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));

/** A section heading in Title Case ("new on your reels" reads "New on Your Reels"), with a quiet count after it when there is one (5, "2 of 7"). */
export function Heading({ children, count }: { children: string; count?: number | string }) {
  const title = titleCase(children);
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={count === undefined ? title : `${title}, ${count}`} style={s.heading}>
      <Text variant="heading" maxFontSizeMultiplier={HEADING_SCALE}>{title}</Text>
      {count !== undefined && <Text variant="heading" color="textMuted" maxFontSizeMultiplier={HEADING_SCALE}>{count}</Text>}
    </View>
  );
}

type ChipProps = { title: string; onPress: () => void; disabled?: boolean; haptic?: boolean; accessibilityLabel: string; after?: ReactNode };

/**
 * Small pill for row actions (Add, Accept, Nudge, Unblock), the same everywhere: a grey pill with ink words. 36 pt plus
 * hitSlop makes a 44 pt target. A finished state is <Status>.
 */
export function Chip({ title, onPress, disabled, haptic, accessibilityLabel, after }: ChipProps) {
  const { colors } = useTheme();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      haptic={haptic}
      hitSlop={4}
      accessibilityLabel={accessibilityLabel}
      style={[s.chip, { backgroundColor: colors.fill }]}
    >
      <Text variant="button" maxFontSizeMultiplier={1.4} style={s.chipText}>{title}</Text>
      {after}
    </Press>
  );
}

const BIG = 320; // a picture shown big, at most: they are kept 512 px wide, and wider than this they go soft
const BIG_IN = ZoomIn.duration(motion.screenMs).easing(motion.ease);

/**
 * Someone's picture at the top of their page: a tap shows it big over the dimmed page, and a tap anywhere or a swipe
 * down puts it back. With no picture (only their letter) it is not a button.
 */
export function BigPhoto({ user, children }: { user: Pick<User, 'id' | 'username' | 'color'>; children: ReactNode }) {
  const has = !!usePhoto(user.id);
  const [open, setOpen] = useState(false);
  const { width } = useWindowDimensions();
  const { isDark } = useTheme();
  const reduced = useReducedMotion();
  const close = () => setOpen(false);
  const pan = usePanGesture({
    onDeactivate: (e) => {
      if (!e.canceled && e.translationY > 60) scheduleOnRN(close);
    },
  });
  if (!has) return children;
  return (
    <>
      <Press onPress={() => setOpen(true)} accessibilityLabel={`${user.username}'s picture`} accessibilityHint="Shows it bigger">{children}</Press>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        {/* Android draws a Modal in a window of its own, which the app's gesture root is not in: the swipe needs its own. */}
        <GestureHandlerRootView style={s.fill}>
          <GestureDetector gesture={pan}>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" style={[s.big, { backgroundColor: scrim[isDark ? 'dark' : 'light'] }]}>
              <Animated.View entering={reduced ? undefined : BIG_IN}>
                <Avatar user={user} size={Math.min(width - 2 * space.side, BIG)} />
              </Animated.View>
            </Pressable>
          </GestureDetector>
        </GestureHandlerRootView>
      </Modal>
    </>
  );
}

/** The small mark of a house player (an account RUSHES runs so the board is never empty): two masks, a character. */
export function HouseMark({ size = 17, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <SymbolView name="theatermasks.fill" size={size} weight="semibold" tintColor={color ?? colors.textMuted} accessibilityLabel="House player" />;
}

/**
 * The top of a profile (layout B, 2026-12-10): the picture, the name and where they stand among your friends, and the
 * streak as a number in a flame, all in one row; then points, best photo and wins in a row of three. A house player
 * says so under its name, with its mark beside it, and has no streak or rank.
 */
export function ProfileTop({ photo, user, name, streak, points = 0, house = false, badges, trophies }: {
  photo: ReactNode; user: string; name: string; streak: number; points?: number; house?: boolean; badges?: BadgeId[]; trophies: Trophies | null;
}) {
  const { colors } = useTheme();
  const { me, friends, user: card } = useStore();
  // Where they stand among your friends and you, by points: only for you and your friends, whose points this phone has.
  const circle = [...friends.filter((f) => !f.house).map((f) => ({ id: f.id, points: f.points })), { id: me.id, points: card(me.id)?.points ?? 0 }];
  const known = !house && friends.length > 0 && circle.some((f) => f.id === user);
  const place = 1 + circle.filter((f) => f.id !== user && f.points > points).length;
  const best = trophies?.shots[0]?.score;
  const wins = trophies?.wins ?? 0;
  const days = `${streak} ${streak === 1 ? 'day' : 'days'} in a row`;
  const said = [name + saidBadges(badges), house ? 'house player' : days, known ? `number ${place} of ${circle.length} among friends` : null].filter(Boolean).join(', ');
  const lit = streak > 0;
  return (
    <View style={s.top}>
      <View style={s.topRow}>
        {photo}
        <View accessible accessibilityRole="header" accessibilityLabel={said} style={s.topName}>
          <View style={s.nameRow}>
            <Text variant="title" numberOfLines={1} adjustsFontSizeToFit style={s.shrink}>{name}</Text>
            {house && <HouseMark size={18} />}
            <Badges ids={badges} size={20} />
          </View>
          {house ? (
            <Text variant="subhead" color="textMuted">House player</Text>
          ) : known ? (
            <Text variant="label" color="textMuted">{`#${place} OF ${circle.length} FRIENDS`}</Text>
          ) : null}
        </View>
        {!house && (
          <Flame size={FLAME} lit={lit}>
            {/* A disc in the flame's colour over its round base, so the number sits on solid colour. */}
            <View style={[s.flameDisc, { backgroundColor: lit ? colors.accent : colors.fill }]}>
              <Text variant="displaySmall" maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit color={lit ? 'onAccent' : 'textMuted'} style={s.flameNumber}>
                {streak > 99 ? '99+' : String(streak)}
              </Text>
            </View>
          </Flame>
        )}
      </View>
      <View style={[s.statRow, { borderColor: colors.line }]}>
        <Stat value={points.toLocaleString('en-US')} label={points === 1 ? 'POINT' : 'POINTS'} />
        <View style={[s.statLine, { backgroundColor: colors.line }]} />
        <Stat value={best === undefined ? '–' : best.toLocaleString('en-US')} label="BEST PHOTO" said={best === undefined ? 'no photo yet' : undefined} />
        <View style={[s.statLine, { backgroundColor: colors.line }]} />
        <Stat value={String(wins)} label={wins === 1 ? 'WIN' : 'WINS'} />
      </View>
    </View>
  );
}

const FLAME = 64; // pt

/** A number in the display face with a caps label under it, centred in its third of the row. */
function Stat({ value, label, said }: { value: string; label: string; said?: string }) {
  return (
    <View accessible accessibilityLabel={`${said ?? value} ${label.toLowerCase()}`} style={s.stat}>
      <Text variant="displaySmall" numberOfLines={1} adjustsFontSizeToFit style={s.statNumber}>{value}</Text>
      <Text variant="label" color="textMuted" numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
    </View>
  );
}

/**
 * Best Photos: someone's six best judged photos, best first, three across, each with its score. Nothing while it
 * loads; with none yet, one line on your own page and nothing on anyone else's. A tap opens it big (the Board's
 * viewer), with that day's words and date; swipe up or down for the others.
 */
export function BestPhotos({ trophies, mine, who, onOpen }: {
  trophies: Trophies | null; mine: boolean; who: Pick<BoardRow, 'userId' | 'username' | 'color' | 'house' | 'badges'>; onOpen: (opened: Opened) => void;
}) {
  const list = useShotList();
  if (!trophies || (!trophies.shots.length && !mine)) return null;
  const said = (x: BestShot) => `${KINDS[x.slot]}: ${shotsOn(x.day, list).shots[x.slot].words} · ${dayLabel(x.day)}`;
  const open = (x: BestShot, from: Rect | null) => {
    const shown = trophies.shots.filter((t) => t.uri);
    const rows: BoardRow[] = shown.map((t) => ({
      ...who, position: 0, rank: 0, score: t.score, entryId: t.id, uri: t.uri, line: null, isMe: mine, friendsOnly: false,
    }));
    const i = shown.indexOf(x);
    onOpen({ row: rows[i], rows, labels: shown.map(said), label: said(x), from });
  };
  return (
    <>
      <Heading>best photos</Heading>
      {trophies.shots.length ? (
        <View style={s.trophies}>
          {/* Rows of three equal cells, as Today's Three: a wrapping row of percent-wide squares took its room and drew nothing. */}
          {[0, 3].filter((at) => at < trophies.shots.length).map((at) => (
            <View key={at} style={s.todayRow}>
              {[0, 1, 2].map((i) => {
                const x = trophies.shots[at + i];
                return (
                  <View key={i} style={s.todayCell}>
                    {x && <Trophy shot={x} label={`${said(x)}, ${x.score.toLocaleString('en-US')} points`} onOpen={(from) => open(x, from)} />}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      ) : (
        <Text color="textMuted">Your best photos from the daily three land here.</Text>
      )}
    </>
  );
}

function Trophy({ shot, label, onOpen }: { shot: BestShot; label: string; onOpen: (from: Rect | null) => void }) {
  const { colors } = useTheme();
  const ref = useRef<HostInstance>(null);
  const card = (
    <View ref={ref} style={[s.trophy, { backgroundColor: colors.fill }]}>
      {shot.uri && <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />}
      <Shade height="45%" />
      <Text variant="label" style={[s.trophyScore, { color: videoChrome.text }]}>{shot.score.toLocaleString('en-US')}</Text>
    </View>
  );
  if (!shot.uri) return <View accessible accessibilityRole="image" accessibilityLabel={label}>{card}</View>;
  return (
    <Press accessibilityLabel={label} accessibilityHint="Opens the photo"
      onPress={() => (ref.current ? ref.current.measureInWindow((x, y, w, h) => onOpen({ x, y, w, h })) : onOpen(null))}>
      {card}
    </Press>
  );
}

/**
 * Their three today, one card per shot: the photo (a tap opens it big, out of the card), a crossed eye for one you can't see,
 * or a blank card with the shot's words.
 */
export function TodayShots({ shots, words, onOpen }: { shots: DayShot[]; words: readonly string[]; onOpen: (slot: number, from: Rect | null) => void }) {
  return (
    <>
      <Heading>today's three</Heading>
      <View style={s.todayRow}>
        {shots.map((x, i) => (
          <TodayCard key={i} shot={x} words={words[i]} onOpen={(from) => onOpen(i, from)} />
        ))}
      </View>
    </>
  );
}

function TodayCard({ shot, words, onOpen }: { shot: DayShot; words: string; onOpen: (from: Rect | null) => void }) {
  const { colors } = useTheme();
  const ref = useRef<HostInstance>(null);
  const label = `${words}, ${shot === 'none' ? 'not shot yet' : shot === 'hidden' ? 'shot, not shown to you' : 'shot'}`;
  const card = (
    <View ref={ref} style={[s.today, { backgroundColor: colors.fill }]}>
      {typeof shot === 'object' && shot.uri && <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />}
      {shot === 'hidden' && <SymbolView name="eye.slash.fill" size={18} weight="semibold" tintColor={colors.textMuted} />}
      {shot === 'none' && <Text variant="subhead" color="textMuted" numberOfLines={3} style={s.todayWords}>{words}</Text>}
    </View>
  );
  if (typeof shot !== 'object' || !shot.uri) {
    return <View accessible accessibilityRole="image" accessibilityLabel={label} style={s.todayCell}>{card}</View>;
  }
  return (
    <Press
      accessibilityLabel={label}
      accessibilityHint="Opens the photo"
      style={s.todayCell}
      onPress={() => (ref.current ? ref.current.measureInWindow((x, y, w, h) => onOpen({ x, y, w, h })) : onOpen(null))}
    >
      {card}
    </Press>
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
  console.assert(titleCase('the app made by AI on a day') === 'The App Made by AI on a Day', 'titleCase');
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
        <View style={s.credits}>
          <Text variant={top ? 'title' : 'button'} numberOfLines={top ? 2 : 1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>{g.name}</Text>
          <Text variant={top ? 'subhead' : 'caption'} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>{when}</Text>
        </View>
      </Poster>
    </Press>
  );
}

/**
 * A text from docs/legal as the app shows it, under a header with Back (onboarding opens it too). Blocks are split by
 * blank lines: "# " is the page's title (Title Case, its full stop dropped), "## " a heading, "> " the draft note,
 * lines starting "- " a list (each line its own bullet, wrapping under its words, not under the dot); the rest are
 * paragraphs. An email address opens Mail.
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
            <Text key={i} variant="hero" accessibilityRole="header" style={s.legalTitle}>{titleCase(block.slice(2).replace(/\.$/, ''))}</Text>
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
  fill: { flex: 1 },
  big: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.s, marginTop: space.xl, marginBottom: space.s },
  semibold: { fontWeight: '600' },
  chip: {
    minHeight: control.chip, minWidth: 44, borderRadius: radius.pill, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: space.xs,
  },
  chipText: { fontSize: type.subhead.fontSize, lineHeight: type.subhead.lineHeight },
  status: { paddingHorizontal: space.l, paddingVertical: space.s },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: control.pill, marginTop: space.m, marginBottom: space.xs,
    paddingHorizontal: space.l, borderRadius: radius.pill,
  },
  // Only the size: a line height on a one-line TextInput pushes its words off centre on iOS.
  searchInput: { flex: 1, fontSize: type.body.fontSize, paddingVertical: space.s },
  top: { paddingTop: space.l },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  topName: { flex: 1, gap: space.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, maxWidth: '100%' },
  shrink: { flexShrink: 1 },
  flameDisc: {
    position: 'absolute', top: FLAME * 0.42, width: FLAME * 0.5, height: FLAME * 0.5, borderRadius: FLAME * 0.25,
    alignItems: 'center', justifyContent: 'center',
  },
  flameNumber: { fontSize: 24, lineHeight: 30 },
  statRow: { flexDirection: 'row', marginTop: space.l, paddingVertical: space.m, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: space.xs },
  statLine: { width: StyleSheet.hairlineWidth },
  statNumber: { fontSize: type.heading.fontSize },
  trophies: { gap: space.xs },
  trophy: { aspectRatio: 1, borderRadius: radius.tile, overflow: 'hidden' },
  trophyScore: { position: 'absolute', left: space.s, bottom: space.xs },
  todayRow: { flexDirection: 'row', gap: space.xs },
  todayCell: { flex: 1 },
  today: { aspectRatio: 3 / 4, borderRadius: radius.tile, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  todayWords: { textAlign: 'center', paddingHorizontal: space.s },
  error: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, borderRadius: radius.card, paddingLeft: space.l, paddingVertical: space.s },
  errorText: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  wall: { gap: GAP },
  wallRow: { flexDirection: 'row', justifyContent: 'center', gap: GAP },
  credits: { position: 'absolute', left: space.s, right: space.s, bottom: space.s },
  legal: { paddingHorizontal: space.side, paddingTop: space.l, paddingBottom: space.xxl },
  legalTitle: { marginBottom: space.s },
  p: { marginTop: space.m },
  bullet: { flexDirection: 'row', gap: space.s },
  grow: { flex: 1 },
  mail: { textDecorationLine: 'underline' },
});
