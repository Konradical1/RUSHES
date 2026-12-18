import { NavigationContext } from 'expo-router/build/react-navigation/native/index';
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { Logo, Wordmark } from '@/components/brand';
import type { PullLogo } from '@/components/Pull';
import { SymbolView } from '@/components/Symbol';
import { Press, Text } from '@/components/ui';
import { FIXED_MAX_SCALE, radius, shadow, space, useTheme } from '@/theme';

const WORDMARK = 132; // pt wide; the logo beside it is as tall as its letters
const BAR = 44; // the top bar's row, and its back button

type Tab = 'index' | 'camera' | 'board' | 'friends';
const again: Partial<Record<Tab, Set<() => void>>> = {};

/** The tab bar's button for `tab` was pressed while that tab was already showing (said by (tabs)/_layout). */
export const tabAgain = (tab: string) => again[tab as Tab]?.forEach((fn) => fn());

/**
 * Runs `fn` when `tab`'s button in the tab bar is pressed while that tab is already showing: the tab goes back to how
 * it starts. Works anywhere under the tab, also where useNavigation() does not reach the tab navigator (the cells of
 * Home's pager).
 */
export function useTabAgain(tab: Tab, fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const call = () => latest.current();
    (again[tab] ??= new Set()).add(call);
    return () => void again[tab]?.delete(call);
  }, [tab]);
}

/**
 * Android's back button closes what is `open` over the screen (a photo up large, a panel, voting) instead of leaving the
 * screen, or the app from a tab. The last one opened answers first. iOS has no back button: nothing there.
 */
export function useBack(open: boolean, close: () => void) {
  const latest = useRef(close);
  // The screen it is on (none for what sits over the navigator, the tutorial): with a page pushed over that screen
  // (Terms over sign in, Profile over Home's roll), the press is the page's, not this one's.
  const navigation = useContext(NavigationContext);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (navigation && !navigation.isFocused()) return false;
      latest.current();
      return true;
    });
    return () => sub.remove();
  }, [open, navigation]);
}

/**
 * The top of every tab: RUSHES in orange with the dot and the wink beside it, something on the right (your picture),
 * and a small caps line under it saying where you are. Put it under the safe area; it brings its own side margins.
 * `launch` on the one that the launch animation lands on (Home's). `logo` (usePullLogo) lends the logo to the page's pull
 * to refresh.
 */
export function Header({ label, right, launch, logo, style }: { label?: string; right?: ReactNode; launch?: boolean; logo?: PullLogo; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.header, style]}>
      <View style={s.headerRow}>
        <View style={s.brand}>
          <Wordmark width={WORDMARK} launch={launch} />
          <Animated.View ref={logo?.ref} onLayout={logo?.onLayout} style={logo?.style}>
            <Logo height={WORDMARK / 4.8} />
          </Animated.View>
        </View>
        {right}
      </View>
      {!!label && <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{label.toUpperCase()}</Text>}
    </View>
  );
}

type TopBarProps = {
  onBack?: () => void; // no button without it, but its room is kept
  label: string; // "Style", "About you": what this step is; drawn in capitals
  step: number; // from 1
  of: number;
};

/**
 * The top of every onboarding page: back on the left, the step's name over a bar with a part for each step, the logo
 * on the right. One count of where you are, here and nowhere else on the page.
 */
export function TopBar({ onBack, label, step, of }: TopBarProps) {
  const { colors } = useTheme();
  return (
    <View style={s.top}>
      {onBack ? (
        <Press onPress={onBack} accessibilityLabel="Back" style={[s.back, { borderColor: colors.line, backgroundColor: colors.surface }]}>
          <SymbolView name="chevron.left" size={18} weight="semibold" tintColor={colors.text} />
        </Press>
      ) : (
        <View style={s.side} />
      )}
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${label}, step ${step} of ${of}`}
        accessibilityValue={{ min: 1, max: of, now: step }}
        style={s.middle}
      >
        <Text variant="label" maxFontSizeMultiplier={1.3} numberOfLines={1}>{`${label} ${step} of ${of}`.toUpperCase()}</Text>
        <View style={s.parts}>
          {Array.from({ length: of }, (_, i) => (
            <View key={i} style={[s.part, { backgroundColor: i < step ? colors.accent : colors.fill }]} />
          ))}
        </View>
      </View>
      <View style={s.side}>
        <Logo height={14} />
      </View>
    </View>
  );
}

/** A card: something you tap or read as one unit. White on the page with the one shadow; in the dark a lighter surface and no shadow. */
export function Card({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const { colors, isDark } = useTheme();
  return <View style={[s.card, { backgroundColor: colors.surface }, !isDark && shadow, style]}>{children}</View>;
}

const s = StyleSheet.create({
  header: { paddingHorizontal: space.side, paddingTop: space.s, gap: space.s },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: BAR },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.side, minHeight: BAR },
  back: { width: BAR, height: BAR, borderRadius: radius.tile, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  side: { width: BAR, height: BAR, alignItems: 'flex-end', justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center', gap: space.s },
  parts: { flexDirection: 'row', gap: space.xs, alignSelf: 'stretch', justifyContent: 'center' },
  part: { flex: 1, maxWidth: 40, height: 4, borderRadius: 2 },
  card: { borderRadius: radius.card },
});
