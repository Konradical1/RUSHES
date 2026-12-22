import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, PixelRatio, Platform, Pressable, Text as RNText, ScrollView, StyleSheet, useWindowDimensions, View,
  type PressableProps, type StyleProp, type TextProps as RNTextProps, type ViewStyle,
} from 'react-native';
import Animated, {
  Easing, LayoutAnimationConfig, useAnimatedProps, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay,
  withRepeat, withSequence, withTiming, type EntryAnimationsValues, type ExitAnimationsValues, type WithTimingConfig,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { FLAME_FRAMES, FLAME_INNER, FLAME_LOOP_MS, FLAME_OUTER, FLAME_REST, FLAME_SPARK, FLAME_VIEWBOX } from '@/components/flame';
import { reelTime, usePhoto } from '@/data/store';
import type { User } from '@/data/types';
import { tap } from '@/lib/feedback';
import { formatCountdown } from '@/lib/time';
import { control, DISPLAY_MAX_SCALE, displayLine, displayType, FIXED_MAX_SCALE, light, motion, radius, space, type, useTheme, type ColorToken, type TypeVariant } from '@/theme';

const isDisplay = (v: TypeVariant) => v.startsWith('display');

/** Where a saved reel or print goes, in words: iOS's Photos app. Android has no one app by that name. */
export const SAVED_TO = Platform.OS === 'ios' ? 'Photos' : 'your phone';
/** A react-native-view-shot width or height that comes out as `px` pixels: iOS counts in points, Android in pixels. */
export const capturePx = (px: number) => (Platform.OS === 'android' ? px : px / PixelRatio.get());
/** Where more clips come from, in words: iOS's camera roll. Android's are picked from the phone (lib/roll.ts). */
export const FROM_ROLL = Platform.OS === 'ios' ? 'from your camera roll' : 'from your phone';
export const ADD_FROM_ROLL = Platform.OS === 'ios' ? 'Add from camera roll' : 'Add from your phone';

// ---------- Text ----------

type TextProps = RNTextProps & { variant?: TypeVariant; color?: ColorToken };

/**
 * Themed text. Display variants are Nunito Black, capped at 1.15x Dynamic Type, and set with `displayType`: a line
 * tall enough that glyph tops are never clipped, pulled back up by a negative top margin. For a display size off
 * the scale pass `style={{ fontSize }}`; a `marginTop` in `style` is added to the built-in one. Other variants are
 * SF Pro and scale freely.
 */
export function Text({ variant = 'body', color = 'text', style, ...rest }: TextProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  if (!isDisplay(variant)) return <RNText {...rest} style={[type[variant], { color: colors[color] }, style]} />;

  const flat = StyleSheet.flatten(style) ?? {};
  const cap = rest.allowFontScaling === false ? 1 : (rest.maxFontSizeMultiplier ?? DISPLAY_MAX_SCALE);
  const set = displayType(flat.fontSize ?? type[variant].fontSize, Math.min(fontScale, cap));
  const above = flat.marginTop ?? flat.marginVertical ?? flat.margin;
  return (
    <RNText
      maxFontSizeMultiplier={DISPLAY_MAX_SCALE}
      {...rest}
      style={[{ color: colors[color] }, style, set, { marginTop: set.marginTop + (typeof above === 'number' ? above : 0) }]}
    />
  );
}

// ---------- Press ----------

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type PressProps = Omit<PressableProps, 'style' | 'children'> & {
  /** Light haptic on touch-down. Default true; turn it off when the press fires its own on touch-down. */
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/** In a scroll view a touch waits this long before it counts as a press, as UIKit's do: a scroll that starts on a row neither buzzes nor shrinks it. */
const LIST_DELAY = 100;

/**
 * The one pressable. It shrinks to 0.96 the moment a finger lands, on the UI thread (no JavaScript in between), gives
 * a light haptic on touch-down and calls `onPress` on release. Inside a scroll view both wait LIST_DELAY ms, and a
 * scroll that starts in that time cancels them. No locks: guard a double fire with your own state. Takes every
 * Pressable prop (hitSlop, onLongPress, accessibility props); the role defaults to button, so give it an
 * `accessibilityLabel` and at least 44 pt. With Reduce Motion it dims instead of shrinking.
 */
export function Press({ haptic = true, disabled, onPressIn, onPressOut, accessibilityState, style, ...rest }: PressProps) {
  const reduced = useReducedMotion();
  const inList = useContext(ScrollView.Context) != null;
  const [down, setDown] = useState(false); // in a scroll view: pressed, after the wait
  const look = disabled ? s.disabled
    : inList ? (reduced ? { ...pressDim, opacity: down ? 0.6 : 1 } : { ...pressShrink, transform: [{ scale: down ? motion.press.scale : 1 }] })
    : reduced ? pressDim : pressShrink;
  return (
    <AnimatedPressable
      accessibilityRole="button"
      unstable_pressDelay={inList ? LIST_DELAY : undefined}
      {...rest}
      disabled={disabled}
      accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
      onPressIn={(e) => {
        if (inList) setDown(true);
        if (haptic) tap();
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (inList) setDown(false);
        onPressOut?.(e);
      }}
      style={[look, style]}
    />
  );
}

// Reanimated's ':active' selector: the native side swaps the value while a finger is down, with no round trip. It
// can't wait, so in a scroll view Press swaps the value itself, from the delayed press-in.
const pressShrink = {
  transform: { default: [{ scale: 1 }], ':active': [{ scale: motion.press.scale }] },
  transitionProperty: 'transform',
  transitionDuration: motion.press.ms,
  transitionTimingFunction: motion.easeCss,
} as const;
const pressDim = {
  opacity: { default: 1, ':active': 0.6 },
  transitionProperty: 'opacity',
  transitionDuration: motion.press.ms,
} as const;

// ---------- Button ----------

type ButtonProps = {
  title: string;
  onPress: () => unknown; // may return a promise: the button takes no presses until it settles
  variant?: 'main' | 'grey' | 'quiet';
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  /** After the title, in the same row: `<Wave />` on Nudge. Not read out; the title is the label. */
  after?: ReactNode;
};

/**
 * `main`: the one full-width orange pill per screen, 56 pt. `grey`: a full-width grey pill, 48 pt, for the second
 * thing a card or page offers. `quiet`: plain orange text, 44 pt tap target.
 * Sentence-case titles that say what the button does. While an async `onPress` is pending the button ignores presses
 * and a spinner stands in for its title, in the same box; a synchronous one can be pressed again at once, so make the
 * action safe to repeat.
 */
export function Button({ title, onPress, variant = 'main', disabled = false, accessibilityHint, style, after }: ButtonProps) {
  const { colors } = useTheme();
  const [pending, setPending] = useState(false);
  const main = variant === 'main';
  const grey = variant === 'grey';
  const ink = main ? colors.onAccent : grey ? colors.text : colors.accentText;

  const press = () => {
    const result = onPress();
    if (result instanceof Promise) {
      setPending(true);
      result.finally(() => setPending(false));
    }
  };

  return (
    <Press
      onPress={press}
      disabled={disabled || pending}
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: pending }}
      style={[main ? [s.main, { backgroundColor: colors.accent }] : grey ? [s.grey, { backgroundColor: colors.fill }] : s.quiet, pending && !disabled && s.pending, style]}
    >
      {/* Still laid out while the spinner shows, so the button keeps its size. */}
      <View style={[s.titled, pending && s.hidden]}>
        <RNText maxFontSizeMultiplier={FIXED_MAX_SCALE} style={[s.label, { color: ink }]}>
          {title}
        </RNText>
        {after}
      </View>
      {pending && <ActivityIndicator color={ink} style={StyleSheet.absoluteFill} />}
    </Press>
  );
}

