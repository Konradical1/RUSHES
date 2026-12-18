// One page of the Board: the top three as photo cards (first in the middle, larger), then everyone else in plain rows,
// right under them. Your own place is marked where it is: an orange ring on your card, or an orange wash on your row
// (the Board tab's jump button scrolls to it). Global: everyone who entered today. Before you have entered, names and
// scores show but the photos stay locked.
import { useIsFocused } from 'expo-router';
import { Fragment, useEffect, useRef, type RefObject } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';

import { Badges, saidBadges } from '@/components/badges';
import { Card } from '@/components/chrome';
import { Shade } from '@/components/film';
import { Avatar, Press, Text } from '@/components/ui';
import { KINDS, troubleWords, type BoardRow, type Slot, type useBoard } from '@/data/contest';
import { success } from '@/lib/feedback';
import { FIXED_MAX_SCALE, OnVideo, radius, space, useTheme } from '@/theme';
import { ordinal } from './maths';
import { HouseMark, Thumb } from './parts';
import type { Rect } from './Viewer';

type Board = ReturnType<typeof useBoard>;
type Open = (row: BoardRow, from: Rect | null) => void;
type Props = {
  slot: Slot | null; // null: overall
  words: string; // the shot's, today
  width: number;
  board: Board; // useBoard(slot), held by the Board tab
  /** The page in view: it reloads when it comes into view, when the tab does, and when `stamp` changes. */
  active: boolean;
  stamp: number;
  /** Entries are still taken today. */
  open: boolean;
  /** Where your row sits on this page, from its top (or null: not in the rows below the top three). */
  onMine: (y: number | null) => void;
  onOpen: (row: BoardRow, from: Rect | null, label: string) => void;
};

const THUMB = { width: 40, height: 50 };
const ASPECT = 1.5; // a top-three card's height to its width

export function Standings({ slot, words, width, board, active, stamp, onMine, onOpen }: Props) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const cheered = useRef(false);
  const { rows, final, loading } = board;
  const show: Open = (row, from) => onOpen(row, from, labelOf(slot, words));
  const won = final && !!rows[0]?.isMe;
  const meAt = rows.findIndex((r) => r.isMe);
  useEffect(() => {
    if (meAt < 3) onMine(null); // in the top three, or not on it: nothing to jump to below the podium
  }, [meAt]);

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
    <View style={[s.content, { width }]}>
      {final && rows[0] && (
        <Text color="textMuted" style={s.said}>{won ? 'You won this one. Take a bow.' : `${rows[0].username} takes it.`}</Text>
      )}
      {!rows.length && <Text color="textMuted" style={s.said}>{loading ? 'Getting the board…' : board.failed ? troubleWords(board.failed) : 'Nobody yet. Be the first.'}</Text>}
      {rows.length > 0 && <Podium rows={rows.slice(0, 3)} width={width} onOpen={show} />}
      {rows.slice(3).map((r, i) => (
        <Fragment key={r.userId}>
          {/* No line against your row's wash. */}
          {i > 0 && !r.isMe && !rows[i + 2]?.isMe && <View style={[s.hairline, { backgroundColor: colors.line }]} />}
          {r.isMe ? (
            <View onLayout={(e) => onMine(e.nativeEvent.layout.y)} style={[s.mine, { backgroundColor: `${colors.accent}1F` }]}>
              <Row row={r} onOpen={show} />
            </View>
          ) : (
            <Row row={r} onOpen={show} />
          )}
        </Fragment>
      ))}
    </View>
  );
}

/** What a page's photos are of, for the viewer. */
const labelOf = (slot: Slot | null, words: string) => (slot === null ? 'best shot today' : words ? `${KINDS[slot]}: ${words}` : KINDS[slot]);

/** Opens the photo from wherever `ref` is on screen, so the viewer can grow it out of that spot. */
function opener(ref: RefObject<HostInstance | null>, row: BoardRow, onOpen: Open) {
  return () => {
    if (!ref.current) return onOpen(row, null);
    ref.current.measureInWindow((x, y, w, h) => onOpen(row, { x, y, w, h }));
  };
}

const said = (row: BoardRow) =>
  `${ordinal(row.rank)}, ${row.isMe ? 'you' : row.username}${row.house ? ', house player' : ''}${saidBadges(row.badges)}, ${row.score} points`;
const nameOf = (row: BoardRow) => (row.isMe ? 'You' : row.username);
const points = (score: number) => `${score.toLocaleString()} pts`;

function Row({ row, onOpen }: { row: BoardRow; onOpen: Open }) {
  const thumb = useRef<HostInstance>(null);
  return (
    <Press onPress={opener(thumb, row, onOpen)} accessibilityLabel={said(row)} accessibilityHint="Shows the photo" style={s.row}>
      <Text color={row.isMe ? 'accentText' : 'textMuted'} style={[s.rank, s.digits, row.isMe && s.bold]}>{row.rank}</Text>
      <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={36} />
      <View style={s.who}>
        <View style={s.nameLine}>
          <Text numberOfLines={1} style={[s.bold, s.shrink]}>{nameOf(row)}</Text>
          {row.house && <HouseMark />}
          <Badges ids={row.badges} />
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
  const { colors } = useTheme();
  const frame = useRef<HostInstance>(null);
  const seen = !!row.entryId && !!row.uri;
  return (
    <Press onPress={opener(frame, row, onOpen)} accessibilityLabel={said(row)} accessibilityHint="Shows the photo">
      <Card style={[{ width: w, height: Math.round(w * ASPECT) }, row.isMe && { borderWidth: 3, borderColor: colors.accent }]}>
        <View ref={frame} collapsable={false} style={s.frame}>
          {/* Dark whatever the mode: the rank and name over it are cream, so a card with no photo to show must not be a pale block. */}
          <OnVideo>
            <Thumb id={seen ? row.entryId : null} uri={seen ? row.uri : null} color={row.color} style={StyleSheet.absoluteFill} />
          </OnVideo>
          <Shade from="top" height="35%" />
          <Shade height="45%" />
          <OnVideo>
            <Text variant="displaySmall" style={[s.place, s.digits]}>{row.rank}</Text>
            {/* In the free corner, not after the name as in a row: the card is too narrow for both. */}
            <View style={[s.nameLine, s.marks]}>
              {row.house && <HouseMark />}
              <Badges ids={row.badges} size={14} />
            </View>
            <View style={s.foot}>
              <Text variant="button" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{nameOf(row)}</Text>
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
  podium: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: space.m, marginBottom: space.xl },
  frame: { flex: 1, borderRadius: radius.card, overflow: 'hidden' },
  // Nunito's line starts 0.1 em above its digits' tops: from here they stand about space.m in.
  place: { position: 'absolute', top: space.l, left: space.m },
  marks: { position: 'absolute', top: space.l, right: space.m },
  foot: { position: 'absolute', left: space.m, right: space.m, bottom: space.m },
  hairline: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingVertical: space.s },
  rank: { width: 32 },
  digits: { fontVariant: ['tabular-nums'] },
  who: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  bold: { fontWeight: '600' },
  shrink: { flexShrink: 1 },
  mine: { marginHorizontal: -space.m, paddingHorizontal: space.m, borderRadius: radius.tile },
});
