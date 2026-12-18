import { isRunningInExpoGo } from 'expo';
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { cubicBezier, Easing } from 'react-native-reanimated';

type Colors = {
  bg: string; surface: string; fill: string; text: string; textMuted: string; line: string;
  accent: string; onAccent: string; accentText: string; bulb: string; red: string;
};
export type ColorToken = keyof Colors;

/**
 * Two colours and their greys: ink and orange. `bg` is the page, `surface` a card on it, `fill` a quiet control
 * (a grey pill, an unselected chip, an empty track). Orange is the one accent: the main button, what is selected,
 * the dot. Nothing else gets a hue of its own.
 */
export const dark: Colors = {
  bg: '#14110F', surface: '#211C19', fill: '#2C2622', text: '#F6EFE4', textMuted: '#A69E94', line: 'rgba(246,239,228,0.14)',
  accent: '#FF6A13', onAccent: '#14110F', accentText: '#FF6A13', bulb: '#FFD23F', red: '#FF3B30',
};
export const light: Colors = {
  bg: '#FAF8F5', surface: '#FFFFFF', fill: '#EFECE7', text: '#14110F', textMuted: '#6B635A', line: 'rgba(20,17,15,0.10)',
  // Deep amber and a darker red, not the dark set's: both pass 4.5:1 on bg, surface and fill.
  accent: '#FF6A13', onAccent: '#14110F', accentText: '#B8430A', bulb: '#8F5F00', red: '#C62828',
};
/** Anything drawn over a playing reel, a poster or the viewfinder uses this set, in light mode too. */
export const videoChrome = dark;

/**
 * Over the app while the tutorial lights one thing: ink at 72%; in the dark, where the page is ink already, black.
 * `sheet`: under Android's choice sheet and prompt (components/Sheet.tsx), light enough to see what they are about.
 */
export const scrim = { light: 'rgba(20,17,15,0.72)', dark: 'rgba(0,0,0,0.78)', sheet: 'rgba(0,0,0,0.4)' } as const;

/** The curtain. Only inside glows and gradients behind posters, never a flat fill or text. */
export const velvet = '#5A0F1C';

/** Hairline edges, the same in both modes: cream round a poster (or a card on the dark), ink round a style's tag. */
export const edge = { cream: 'rgba(246,239,228,0.32)', ink: 'rgba(20,17,15,0.3)' } as const;

/** One hue per style: its tag, the picker's room tint, the full stop of its name. Used when the genres table has none. */
export const channel: Record<string, string> = {
  nature: '#7FC46B', roast: '#FF5A4D', tiktokvoice: '#5CB8FF', recap: '#FF8A3D', story: '#B79CFF', oneline: '#F6EFE4',
};
/** A style with no colour anywhere (a new engine style): warm grey, still light enough for ink letters on it. */
export const defaultChannel = '#A69E94';

/**
 * Screen options for the status bar text. Expo Go's Info.plist sets UIViewControllerBasedStatusBarAppearance to NO,
 * and react-native-screens answers the option there with a red error, so in Expo Go it is left out and iOS picks.
 */
export const statusBar = (style: 'light' | 'dark') => (isRunningInExpoGo() ? {} : { statusBarStyle: style });
/**
 * The same, for a style that may be 'auto' (the scheme's own). Android's screens read 'auto' as white text whatever the
 * scheme, so there it is what iOS's 'auto' picks. A hook, so the scheme is an input: the React Compiler keeps a plain
 * call's answer for the same arguments, and a change of scheme would never reach the bar.
 */
export function useStatusBar(style: 'light' | 'dark' | 'auto') {
  const dark = useColorScheme() === 'dark';
  return isRunningInExpoGo() ? {} : { statusBarStyle: Platform.OS === 'android' && style === 'auto' ? (dark ? 'light' : 'dark') : style };
}

/**
 * `display`: Nunito Black, for the brand only: the wordmark's kin, the dot's big words, countdown and score digits.
 * `title` / `strong` / `label`: Plus Jakarta Sans ExtraBold, Bold and SemiBold, for every title, card, button and
 * label (the names are the files' PostScript names). Body text is SF Pro. `billing`: League Gothic, words printed on a poster.
 */
export const fonts = {
  display: 'Nunito-Black', billing: 'LeagueGothic-Regular',
  title: 'PlusJakartaSans-ExtraBold', strong: 'PlusJakartaSans-Bold', label: 'PlusJakartaSans-SemiBold',
} as const;
/** Nunito Black's own line in em: its top above the baseline, its foot below. The dot and the countdown are placed by it. */
export const displayLine = { above: 1.011, below: 0.353, height: 1.364 } as const;