// ---------- Wave and Flame ----------

// Four quick waves from the wrist, then a rest, every 2.4 s.
const waving = {
  animationName: {
    '0%': { transform: [{ rotate: '0deg' }] },
    '8%': { transform: [{ rotate: '16deg' }] },
    '16%': { transform: [{ rotate: '-10deg' }] },
    '24%': { transform: [{ rotate: '16deg' }] },
    '32%': { transform: [{ rotate: '-6deg' }] },
    '40%': { transform: [{ rotate: '12deg' }] },
    '50%': { transform: [{ rotate: '0deg' }] },
    '100%': { transform: [{ rotate: '0deg' }] },
  },
  animationDuration: 2400,
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
} as const;

/** The waving hand after "Nudge": iOS's own emoji, waving from the wrist. Still under Reduce Motion. Not read out. */
export function Wave({ size = 17 }: { size?: number }) {
  const reduced = useReducedMotion();
  return (
    <Animated.Text
      allowFontScaling={false}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[{ fontSize: size, lineHeight: size * 1.3, transformOrigin: '70% 80%' }, !reduced && waving]}
    >
      👋
    </Animated.Text>
  );
}

const FLAME_CORE = '#FFD23F'; // bulb yellow, by day too: the amber day bulb reads as a shadow inside the orange
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * The streak's fire, drawn frame by frame (components/flame.ts). Lit (a streak of a day or more) it is orange and burns:
 * tongues climb its sides into the tip, the tip pinches off as a spark, and a yellow flame inside does the same a
 * drawing behind. Out, it is a still grey flame. `children` (a profile's number on its disc) sit over it, in place of
 * the inner flame. Still under Reduce Motion and while its screen is not in front. The spark rises above the box; the
 * box is `size` square. Not read out: say the streak on whatever holds it.
 */
export function Flame({ size, lit = true, children }: { size: number; lit?: boolean; children?: ReactNode }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const focused = useIsFocused(); // the tabs stay mounted: no flame burns on one nobody sees
  const live = lit && !reduced && focused;
  const clock = useSharedValue(FLAME_REST);

  useEffect(() => {
    if (!live) {
      clock.set(FLAME_REST); // also stops it
      return;
    }
    clock.set(0);
    clock.set(withRepeat(withTiming(FLAME_FRAMES, { duration: FLAME_LOOP_MS, easing: Easing.linear }), -1));
  }, [live]);

  // A whole number that only changes 12 times a second, so the paths below are only touched then.
  const frame = useDerivedValue(() => Math.floor(clock.get()) % FLAME_FRAMES);
  const outer = useAnimatedProps(() => ({ d: FLAME_OUTER[frame.get()] }));
  const inner = useAnimatedProps(() => ({ d: FLAME_INNER[frame.get()] }));
  const spark = useAnimatedProps(() => ({ d: FLAME_SPARK[frame.get()] }));

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.flame, { width: size, height: size }]}>
      <Svg width={size} height={size * 1.2} viewBox={FLAME_VIEWBOX} style={[s.flameArt, { top: -size * 0.2 }]}>
        <AnimatedPath animatedProps={outer} fill={lit ? colors.accent : colors.fill} />
        {lit && !children && <AnimatedPath animatedProps={inner} fill={FLAME_CORE} />}
        {lit && <AnimatedPath animatedProps={spark} fill={colors.accent} />}
      </Svg>
      {children}
    </View>
  );
}

