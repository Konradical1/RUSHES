import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ClipImage } from '@/components/ClipImage';
import { Poster } from '@/components/film';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { PREPARE_DAY } from '@/lib/rules';
import { radius, space, useTheme, videoChrome } from '@/theme';

const UNDO_MS = 5000; // how long a leave-out can be taken back

/**
 * What goes into the reel, from the style pick's "review": roll.picked, which is what make.ts sends, each
 * removable, and how many were left out and why. Done only closes it; the style pick's button starts the make.
 * A leave-out waits UNDO_MS (or the next one, or the sheet closing) before it is for good, with Undo meanwhile.
 */
export function Review({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { roll, me, addFromRoll } = useStore();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const [out, setOut] = useState<string | null>(null); // left out a moment ago: hidden here, still in the roll
  // The latest store's remove: one leave-out runs after a render, and it must see the roll as it is by then.
  const remove = useRef(roll.removeFromRoll);
  remove.current = roll.removeFromRoll;
  const pending = useRef(out);
  pending.current = out;
  const settle = () => {
    if (pending.current) remove.current(pending.current);
    setOut(null);
  };
  useEffect(() => {
    if (!out) return;
    const wait = setTimeout(settle, UNDO_MS);
    return () => clearTimeout(wait);
  }, [out]);
  useEffect(() => {
    if (!open) settle();
  }, [open]);
  useEffect(() => () => void (pending.current && remove.current(pending.current)), []);

  const picked = roll.picked.filter((i) => i.id !== out);
  const over = roll.items.length - roll.picked.length;
  const w = (width - 2 * space.side - 2 * space.s) / 3;
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <View style={[s.grow, { backgroundColor: colors.bg }]}>
        <ScrollView contentContainerStyle={s.sheet}>
          <BigWords words={['what', 'goes', 'in.']} variant="displayMedium" />
          <Text color="textMuted">
            {picked.length
              ? `${picked.length} ${picked.length === 1 ? 'goes' : 'go'} into your reel, oldest first. tap × to leave one out. ${
                  // PREPARE_DAY: with send as you go on, today's photos and short clips may have gone already. Made on the
                  // phone, the photos never go (words only sends a few words about each, once you start).
                  me.way === 'phone' ? 'your photos and videos stay on your phone.'
                  : me.way === 'words' ? 'your photos and videos stay on your phone. a few words about each are sent when you start your reel.'
                  : PREPARE_DAY && me.prepareAt ? "you're sending as you go: what you leave out is deleted from our server." : 'nothing is sent until you start your reel.'
                }`
              : 'nothing in it yet. add photos and videos from your camera roll.'}
          </Text>
          {!picked.length && <Button title="Add clips" onPress={addFromRoll} accessibilityHint="Picks photos and videos from your camera roll" />}
          <View style={s.grid}>
            {picked.map((item) => (
              <Thumb
                key={item.id}
                item={item}
                w={w}
                onRemove={() => {
                  if (pending.current) remove.current(pending.current); // the one before is for good now
                  setOut(item.id);
                }}
              />
            ))}
          </View>
          {over > 0 && <Text color="textMuted">{`${over} more left out: this reel takes ${roll.picked.length}, spread across your ${roll.days > 1 ? `${roll.days} days` : 'day'}.`}</Text>}
          <Text color="textMuted">clips that won't download from iCloud are left out, and long videos may be shortened to fit.</Text>
          {roll.access === 'limited' && (
            <View style={s.limited}>
              <Text color="textMuted">RUSHES only sees the photos you picked.</Text>
              <Button variant="quiet" title="Pick more photos" onPress={roll.pickMore} style={s.quietStart} />
            </View>
          )}
        </ScrollView>
        <View style={[s.foot, { paddingBottom: bottom + space.s }]}>
          {out && (
            <View style={s.undo}>
              <Text color="textMuted">left out.</Text>
              <Button variant="quiet" title="Undo" onPress={() => setOut(null)} accessibilityHint="Puts it back in your reel" />
            </View>
          )}
          <Button variant="quiet" title="Done" onPress={onClose} style={[s.done, { borderColor: colors.line }]} />
        </View>
      </View>
    </Modal>
  );
}

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** One item in the sheet, with its × in the corner. */
function Thumb({ item, w, onRemove }: { item: RollItem; w: number; onRemove: () => void }) {
  const what = `${item.kind} from ${timeOf(item.at)}`;
  return (
    <View style={{ width: w }}>
      <Poster style={{ width: w }} accessibilityLabel={what}>
        <ClipImage item={item} style={StyleSheet.absoluteFill} />
      </Poster>
      <Press
        onPress={() => {
          onRemove();
          AccessibilityInfo.announceForAccessibility(`${what} left out. Undo is at the bottom.`); // the thumbnail just vanished from under VoiceOver
        }}
        accessibilityLabel={`Leave out the ${what}`}
        style={s.remove}
      >
        <View style={s.removeDot}>
          <SymbolView name="xmark" size={12} weight="bold" tintColor={videoChrome.text} />
        </View>
      </Press>
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  sheet: { paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.l, gap: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  remove: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  removeDot: { width: 26, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: `${videoChrome.bg}B3` },
  limited: { gap: space.xs },
  quietStart: { alignSelf: 'flex-start', marginLeft: -space.m },
  foot: { paddingHorizontal: space.side, paddingTop: space.s, gap: space.xs },
  undo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // A quiet button with a hairline round it, so it reads as the sheet's way out without competing with the orange one behind.
  done: { alignSelf: 'stretch', minHeight: 44, borderWidth: 1, borderRadius: radius.pill },
});
