// One page of the Board: the shot's words (or "overall."), the top three on a podium with their photos, everyone
// else in rows, and your own row pinned to the bottom of the page. Global: everyone who entered today. Before you
// have entered, names and scores show but the photos stay locked. Once the day is final the winner's poster lights
// up like a marquee.
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import { Caps, Poster, Shade } from '@/components/film';
import { Chip } from '@/components/friends/pieces';
import { PullMascot, usePull } from '@/components/Pull';
import { Avatar, BigWords, Press, Text } from '@/components/ui';
import { KINDS, troubleWords, useBoard, type BoardRow, type Slot } from '@/data/contest';
import { success } from '@/lib/feedback';
import { radius, space, useTheme } from '@/theme';
import { around, ordinal } from './maths';
import { HouseMark, Thumb } from './parts';
import type { Rect } from './Viewer';

type Open = (row: BoardRow, from: Rect | null) => void;
type Props = {
  slot: Slot | null; // null: overall
  words: string; // the shot's, today
  width: number;
  height: number;
  /** The page in view: it reloads when it comes into view, when the tab does, and when `stamp` changes. */
  active: boolean;
  stamp: number;
  /** Entries are still taken today. */
  open: boolean;
  onOpen: (row: BoardRow, from: Rect | null, label: string) => void;
};

const TILT = [-2.5, 0, 2.5]; // second, first, third
const THUMB = { width: 40, height: 50 };
const FADE = space.xxl;

export function Standings({ slot, words, width, height, active, stamp, open, onOpen }: Props) {
  const { colors } = useTheme();
  const board = useBoard(slot);
  const pulling = usePull(board.refresh);
  const focused = useIsFocused();
  const [pinned, setPinned] = useState(0);
  const cheered = useRef(false);
  const { rows, mine, locked, final, loading } = board;
  const label = slot === null ? 'their best shot today' : words ? `${KINDS[slot]}: ${words}` : KINDS[slot];
  const show: Open = (row, from) => onOpen(row, from, label);
  const won = final && !!rows[0]?.isMe;

  useEffect(() => {
    if (active && focused) board.refresh();
  }, [active, focused, stamp]);
  // You won: a knock in the hand the first time you see it.
  useEffect(() => {
    if (!won || !active || cheered.current) return;
    cheered.current = true;
    success();
  }, [won, active]);

  return (
    <View style={{ width, height }}>
      <Animated.ScrollView
        onScroll={pulling.onScroll}
        style={pulling.held}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.content, { paddingBottom: pinned + space.xl }]}
      >
        <View style={s.title}>
          <Caps color="textMuted">{slot === null ? 'all three, added up' : KINDS[slot]}</Caps>
          <BigWords words={slot === null ? ['overall.'] : `${words || '…'}.`.split(' ')} variant="displaySmall" />
          {final && rows[0] && (
            <Text color="textMuted">{won ? 'you won this one. take a bow.' : `${rows[0].username} takes it.`}</Text>
          )}
        </View>
        {locked && open && <LockedLine />}
        {!rows.length && <Text color="textMuted" style={s.empty}>{loading ? 'getting the board…' : board.failed ? troubleWords(board.failed) : 'nobody yet. be the first.'}</Text>}
        {rows.length > 0 && <Podium rows={rows.slice(0, 3)} width={width} final={final} onOpen={show} />}
        {rows.slice(3).map((r) => (
          <Row key={r.userId} row={r} onOpen={show} />
        ))}
      </Animated.ScrollView>
      <PullMascot {...pulling} top={0} />
      {/* The rows fade out as they pass under your own. */}
      <View onLayout={(e) => setPinned(e.nativeEvent.layout.height)} style={[s.pinned, { backgroundColor: colors.bg }]}>
        <LinearGradient colors={[`${colors.bg}00`, colors.bg]} pointerEvents="none" style={s.fade} />
        {mine ? <Row row={mine} pinned onOpen={show} /> : <NotOn slot={slot} open={open} />}
      </View>
    </View>
  );
}

