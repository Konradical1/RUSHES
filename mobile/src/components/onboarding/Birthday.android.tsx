import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';

import { fonts, radius, space, useTheme } from '@/theme';

/**
 * Onboarding's birthday on Android: three wheels (month, day, year) that snap, like the iPhone's. Material has only a
 * calendar (many taps back to a birth year) or a typed field, so these are the app's own. A day past the month's end
 * or a date after today is pulled back.
 */
export function Birthday({ value, onChange }: { value: Date; onChange: (date: Date | null) => void }) {
  const { colors } = useTheme();
  const today = new Date();
  const y = value.getFullYear();
  const m = value.getMonth();
  const d = value.getDate();
  const set = (year: number, month: number, day: number) => {
    const last = new Date(year, month + 1, 0).getDate();
    const next = new Date(year, month, Math.min(day, last), 12);
    const kept = next > today ? new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12) : next;
    onChange(kept);
    return kept;
  };
  const days = new Date(y, m + 1, 0).getDate();
  return (
    <View style={s.wheels} accessibilityLabel="Birthday">
      <View pointerEvents="none" style={[s.band, { backgroundColor: colors.fill }]} />
      <Wheel name="Month" flex={1.5} items={MONTHS} index={m} onIndex={(i) => set(y, i, d).getMonth()} />
      <Wheel name="Day" flex={1} items={DAYS.slice(0, days)} index={d - 1} onIndex={(i) => set(y, m, i + 1).getDate() - 1} />
      <Wheel name="Year" flex={1.2} items={YEARS} index={y - FIRST_YEAR} onIndex={(i) => set(FIRST_YEAR + i, m, d).getFullYear() - FIRST_YEAR} />
    </View>
  );
}

export const ASK = 'Scroll to your birthday';

const ROW = 44;
const ROWS = 5;
const FIRST_YEAR = 1900;
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleString(undefined, { month: 'long' }));
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
const YEARS = Array.from({ length: new Date().getFullYear() - FIRST_YEAR + 1 }, (_, i) => String(FIRST_YEAR + i));

function Wheel({ name, items, index, onIndex, flex }: {
  name: string; items: string[]; index: number; onIndex: (i: number) => number; flex: number;
}) {
  const { colors } = useTheme();
  const ref = useRef<ScrollViewInstance>(null);
  // Only where it starts: Android scrolls to a changed contentOffset at once, so the wheel would jump under the finger.
  const first = useRef(index).current;
  // The row the wheel stands on or is turning to: a value set from outside (a day pulled back to the month's end) turns
  // it only when it is somewhere else.
  const aim = useRef(index);
  const [lit, setLit] = useState(index); // the row in the band, lit while the wheel turns
  const to = (i: number) => {
    if (aim.current !== i) {
      aim.current = i;
      ref.current?.scrollTo({ y: i * ROW, animated: true });
    }
  };
  useEffect(() => {
    setLit(index);
    to(index);
  }, [index]);
  const row = (y: number) => Math.max(0, Math.min(items.length - 1, Math.round(y / ROW)));
  // The value changes only where the wheel stops, as on the iPhone. A month passed on the way (February) would otherwise
  // cut a 31st to the 28th for good. onIndex answers the row the value kept: a date after today turns the wheel back,
  // even when the kept row is the one it started from (so no new index comes to turn it).
  // A slow drag let go without a flick can come to rest between two rows (Android does not always snap it), so the
  // wheel is also turned onto the row it kept.
  const settle = (y: number) => {
    const i = row(y);
    const kept = i !== index ? onIndex(i) : i;
    aim.current = kept;
    setLit(kept);
    if (Math.abs(y - kept * ROW) > 1) ref.current?.scrollTo({ y: kept * ROW, animated: true });
  };
  // TalkBack hears one adjustable wheel ("Month, June"), turned a row at a time; its rows are hidden, or TalkBack would
  // scroll the wheel (and change the date) just reading them.
  const step = (by: number) => {
    const i = Math.max(0, Math.min(items.length - 1, index + by));
    if (i !== index) to(onIndex(i));
  };
  return (
    <View
      style={{ flex }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={name}
      accessibilityValue={{ text: items[index] }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
    >
      <ScrollView
        ref={ref}
        importantForAccessibility="no-hide-descendants"
        contentOffset={{ x: 0, y: first * ROW }}
        contentContainerStyle={s.pad}
        snapToInterval={ROW}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        overScrollMode="never"
        scrollEventThrottle={16}
        onScroll={(e) => setLit(row(e.nativeEvent.contentOffset.y))}
        // After every drag, fling and tap (an animated scrollTo). ponytail: a wheel caught mid-turn also commits the row it
        // was caught on before the release commits the last one; a held-finger flag would skip it.
        onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
      >
        {items.map((label, i) => (
          <Pressable key={label} style={s.row} onPress={() => to(i)}>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[s.label, { color: i === lit ? colors.text : colors.textMuted, opacity: i === lit ? 1 : 0.6 }]}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wheels: { alignSelf: 'stretch', marginHorizontal: space.side, height: ROW * ROWS, flexDirection: 'row' },
  band: { position: 'absolute', left: 0, right: 0, top: ROW * 2, height: ROW, borderRadius: radius.tile },
  pad: { paddingVertical: ROW * 2 },
  row: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts.strong, fontSize: 20 },
});
