// One page of the Board: the top three as photo cards (first in the middle, larger), the Vote button, everyone else in
// plain rows, and your own row floating over the bottom of the list. Global: everyone who entered today. Before you
// have entered, names and scores show but the photos stay locked.
import { GlassView, isGlassEffectAPIAvailable } from 'expo-glass-effect';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, StyleSheet, View, type HostInstance } from 'react-native';
import Animated from 'react-native-reanimated';

import { Card } from '@/components/chrome';
import { Shade } from '@/components/film';
import { PullMascot, usePull } from '@/components/Pull';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { KINDS, troubleWords, useBoard, type BoardRow, type Slot } from '@/data/contest';
import { success } from '@/lib/feedback';
import { FIXED_MAX_SCALE, OnVideo, radius, shadow, space, useTheme } from '@/theme';
import { ordinal } from './maths';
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
  /** The page's one main button (Vote), under the top three. */
  action: ReactNode;
  onOpen: (row: BoardRow, from: Rect | null, label: string) => void;
};

const THUMB = { width: 40, height: 50 };
const ASPECT = 1.5; // a top-three card's height to its width

export function Standings({ slot, words, width, height, active, stamp, open, action, onOpen }: Props) {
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
        {final && rows[0] && (
          <Text color="textMuted" style={s.said}>{won ? 'You won this one. Take a bow.' : `${rows[0].username} takes it.`}</Text>
        )}
        {locked && open && <LockedLine />}
        {!rows.length && <Text color="textMuted" style={s.said}>{loading ? 'Getting the board…' : board.failed ? troubleWords(board.failed) : 'Nobody yet. Be the first.'}</Text>}
        {rows.length > 0 && <Podium rows={rows.slice(0, 3)} width={width} onOpen={show} />}
        {!!action && <View style={s.action}>{action}</View>}
        {rows.slice(3).map((r, i) => (
          <Fragment key={r.userId}>
            {i > 0 && <View style={[s.hairline, { backgroundColor: colors.line }]} />}
            <Row row={r} onOpen={show} />
          </Fragment>
        ))}
      </Animated.ScrollView>
      <PullMascot {...pulling} top={0} />
      {/* Your own row floats over the list, which scrolls under it. */}
      <View pointerEvents="box-none" onLayout={(e) => setPinned(e.nativeEvent.layout.height)} style={s.pinned}>
        <Floating>{mine ? <Row row={mine} onOpen={show} /> : <NotOn slot={slot} open={open} />}</Floating>
      </View>
    </View>
  );
}

const glassAvailable = isGlassEffectAPIAvailable();

/**
 * Liquid glass in the page's own scheme (Glass.tsx's is tuned dark, for video). With no glass API or with Reduce
 * Transparency on, a surface with a hairline edge, and by day the one shadow. Never fade it with opacity.
 */
function Floating({ children }: { children: ReactNode }) {
  const { colors, isDark } = useTheme();
  const [reduceTransparency, setReduceTransparency] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceTransparencyEnabled().then(setReduceTransparency, () => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduceTransparency);
    return () => sub.remove();
  }, []);
  return glassAvailable && !reduceTransparency ? (
    <GlassView colorScheme={isDark ? 'dark' : 'light'} style={s.float}>
      {children}
    </GlassView>
  ) : (
    <View style={[s.float, s.solid, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadow]}>{children}</View>
  );
}

/** Before you have entered: why the photos are hidden. The page's main button is the way in. */
function LockedLine() {
  const { colors } = useTheme();
  return (
    <View style={s.locked}>
      <SymbolView name="lock.fill" size={15} weight="semibold" tintColor={colors.textMuted} />
      <Text variant="subhead" color="textMuted" style={s.grow}>Photos unlock when you enter one.</Text>
    </View>
  );
}