/** Before you have entered: why the photos are hidden, and the way in. */
function LockedLine() {
  const { colors } = useTheme();
  return (
    <View style={[s.note, { backgroundColor: colors.surface }]}>
      <SymbolView name="lock.fill" size={16} weight="semibold" tintColor={colors.textMuted} />
      <Text style={s.grow}>photos unlock when you enter one.</Text>
      <Chip title="Enter" accessibilityLabel="Enter a photo, on Home" onPress={() => router.navigate('/')} />
    </View>
  );
}

/** Your pinned row when you have nothing on this page. */
function NotOn({ slot, open }: { slot: Slot | null; open: boolean }) {
  const { colors } = useTheme();
  const words = !open ? 'no photo from you today.' : slot === null ? "you're not on the board yet." : 'no photo from you for this one yet.';
  return (
    <View style={[s.note, s.notOn, { backgroundColor: colors.surface }]}>
      <Text color="textMuted" style={s.grow}>{words}</Text>
      {open && <Chip title="Enter" accessibilityLabel="Enter a photo, on Home" onPress={() => router.navigate('/')} />}
    </View>
  );
}

/** Opens the photo from wherever `ref` is on screen, so the viewer can grow it out of that spot. */
function opener(ref: RefObject<HostInstance | null>, row: BoardRow, onOpen: Open) {
  return () => {
    if (!ref.current) return onOpen(row, null);
    ref.current.measureInWindow((x, y, w, h) => onOpen(row, { x, y, w, h }));
  };
}

const said = (row: BoardRow) =>
  `${ordinal(row.rank)}, ${row.isMe ? 'you' : row.username}${row.house ? ', house player' : ''}, ${row.score} points`;

function Row({ row, pinned = false, onOpen }: { row: BoardRow; pinned?: boolean; onOpen: Open }) {
  const { colors } = useTheme();
  const thumb = useRef<HostInstance>(null);
  return (
    <Press
      onPress={opener(thumb, row, onOpen)}
      accessibilityLabel={said(row)}
      accessibilityHint="Shows the photo"
      style={[s.row, (pinned || row.isMe) && { backgroundColor: colors.surface }, pinned && s.rowPinned]}
    >
      <Text variant="subhead" color="textMuted" style={[s.rank, s.digits]}>{row.rank}</Text>
      <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={36} />
      <View style={s.who}>
        <View style={s.nameLine}>
          <Text numberOfLines={1} style={[s.bold, s.shrink]}>{row.isMe ? 'you' : row.username}</Text>
          {row.house && <HouseMark />}
        </View>
        {!!row.line && <Text variant="caption" color="textMuted" numberOfLines={1}>{row.line}</Text>}
      </View>
      <Text style={[s.bold, s.digits]}>{row.score.toLocaleString()}</Text>
      <View ref={thumb} collapsable={false}>
        <Thumb id={row.entryId} uri={row.uri} color={row.color} style={THUMB} />
      </View>
    </Press>
  );
}

/** The top three: second, first, third, the first bigger and in the middle. A missing place keeps its room. */
function Podium({ rows, width, final, onOpen }: { rows: BoardRow[]; width: number; final: boolean; onOpen: Open }) {
  const big = Math.round(Math.min(width * 0.34, 160));
  const small = Math.round(big * 0.78);
  const order = [rows[1], rows[0], rows[2]];
  return (
    <View style={s.podium}>
      {order.map((r, i) =>
        r ? (
          <Step key={r.userId} row={r} w={i === 1 ? big : small} tilt={TILT[i]} winner={i === 1 && final} onOpen={onOpen} />
        ) : (
          <View key={i} style={{ width: small }} />
        ),
      )}
    </View>
  );
}

