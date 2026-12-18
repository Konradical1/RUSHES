import { useEffect, useRef } from 'react';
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
    onChange(next > today ? new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12) : next);
  };
  const days = new Date(y, m + 1, 0).getDate();
  return (
    <View style={s.wheels} accessibilityLabel="Birthday">
      <View pointerEvents="none" style={[s.band, { backgroundColor: colors.fill }]} />
      <Wheel flex={1.5} items={MONTHS} index={m} onIndex={(i) => set(y, i, d)} />
      <Wheel flex={1} items={DAYS.slice(0, days)} index={d - 1} onIndex={(i) => set(y, m, i + 1)} />
      <Wheel flex={1.2} items={YEARS} index={y - FIRST_YEAR} onIndex={(i) => set(FIRST_YEAR + i, m, d)} />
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

function Wheel({ items, index, onIndex, flex }: { items: string[]; index: number; onIndex: (i: number) => void; flex: number }) {
  const { colors } = useTheme();
  const ref = useRef<ScrollViewInstance>(null);
  // Where the wheel itself stands: a scroll reports only a change from it, and a value set from outside (a day pulled
  // back to the month's end) moves the wheel only when it is somewhere else.
  const at = useRef(index);
  // Only where it starts: Android scrolls to a changed contentOffset at once, so the wheel would jump under the finger.
  const first = useRef(index).current;
  useEffect(() => {
    if (at.current !== index) {
      at.current = index;
      ref.current?.scrollTo({ y: index * ROW, animated: true });
    }
  }, [index]);
  return (
    <ScrollView
      ref={ref}
      style={{ flex }}
      contentOffset={{ x: 0, y: first * ROW }}
      contentContainerStyle={s.pad}
      snapToInterval={ROW}
      decelerationRate="fast"
      showsVerticalScrollIndicator={false}
      nestedScrollEnabled
      overScrollMode="never"
      scrollEventThrottle={16}
      onScroll={(e) => {
        const i = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.y / ROW)));
        if (i !== at.current) {
          at.current = i;
          onIndex(i);
        }
      }}
    >
      {items.map((label, i) => (
        <Pressable key={label} style={s.row} onPress={() => ref.current?.scrollTo({ y: i * ROW, animated: true })}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={[s.label, { color: i === index ? colors.text : colors.textMuted, opacity: i === index ? 1 : 0.6 }]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wheels: { alignSelf: 'stretch', marginHorizontal: space.side, height: ROW * ROWS, flexDirection: 'row' },
  band: { position: 'absolute', left: 0, right: 0, top: ROW * 2, height: ROW, borderRadius: radius.tile },
  pad: { paddingVertical: ROW * 2 },
  row: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts.strong, fontSize: 20 },
});