/** Your floating row when you have nothing on this page. */
function NotOn({ slot, open }: { slot: Slot | null; open: boolean }) {
  const words = !open ? 'No photo from you today.' : slot === null ? "You're not on the board yet." : 'No photo from you for this one yet.';
  return (
    <View style={s.notOn}>
      <Text color="textMuted" style={s.grow}>{words}</Text>
      {open && <Button variant="quiet" title="Enter" accessibilityHint="Enter a photo, on Home" onPress={() => router.navigate('/')} />}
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
const nameOf = (row: BoardRow) => (row.isMe ? 'You' : row.username);
const points = (score: number) => `${score.toLocaleString()} pts`;

function Row({ row, onOpen }: { row: BoardRow; onOpen: Open }) {
  const thumb = useRef<HostInstance>(null);
  return (
    <Press onPress={opener(thumb, row, onOpen)} accessibilityLabel={said(row)} accessibilityHint="Shows the photo" style={s.row}>
      <Text color="textMuted" style={[s.rank, s.digits]}>{row.rank}</Text>
      <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={36} />
      <View style={s.who}>
        <View style={s.nameLine}>
          <Text numberOfLines={1} style={[s.bold, s.shrink]}>{nameOf(row)}</Text>
          {row.house && <HouseMark />}
        </View>
        {!!row.line && <Text variant="caption" color="textMuted" numberOfLines={1}>{row.line}</Text>}
      </View>
      <Text style={[s.bold, s.digits]}>{points(row.score)}</Text>
      <View ref={thumb} collapsable={false}>
        <Thumb id={row.entryId} uri={row.uri} color={row.color} style={THUMB} />
      </View>
    </Press>
  );
}

/** The top three: second, first, third, the first bigger and in the middle. A missing place keeps its room. */
function Podium({ rows, width, onOpen }: { rows: BoardRow[]; width: number; onOpen: Open }) {
  const room = width - 2 * space.side - 2 * space.m;
  const big = Math.round(room * 0.36);
  const small = Math.floor((room - big) / 2);
  const order = [rows[1], rows[0], rows[2]];
  return (
    <View style={s.podium}>
      {order.map((r, i) => {
        const w = i === 1 ? big : small;
        return r ? <Step key={r.userId} row={r} w={w} onOpen={onOpen} /> : <View key={i} style={{ width: w }} />;
      })}
    </View>
  );
}

/** One of the top three: the photo, its place as a plain number, whose and the points over a shade at the foot. */
function Step({ row, w, onOpen }: { row: BoardRow; w: number; onOpen: Open }) {
  const frame = useRef<HostInstance>(null);
  const seen = !!row.entryId && !!row.uri;
  return (
    <Press onPress={opener(frame, row, onOpen)} accessibilityLabel={said(row)} accessibilityHint="Shows the photo">
      <Card style={{ width: w, height: Math.round(w * ASPECT) }}>
        <View ref={frame} collapsable={false} style={s.frame}>
          {/* Dark whatever the mode: the rank and name over it are cream, so a locked card must not be a pale block. */}
          <OnVideo>
            <Thumb id={seen ? row.entryId : null} uri={seen ? row.uri : null} color={row.color} style={StyleSheet.absoluteFill} />
          </OnVideo>
          <Shade from="top" height="35%" />
          <Shade height="45%" />
          <OnVideo>
            <Text variant="displaySmall" style={[s.place, s.digits]}>{row.rank}</Text>
            <View style={s.foot}>
              <View style={s.nameLine}>
                <Text variant="button" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.shrink}>{nameOf(row)}</Text>
                {row.house && <HouseMark />}
              </View>
              <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.digits}>{points(row.score)}</Text>
            </View>
          </OnVideo>
        </View>
      </Card>
    </Press>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingTop: space.l },
  said: { marginBottom: space.l },
  grow: { flex: 1 },
  locked: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginBottom: space.l },
  podium: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: space.m, marginBottom: space.xl },
  frame: { flex: 1, borderRadius: radius.card, overflow: 'hidden' },
  // Nunito's line starts 0.1 em above its digits' tops: from here they stand about space.m in.
  place: { position: 'absolute', top: space.l, left: space.m },
  foot: { position: 'absolute', left: space.m, right: space.m, bottom: space.m },
  action: { marginBottom: space.l },
  hairline: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingVertical: space.s },
  rank: { width: 32 },
  digits: { fontVariant: ['tabular-nums'] },
  who: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  bold: { fontWeight: '600' },
  shrink: { flexShrink: 1 },
  pinned: { position: 'absolute', left: space.s, right: space.s, bottom: space.s },
  float: { borderRadius: radius.card, paddingHorizontal: space.m },
  solid: { borderWidth: StyleSheet.hairlineWidth },
  notOn: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64 },
});
