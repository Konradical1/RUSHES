import { Incognito } from './Incognito';
import { Name } from '@/components/gold/Shared';
import { GhostRows } from '@/components/Ghost';
// One page of the Board: the top three as photo cards (first in the middle, larger), then everyone else in plain rows,
// right under them. Your own place is marked where it is: an orange ring on your card, or an orange wash on your row
// (the Board tab's jump button scrolls to it). Global: everyone who entered today. Before you have entered, names and
// scores show but the photos stay locked.
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';

import { Badges, saidBadges } from '@/components/badges';
import { Card } from '@/components/chrome';
import { Shade } from '@/components/film';
import { Avatar, Press, Text } from '@/components/ui';
import { KINDS, troubleWords, type BoardRow, type Slot, type useBoard } from '@/data/contest';
import { pageOf, PAGE_SIZE } from '@/lib/boardPages';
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
  first: number; visible: number; rowHeight: number;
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

export function Standings({ slot, words, width, board, active, stamp, onMine, onOpen, first, visible, rowHeight }: Props) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const cheered = useRef(false);
  const { rows, final, loading } = board;
  const show: Open = (row, from) => onOpen(row, from, labelOf(slot, words));
  const won = final && !!rows[0]?.isMe;
  const [top, setTop] = useState(0);
  const mine = board.pages?.mine;
  useEffect(() => {
    onMine(mine ? (mine <= 3 ? 0 : top + (mine - 4) * rowHeight) : null);
  }, [mine, top, rowHeight]);

  // Spacer views keep native scrolling and Jump to you exact without mounting every row.
  // Offscreen pages cannot determine the active board's scroll height.
  const count = Math.max(0, (board.pages?.total ?? 0) - 3);
  const from = Math.min(count, Math.max(0, first - 18));
  const end = Math.min(count, first + visible + 18);
  const low = pageOf(from + 4);
  const high = pageOf(end + 3);
  useEffect(() => {
    if (!active || !focused || !count) return;
    for (let start = Math.max(PAGE_SIZE, low); start <= high; start += PAGE_SIZE) {
      if (!board.pageFailed(start)) void board.loadPage(start);
    }
  }, [active, focused, low, high, count, board.pages?.version]);
  const byPosition = new Map(rows.map(r => [r.position, r]));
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
    <View style={[s.content, { width }, !active && s.inactive]}>
      {final && rows[0] && (
        <Text color="textMuted" style={s.said}>{won ? 'You won this one. Take a bow.' : `${rows[0].username} takes it.`}</Text>
      )}
      {!rows.length && loading && active && <GhostRows board label="Loading standings" />}
      {!rows.length && !loading && <Text color="textMuted" style={s.said}>{board.failed ? troubleWords(board.failed) : 'Nobody yet. Be the first.'}</Text>}
      {rows.length > 0 && <Podium rows={rows.slice(0, 3)} width={width} onOpen={show} />}
      <View onLayout={e => setTop(e.nativeEvent.layout.y)}>
        <View style={{ height: from * rowHeight }} />
        {Array.from({ length: Math.max(0, end - from) }, (_, j) => {
          const position = from + j + 4;
          const row = byPosition.get(position);
          const start = pageOf(position);
          return (
            <View key={position} style={[s.cell, { height: rowHeight, borderBottomColor: colors.line },
              row?.isMe && [s.mine, { backgroundColor: colors.accent + '1F' }]]}>
              {row ? <Row key={row.userId} row={row} onOpen={show} />
                : board.pageFailed(start) ? (
                  <Press onPress={() => void board.loadPage(start)} style={s.retry}>
                    <Text color="accentText">Couldn’t load. Tap to retry.</Text>
                  </Press>
                ) : board.pages?.loaded.includes(start) ? (
                  <Press onPress={board.refresh} style={s.retry}><Text color="textMuted">Rank changed. Refresh</Text></Press>
                ) : <View style={{ flex: 1 }}><GhostRows count={1} label="Loading standings" /></View>}
            </View>
          );
        })}
        <View style={{ height: (count - end) * rowHeight }} />
      </View>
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

const nameOf = (row: BoardRow) => row.isMe ? (row.incognito ? 'You · Incognito' : 'You') : row.username;
const said = (row: BoardRow) =>
  `${ordinal(row.rank)}, ${nameOf(row)}${row.house ? ', house player' : ''}${saidBadges(row.badges)}, ${row.score} points`;
const points = (score: number) => `${score.toLocaleString()} pts`;

function Row({ row, onOpen }: { row: BoardRow; onOpen: Open }) {
  const thumb = useRef<HostInstance>(null);
  return (
    <Press onPress={opener(thumb, row, onOpen)} accessibilityLabel={said(row)} accessibilityHint="Shows the photo" style={s.row}>
      <Text color={row.isMe ? 'accentText' : 'textMuted'} numberOfLines={1} adjustsFontSizeToFit style={[s.rank, s.digits, row.isMe && s.bold]}>{row.rank}</Text>
      {row.incognito ? <Incognito size={36} /> : <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={36} />}
      <View style={s.who}>
        <View style={s.nameLine}>
          {row.incognito ? <Text variant="button" numberOfLines={1} adjustsFontSizeToFit>{nameOf(row)}</Text>
            : <Name id={row.userId}>{nameOf(row)}</Name>}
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
              {row.incognito && <Incognito size={24} />}
              {row.house && <HouseMark />}
              <Badges ids={row.badges} size={14} />
            </View>
            <View style={s.foot}>
              <Text variant="button" adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{nameOf(row)}</Text>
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
  cell: { justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  inactive: { height: 1, overflow: 'visible' },
  retry: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingVertical: space.s },
  rank: { width: 32 },
  digits: { fontVariant: ['tabular-nums'] },
  who: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  bold: { fontWeight: '600' },
  shrink: { flexShrink: 1 },
  mine: { marginHorizontal: -space.m, paddingHorizontal: space.m, borderRadius: radius.tile },
});