// ---------- Avatar ----------

/**
 * Their profile picture in a circle; with none (or while it loads) a coloured circle with the first letter of the
 * username. Decorative: label the control around it.
 */
export function Avatar({ user, size = 40 }: { user: Pick<User, 'id' | 'username' | 'color'>; size?: number }) {
  const photo = usePhoto(user.id);
  const letter = user.username.match(/[\p{L}\p{N}]/u)?.[0]?.toLowerCase() ?? '?';
  const fs = size * 0.48;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: user.color, alignItems: 'center', justifyContent: 'center' }}
    >
      {/* Centred on its line, a lowercase letter sits a little low in the circle; the bottom margin lifts it back. */}
      <RNText allowFontScaling={false} style={[displayType(fs), { marginTop: 0, marginBottom: fs * 0.06, letterSpacing: 0, color: light.text }]}>
        {letter}
      </RNText>
      {photo && (
        <Image
          source={{ uri: photo.url, cacheKey: `photo-${user.id}-${photo.at}` }}
          contentFit="cover"
          transition={150}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
        />
      )}
    </View>
  );
}

// ---------- BigWords ----------

type BigWordsProps = {
  words: string[]; // e.g. ['your', 'day.']; forced to lowercase
  variant?: 'display' | 'displayMedium' | 'displaySmall';
  size?: number; // font size in pt, instead of a variant's (a title on a poster)
  dot?: string; // colour of the full stop on the dark set (a style's name takes its colour); default and by day orange
  mascot?: Mascot; // the full stop becomes a Dot that does this
  style?: StyleProp<ViewStyle>;
};

