import { SymbolView } from 'expo-symbols';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ClipImage } from '@/components/ClipImage';
import { Poster } from '@/components/film';
import { BigWords, Button, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { PREPARE_DAY } from '@/lib/rules';
import { radius, space, useTheme, videoChrome } from '@/theme';

/**
 * What goes into the reel, from the style pick's "review": roll.picked, which is what make.ts sends, each
 * removable, and how many were left out and why. Done only closes it; the style pick's button starts the make.
 */
export function Review({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { roll, me } = useStore();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const picked = roll.picked;
  const over = roll.items.length - picked.length;
  const w = (width - 2 * space.side - 2 * space.s) / 3;
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <View style={[s.grow, { backgroundColor: colors.bg }]}>
        <ScrollView contentContainerStyle={s.sheet}>
          <BigWords words={['what', 'goes', 'in.']} variant="displayMedium" />
          <Text color="textMuted">
            {picked.length
              ? `${picked.length} ${picked.length === 1 ? 'goes' : 'go'} into your reel, oldest first. tap × to leave one out. ${
                  // PREPARE_DAY: with send as you go on, today's photos and short clips may have gone already.
                  PREPARE_DAY && me.prepareAt ? "you're sending as you go: what you leave out is deleted from our server." : 'nothing is sent until you start your reel.'
                }`
              : 'no photos or videos left in it. film something, then come back.'}
          </Text>
          <View style={s.grid}>
            {picked.map((item) => (
              <Thumb key={item.id} item={item} w={w} onRemove={() => roll.removeFromRoll(item.id)} />
            ))}
          </View>
          {over > 0 && <Text color="textMuted">{`${over} more left out: this reel takes ${picked.length}, spread across your ${roll.days > 1 ? `${roll.days} days` : 'day'}.`}</Text>}
          <Text color="textMuted">photos only in iCloud and videos over 150 MB are skipped. a reel sends 1.5 GB at most.</Text>
          {roll.access === 'limited' && (
            <View style={s.limited}>
              <Text color="textMuted">RUSHES only sees the photos you picked.</Text>
              <Button variant="quiet" title="Pick more photos" onPress={roll.pickMore} style={s.quietStart} />
            </View>
          )}
        </ScrollView>
        <View style={[s.foot, { paddingBottom: bottom + space.s }]}>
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
          AccessibilityInfo.announceForAccessibility(`${what} left out.`); // the thumbnail just vanished from under VoiceOver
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
  foot: { paddingHorizontal: space.side, paddingTop: space.s },
  // A quiet button with a hairline round it, so it reads as the sheet's way out without competing with the orange one behind.
  done: { alignSelf: 'stretch', minHeight: 50, borderWidth: 1, borderRadius: radius.pill },
});