function Step({ row, w, tilt, winner, onOpen }: { row: BoardRow; w: number; tilt: number; winner: boolean; onOpen: Open }) {
  const frame = useRef<HostInstance>(null);
  const h = Math.round(w * 1.25);
  const seen = !!row.entryId && !!row.uri;
  return (
    <Press onPress={opener(frame, row, onOpen)} accessibilityLabel={said(row)} accessibilityHint="Shows the photo" style={[s.step, { width: w }]}>
      <View ref={frame} collapsable={false} style={{ width: w, height: h }}>
        {winner && <Bulbs w={w} h={h} />}
        <Poster
          source={seen ? { uri: row.uri!, cacheKey: `entry-${row.entryId}` } : null}
          tilt={tilt}
          still={!winner}
          style={{ width: w, aspectRatio: 4 / 5 }}
        >
          {!seen && <Thumb id={null} uri={null} color={row.color} style={StyleSheet.absoluteFill} />}
          <Shade height="40%" />
          <Caps size={Math.round(w * 0.2)} style={s.place}>{ordinal(row.rank)}</Caps>
        </Poster>
      </View>
      <View style={s.stepName}>
        <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={20} />
        <Text variant="subhead" numberOfLines={1} style={[s.bold, s.shrink]}>{row.isMe ? 'you' : row.username}</Text>
        {row.house && <HouseMark />}
      </View>
      <Text variant="caption" color="textMuted" style={s.digits}>{`${row.score.toLocaleString()} pts`}</Text>
    </Press>
  );
}

// ---------- the winner's marquee ----------

const BULBS = 18;
const BULB = 7;
const PAD = 9; // how far out from the poster the bulbs stand

/** Bulbs round the winner's poster, chasing in threes as a cinema marquee does. Lit and still with Reduce Motion. */
function Bulbs({ w, h }: { w: number; h: number }) {
  const reduced = useReducedMotion();
  const chase = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    chase.set(withRepeat(withTiming(3, { duration: 900, easing: Easing.linear }), -1));
    return () => chase.set(0); // setting a value stops its loop
  }, [reduced]);
  const spots = around(w + 2 * PAD, h + 2 * PAD, BULBS);
  return (
    <View pointerEvents="none" style={[s.bulbs, { left: -PAD, top: -PAD, width: w + 2 * PAD, height: h + 2 * PAD }]}>
      {spots.map((p, i) => (
        <Bulb key={i} i={i} x={p.x} y={p.y} chase={chase} still={reduced} />
      ))}
    </View>
  );
}

function Bulb({ i, x, y, chase, still }: { i: number; x: number; y: number; chase: SharedValue<number>; still: boolean }) {
  const { colors } = useTheme();
  const glow = useAnimatedStyle(() => ({ opacity: still || Math.floor(chase.get()) % 3 === i % 3 ? 1 : 0.3 }));
  return <Animated.View style={[s.bulb, { left: x - BULB / 2, top: y - BULB / 2, backgroundColor: colors.bulb, shadowColor: colors.bulb }, glow]} />;
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingTop: space.l },
  title: { gap: space.xs, marginBottom: space.l },
  empty: { marginTop: space.xl },
  grow: { flex: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.m, borderRadius: radius.card, paddingLeft: space.l, paddingRight: space.s, minHeight: 56, marginBottom: space.l },
  notOn: { marginBottom: 0 },
  podium: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: space.l, marginTop: space.l, marginBottom: space.xl },
  step: { alignItems: 'center', gap: space.xs },
  stepName: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%', marginTop: space.s },
  place: { position: 'absolute', left: space.s, bottom: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingVertical: space.s, paddingHorizontal: space.s, marginHorizontal: -space.s, borderRadius: radius.card },
  rowPinned: { marginHorizontal: 0 },
  rank: { width: 28, textAlign: 'right' },
  digits: { fontVariant: ['tabular-nums'] },
  who: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  bold: { fontWeight: '600' },
  shrink: { flexShrink: 1 },
  pinned: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.side, paddingBottom: space.s },
  fade: { position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE },
  bulbs: { position: 'absolute' },
  bulb: { position: 'absolute', width: BULB, height: BULB, borderRadius: BULB / 2, shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
});
