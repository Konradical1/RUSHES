import { AccessibilityInfo, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ClipImage } from '@/components/ClipImage';
import { Poster } from '@/components/film';
import { SymbolView } from '@/components/Symbol';
import { ADD_FROM_ROLL, BigWords, Button, FROM_ROLL, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { MAX_ITEMS, PREPARE_DAY } from '@/lib/rules';
import { radius, space, useTheme, videoChrome } from '@/theme';

const ANDROID = Platform.OS === 'android'; // no iCloud, and no limited access to widen (lib/roll.ts)

/**
 * What goes into the reel, from the style pick's "choose": every photo and video of the day (roll.items), the ones
 * going in (roll.picked, which is what make.ts sends) ticked. A tap puts one in or leaves it out (roll.choose); nothing
 * is deleted. Done only closes it; the style pick's button starts the make.
 */
export function Review({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { roll, me, addFromRoll } = useStore();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const inIds = new Set(roll.picked.map((i) => i.id));
  const full = inIds.size >= MAX_ITEMS;
  const w = (width - 2 * space.side - 2 * space.s) / 3;
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      {/* iOS's page sheet starts under the status bar; Android's Modal fills the screen, so there the sheet starts under it. */}
      <View style={[s.grow, { backgroundColor: colors.bg }, ANDROID && { paddingTop: top }]}>
        <ScrollView contentContainerStyle={s.sheet}>
          <BigWords words={['what', 'goes', 'in.']} variant="displayMedium" />
          <Text color="textMuted">
            {roll.items.length
              ? `${inIds.size} of ${roll.items.length} going in, oldest first. tap one to put it in or leave it out${full ? ` (${MAX_ITEMS} at most)` : ''}. ${
                  // PREPARE_DAY: with send as you go on, today's photos and short clips may have gone already. Made on the
                  // phone, the photos never go (words only sends a few words about each, once you start).
                  me.way === 'phone' ? 'Your photos and videos stay on your phone.'
                  : me.way === 'words' ? 'Your photos and videos stay on your phone. A few words about each are sent when you start your reel.'
                  : PREPARE_DAY && me.prepareAt ? "you're sending as you go: what you leave out is deleted from our server." : 'nothing is sent until you start your reel.'
                }`
              : `nothing in it yet. add photos and videos ${FROM_ROLL}.`}
          </Text>
          <View style={s.grid}>
            {roll.items.map((item) => {
              const on = inIds.has(item.id);
              return <Thumb key={item.id} item={item} w={w} on={on} disabled={!on && full} onPress={() => roll.choose(item.id, !on)} />;
            })}
          </View>
          <Button variant="quiet" title={ADD_FROM_ROLL} onPress={addFromRoll} accessibilityHint="Picks photos and videos from any day" style={s.quietStart} />
          <Text color="textMuted">{ANDROID ? '' : "clips that won't download from iCloud are left out, and "}long videos may be shortened to fit.</Text>
          {/* Android is always 'limited' (lib/roll.ts), and its picker is the button above already. */}
          {roll.access === 'limited' && !ANDROID && (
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

/** One item in the sheet: ticked when it goes in, dimmed when it is left out. */
function Thumb({ item, w, on, disabled, onPress }: { item: RollItem; w: number; on: boolean; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const what = `${item.kind} from ${timeOf(item.at)}`;
  return (
    <Press
      onPress={() => {
        onPress();
        AccessibilityInfo.announceForAccessibility(on ? `${what} left out.` : `${what} goes in.`);
      }}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={what}
      style={{ width: w, opacity: on ? 1 : 0.4 }}
    >
      <Poster style={{ width: w }}>
        <ClipImage item={item} style={StyleSheet.absoluteFill} />
      </Poster>
      <View style={[s.mark, on ? { backgroundColor: colors.accent } : s.markOff]}>
        {on && <SymbolView name="checkmark" size={12} weight="bold" tintColor={colors.onAccent} />}
      </View>
    </Press>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  sheet: { paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.l, gap: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  mark: { position: 'absolute', top: space.s, right: space.s, width: 26, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  markOff: { borderWidth: 2, borderColor: videoChrome.text, backgroundColor: `${videoChrome.bg}66` },
  limited: { gap: space.xs },
  quietStart: { alignSelf: 'flex-start', marginLeft: -space.m },
  foot: { paddingHorizontal: space.side, paddingTop: space.s, gap: space.xs },
  // A quiet button with a hairline round it, so it reads as the sheet's way out without competing with the orange one behind.
  done: { alignSelf: 'stretch', minHeight: 44, borderWidth: 1, borderRadius: radius.pill },
});