/** The big lowercase words. The last full stop is the orange dot, still unless `mascot` gives it something to do. */
export function BigWords({ words, variant = 'display', size, dot: wanted, mascot, style }: BigWordsProps) {
  const { colors, isDark } = useTheme();
  const dot = isDark ? wanted : undefined; // by day some style colours vanish on cream (one line's is the cream itself)
  const { fontScale } = useWindowDimensions();
  const fontSize = size ?? type[variant].fontSize;
  const k = Math.min(fontScale, DISPLAY_MAX_SCALE); // as Text draws it
  const last = words.length - 1;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={words.join(' ')} style={[s.words, { columnGap: fontSize * 0.22 }, style]}>
      {words.map((raw, i) => {
        const word = raw.toLowerCase();
        const dotted = i === last && word.endsWith('.');
        const text = (
          <Text key={i} variant={variant} style={{ fontSize }}>
            {dotted ? word.slice(0, -1) : word}
            {dotted && !mascot && <RNText style={{ color: dot ?? colors.accent }}>.</RNText>}
          </Text>
        );
        if (!dotted || !mascot) return text;
        return (
          <View key={i} style={s.dotted}>
            {text}
            <Dot size={fontSize * k} line={displayType(fontSize).lineHeight * k} color={dot} mascot={mascot} />
          </View>
        );
      })}
    </View>
  );
}

// ---------- Dot ----------

/** Something for the dot to do: hop, or buzz with two rings. */
export type Mascot = 'hop' | 'buzz';

// Nunito Black's full stop, in em: its advance, and the dot in it, 0.038 in from either side.
const STOP = { advance: 0.272, dot: 0.195, side: 0.038 };

// Each step of a loop: how long it takes, where it ends, its curve. The loops are 1.5 s (Mascot.dc.html).
type Step = [ms: number, to: number, easing?: WithTimingConfig['easing']];
const loop = (steps: Step[]) =>
  withRepeat(withSequence(...steps.map(([duration, to, easing = Easing.linear]) => withTiming(to, { duration, easing }))), -1);

// The hop: ms, lift in em, width, height, curve. Squash, up stretched, down, squashed on landing, round again, rest.
const HOP: [number, number, number, number, WithTimingConfig['easing']][] = [
  [120, 0, 1.25, 0.7, Easing.bezier(0.3, 0.6, 0.4, 1)],
  [330, -0.62, 0.9, 1.12, Easing.bezier(0.2, 0.7, 0.3, 1)],
  [300, 0, 1.3, 0.65, Easing.bezier(0.7, 0, 0.8, 0.4)],
  [120, 0, 1, 1, motion.ease],
  [630, 0, 1, 1, Easing.linear],
];
const BUZZ: Step[] = [...[-3, 3, -3, 3, -3, 3, -3, 3, 0].map((x): Step => [60, x]), [960, 0]];
const RING: Step[] = [[675, 1, motion.ease], [825, 1]]; // 0 to 1: grows to 4.2x as it fades

type DotProps = {
  size: number; // the words' font size as drawn (Dynamic Type included)
  line: number; // their line height as drawn
  color?: string; // default orange
  mascot?: Mascot;
  style?: ComponentProps<typeof Animated.View>['style']; // on the dot's place: scaling it scales the dot from its centre
};

/**
 * The full stop as a view, so it can move: the size of Nunito Black's and on the same baseline. Put it at the end
 * of a row with its words, aligned to the bottom. Still with Reduce Motion.
 */