/**
 * The display face at any size, safe from clipping. The font's own line is 1.364 em, and iOS shaves the glyph tops of
 * any line set shorter, so the line is 1.37 em and a negative top margin pulls the words back up to where a 1 em line
 * would put them (stacked lines come out about 0.98 em apart). `scale` is the Dynamic Type multiplier in effect, so
 * the margin grows with the text. Put the result on a Text; the Text and BigWords primitives already do.
 */
export const displayType = (fontSize: number, scale = 1) => ({
  fontFamily: fonts.display,
  fontSize,
  lineHeight: Math.ceil(fontSize * 1.37),
  letterSpacing: -fontSize / 64,
  marginTop: -Math.round(fontSize * scale * 0.39),
});

/**
 * Font size, line height and tracking in pt: the whole scale, nothing set off it. Display sizes use Nunito Black.
 * `hero` (a page's title), `heading` (a tab's or section's title), `title` (a card's or row's name), `button` and
 * `label` (small caps over a group; write it in capitals) use Plus Jakarta Sans. `body`, `subhead`, `caption` are SF Pro.
 */
export const type = {
  hero: { fontFamily: fonts.title, fontSize: 34, lineHeight: 40, letterSpacing: -0.8 },
  heading: { fontFamily: fonts.title, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  button: { fontFamily: fonts.strong, fontSize: 17, lineHeight: 22, letterSpacing: 0 },
  label: { fontFamily: fonts.label, fontSize: 13, lineHeight: 18, letterSpacing: 1 },
  display: { fontSize: 64, lineHeight: 88, letterSpacing: -1 },
  displayMedium: { fontSize: 48, lineHeight: 66, letterSpacing: -1 },
  displaySmall: { fontSize: 34, lineHeight: 47, letterSpacing: -0.5 },
  title: { fontFamily: fonts.strong, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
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
/** `card`: anything you tap as one unit (a shot, a photo, a sheet). `tile`: a thumbnail, or a field inside a card. */
export const radius = { poster: 8, tile: 12, card: 24, pill: 999 } as const;

/**
 * The one shadow, under a card that floats over the page. Ink at 8%, lit from above. None in dark mode: surfaces get
 * lighter instead. Android draws no shadow* props: the same shadow as a boxShadow there (its blur is twice iOS's radius).
 */
export const shadow = Platform.select({
  android: { boxShadow: '0 8px 48px rgba(20, 17, 15, 0.08)' },
  default: { shadowColor: '#14110F', shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } },
} as const);
/** Every control is one of these heights in pt: the main button, a grey pill or field, a chip. */
export const control = { main: 56, pill: 48, chip: 36 } as const;

/**
 * Content cuts, objects spring. Springs go to withSpring as they are (mass 1: Reanimated 4 defaults to mass 4);
 * pass a flick's velocity in with them. Nothing a tap starts runs longer than 300 ms.
 */
export const motion = {
  /** Touch-down: scale to 0.96 in 80 ms. The Press primitive does this; nothing else should need it. */
  press: { ms: 80, scale: 0.96 },
  /** Press out, snaps, page settles: no overshoot, settles in about 200 ms. */
  snap: { stiffness: 420, damping: 34, mass: 1 },
  /** Objects landing (a clip joining the stack, a stamp, a poster coming forward): one small overshoot. */
  object: { stiffness: 260, damping: 20, mass: 1 },
  /** The one ease-out curve, for withTiming and entering/exiting builders. */
  ease: Easing.bezier(0.22, 1, 0.36, 1),
  /** The same curve for CSS transitions (transitionTimingFunction). */
  easeCss: cubicBezier(0.22, 1, 0.36, 1),
  /** Content swaps: words, labels, counts. */
  swapMs: 140,
  /** Screen-level changes. */
  screenMs: 240,
} as const;

const ForceDark = createContext(false);

/** Everything inside uses the dark set (video surfaces and posters), whatever the system scheme. */
export function OnVideo({ children }: { children: ReactNode }) {
  return createElement(ForceDark.Provider, { value: true }, children);
}

export function useTheme(): { colors: Colors; isDark: boolean } {
  const scheme = useColorScheme();
  const isDark = useContext(ForceDark) || scheme === 'dark';
  return { colors: isDark ? dark : light, isDark };
}
