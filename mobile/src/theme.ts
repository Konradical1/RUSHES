import { isRunningInExpoGo } from 'expo';
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

export type Colors = {
  bg: string; surface: string; text: string; textMuted: string; line: string;
  accent: string; onAccent: string; accentText: string; yellow: string; red: string;
};
export type ColorToken = keyof Colors;

export const dark: Colors = {
  bg: '#14110F', surface: '#211C19', text: '#F6EFE4', textMuted: '#A69E94', line: 'rgba(246,239,228,0.14)',
  accent: '#FF6A13', onAccent: '#14110F', accentText: '#FF6A13', yellow: '#FFD23F', red: '#FF3B30',
};
export const light: Colors = {
  bg: '#F6EFE4', surface: '#FFFBF4', text: '#14110F', textMuted: '#6B635A', line: 'rgba(20,17,15,0.12)',
  // Deep amber, not the dark set's yellow: #FFD23F on cream is about 1.3:1 and the streak flame disappears.
  accent: '#FF6A13', onAccent: '#14110F', accentText: '#B8430A', yellow: '#B87A00', red: '#FF3B30',
};
/** Anything drawn over a playing reel or the viewfinder uses this set, in light mode too. */
export const videoChrome = dark;

/**
 * Screen options for the status bar text. Expo Go's Info.plist sets UIViewControllerBasedStatusBarAppearance to NO,
 * and react-native-screens answers the option there with a red error, so in Expo Go it is left out and iOS picks.
 */
export const statusBar = (style: 'light' | 'dark' | 'auto') => (isRunningInExpoGo() ? {} : { statusBarStyle: style });

export const fonts = { display: 'TikTokSans-Bold' } as const;

/** Font size, line height and tracking in pt. Display sizes use TikTok Sans; the rest use SF Pro. */
export const type = {
  display: { fontSize: 64, lineHeight: 62, letterSpacing: -1 },
  displayMedium: { fontSize: 48, lineHeight: 47, letterSpacing: -1 },
  displaySmall: { fontSize: 34, lineHeight: 34, letterSpacing: -0.5 },
  title: { fontSize: 22, lineHeight: 28, letterSpacing: 0 },
  body: { fontSize: 17, lineHeight: 22, letterSpacing: 0 },
  subhead: { fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  caption: { fontSize: 13, lineHeight: 18, letterSpacing: 0 },
} as const;
export type TypeVariant = keyof typeof type;

/** Largest Dynamic Type multiplier for display text, so big words never push the main button off screen. */
export const DISPLAY_MAX_SCALE = 1.15;
/** Text on a screen that cannot scroll (Home's pages, the viewfinder, the comment composer) stops growing here. */
export const FIXED_MAX_SCALE = 1.5;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32, side: 20 } as const;
export const radius = { card: 14, pill: 999 } as const;
// mass 1: Reanimated 4's withSpring defaults to mass 4, which overshoots this spring by about a third.
export const motion = { spring: { damping: 16, stiffness: 180, mass: 1 }, fadeMs: 220 } as const;

const ForceDark = createContext(false);

/** Everything inside uses the dark set (video surfaces), whatever the system scheme. */
export function OnVideo({ children }: { children: ReactNode }) {
  return createElement(ForceDark.Provider, { value: true }, children);
}

export function useTheme(): { colors: Colors; isDark: boolean } {
  const scheme = useColorScheme();
  const isDark = useContext(ForceDark) || scheme === 'dark';
  return { colors: isDark ? dark : light, isDark };
}