export function Dot({ size, line, color, mascot, style }: DotProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const lift = useSharedValue(0);
  const wide = useSharedValue(1);
  const tall = useSharedValue(1);
  const shake = useSharedValue(0);
  const ring1 = useSharedValue(0);
  const ring2 = useSharedValue(0);
  const act = reduced ? undefined : mascot;

  useEffect(() => {
    if (act === 'hop') {
      lift.set(loop(HOP.map(([ms, y, , , e]): Step => [ms, y * size, e])));
      wide.set(loop(HOP.map(([ms, , x, , e]): Step => [ms, x, e])));
      tall.set(loop(HOP.map(([ms, , , y, e]): Step => [ms, y, e])));
    }
    if (act === 'buzz') {
      shake.set(loop(BUZZ));
      ring1.set(loop(RING));
      ring2.set(withDelay(180, loop(RING)));
    }
    // Setting a value stops its loop.
    return () => {
      [lift, shake, ring1, ring2].forEach((v) => v.set(0));
      [wide, tall].forEach((v) => v.set(1));
    };
  }, [act, size]);

  const moving = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.get() }, { translateY: lift.get() }, { scaleX: wide.get() }, { scaleY: tall.get() }],
  }));
  const spread1 = useAnimatedStyle(() => ({ opacity: 0.9 * (1 - ring1.get()), transform: [{ scale: 1 + 3.2 * ring1.get() }] }));
  const spread2 = useAnimatedStyle(() => ({ opacity: 0.9 * (1 - ring2.get()), transform: [{ scale: 1 + 3.2 * ring2.get() }] }));

  const d = STOP.dot * size;
  const disc = { position: 'absolute', left: STOP.side * size, width: d, height: d, borderRadius: d / 2 } as const;
  const fill = color ?? colors.accent;
  // The font's own line is centred in the line it is given; the dot dips 0.006 em below the baseline.
  const above = (line - displayLine.height * size) / 2 + (displayLine.below - 0.006) * size;
  return (
    <Animated.View style={[{ width: STOP.advance * size, height: d, marginBottom: above }, style]}>
      {act === 'buzz' && [spread1, spread2].map((spread, i) => (
        <Animated.View key={i} style={[disc, { borderWidth: 2, borderColor: fill }, spread]} />
      ))}
      <Animated.View style={[disc, { backgroundColor: fill }, moving]} />
    </Animated.View>
  );
}

// ---------- The clock and the countdown ----------

// One clock for the whole app. Each tick is aimed at the next whole second, so it cannot drift the way a plain 1 s
// interval does, and every countdown on screen changes in the same frame.
const listeners = new Set<(now: number) => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let offset = 0; // dev tools only (Profile > dev > Home shows): how far the clock is moved; 0 in normal use
/** The clock's time: Date.now(), moved by the dev tools when they are on. */
export const clockNow = () => Date.now() + offset;
/** Dev tools: run the clock from this time of day today (minutes after midnight, to the second), or the real time with null. */
export function setDevClock(minutes: number | null) {
  const d = new Date();
  const next = minutes === null ? 0 : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, Math.round(minutes * 60)).getTime() - d.getTime();
  if (Math.abs(next - offset) < 60_000) return; // already there: don't snap back every render
  offset = next;
  if (listeners.size) {
    clearTimeout(timer);
    tick();
  }
}
const aim = () => {
  timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 10);
};
function tick() {
  const now = clockNow();
  listeners.forEach((tell) => tell(now));
  aim();
}
AppState.addEventListener('change', (state) => {
  if (state !== 'active' || !listeners.size) return;
  clearTimeout(timer);
  tick(); // straight after coming back, not up to a second later
});

/**
 * The time in epoch ms, read from the clock once a second, on the second (and on return to the app). Whatever calls
 * this re-renders every second, so call it in a small leaf component, never in a screen.
 */
export function useNow() {
  const [now, setNow] = useState(clockNow);
  // Only while its screen is in front: the tabs stay mounted, and a countdown ticking (and rolling its seconds digit)
  // on a tab nobody sees still costs the UI thread a frame or two every second, felt as choppy scrolling elsewhere.
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) return;
    setNow(clockNow());
    listeners.add(setNow);
    if (listeners.size === 1) aim();
    return () => {
      listeners.delete(setNow);
      if (!listeners.size) clearTimeout(timer);
    };
  }, [focused]);

  return now;
}

// Box widths in em. Every Nunito Black digit is 0.6 em wide, so none is squeezed and none moves its neighbours.
const DIGIT = 0.62;
const COLON = 0.28;
/** Digits stand 0.72 em above the baseline and nothing hangs below it, so this is the whole height of the ink. */
const DIGIT_HEIGHT = 0.74;

const ROLL = { duration: 120, easing: motion.ease };
// The seconds digit rolls down: the old one leaves downwards as the new one arrives from above.
function rollIn(v: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -0.45 * v.targetHeight }] },
    animations: { opacity: withTiming(1, ROLL), transform: [{ translateY: withTiming(0, ROLL) }] },
  };
}
function rollOut(v: ExitAnimationsValues) {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }] },
    animations: { opacity: withTiming(0, ROLL), transform: [{ translateY: withTiming(0.45 * v.currentHeight, ROLL) }] },
  };
}

type CountdownProps = {
  to?: number; // epoch ms; default the next 21:00, when tonight's reel is ready (reelTime)
  size?: number; // font size in pt, default 64, scaled with Dynamic Type. With `width` it is the largest allowed (default none)
  width?: number; // the digits fill this width whatever the time reads ("08:17:34" or "17:34"), up to `size`
  color?: string; // default orange (accentText: deep orange on the light background, accent in dark and on video)
};

/**
 * Time left, in fixed-width digit boxes, worked out from the clock on every tick. It ticks by itself: the parent
 * does not re-render. Its box is exactly the ink: `Countdown.height(size)` tall with the digits standing on the
 * bottom edge, and `Countdown.width(text, size)` wide. Only the last digit moves (it rolls, unless Reduce Motion is on).
 */
export function Countdown({ to, size, width, color }: CountdownProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const now = useNow();

  const left = Math.max(0, (to ?? reelTime(now)) - now);
  const text = formatCountdown(left);
  const fs = width
    ? Math.min(width / Countdown.width(text, 1), size ?? Infinity)
    : (size ?? 64) * Math.min(fontScale, (size ?? 64) >= type.displaySmall.fontSize ? DISPLAY_MAX_SCALE : 1.6);

  const mins = Math.ceil(left / 60_000);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const label =
    left < 60_000
      ? `${plural(Math.ceil(left / 1000), 'second')} left`
      : `${mins >= 60 ? `${plural(Math.floor(mins / 60), 'hour')} ` : ''}${plural(mins % 60, 'minute')} left`;

  // The line is the font's own height so nothing is clipped. Two negative margins leave a box as tall as the digits with the
  // baseline on its bottom edge. (A fixed height on the box instead would cut the line short and shave the bottoms.)
  const set = displayType(fs);
  const baseline = (set.lineHeight - displayLine.height * fs) / 2 + displayLine.above * fs;
  const glyph = {
    ...set, letterSpacing: 0, color: color ?? colors.accentText,
    marginTop: Countdown.height(fs) - baseline, marginBottom: baseline - set.lineHeight,
  };
  const chars = text.split('');

  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={label} style={s.row}>
      {chars.map((ch, i) => (
        <View key={i} style={{ width: fs * (ch === ':' ? COLON : DIGIT), alignItems: 'center' }}>
          {i === chars.length - 1 && !reduced ? (
            <LayoutAnimationConfig skipEntering>
              <Animated.View key={ch} entering={rollIn} exiting={rollOut} style={s.centre}>
                <RNText allowFontScaling={false} style={glyph}>{ch}</RNText>
              </Animated.View>
            </LayoutAnimationConfig>
          ) : (
            <RNText allowFontScaling={false} style={glyph}>{ch}</RNText>
          )}
        </View>
      ))}
    </View>
  );
}
/** Width in pt of a countdown reading `text` ("08:17:34") at a font size. With size 1 it is the width in em. */
Countdown.width = (text: string, size: number) => size * [...text].reduce((em, ch) => em + (ch === ':' ? COLON : DIGIT), 0);
/** Height in pt of a countdown at a font size. */
Countdown.height = (size: number) => Math.ceil(size * DIGIT_HEIGHT);

const s = StyleSheet.create({
  grey: { minHeight: control.pill, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, paddingVertical: space.s, alignSelf: 'stretch' },
  main: { minHeight: control.main, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, paddingVertical: space.s, alignSelf: 'stretch' },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.m },
  disabled: { opacity: 0.4 },
  pending: { opacity: 1 },
  hidden: { opacity: 0 },
  label: { ...type.button, textAlign: 'center' },
  titled: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  flame: { alignItems: 'center', justifyContent: 'center' },
  flameArt: { position: 'absolute', left: 0 },
  words: { flexDirection: 'row', flexWrap: 'wrap' },
  dotted: { flexDirection: 'row', alignItems: 'flex-end' },
  row: { flexDirection: 'row' },
  centre: { alignItems: 'center' },
});
