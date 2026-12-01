import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AppState, Pressable, Text as RNText, ScrollView, StyleSheet, useWindowDimensions, View,
  type StyleProp, type TextProps as RNTextProps, type ViewStyle,
} from 'react-native';
// The native tabs docs point here: unlike react-native-safe-area-context, its insets include the tab bar.
import { SafeAreaView } from 'react-native-screens/experimental';

import type { User } from '@/data/types';
import { tap } from '@/lib/feedback';
import { formatCountdown, nextPremiere } from '@/lib/premiere';
import { DISPLAY_MAX_SCALE, fonts, light, radius, space, type, useTheme, type ColorToken, type TypeVariant } from '@/theme';

const isDisplay = (v: TypeVariant) => v.startsWith('display');

// ---------- Text ----------

export type TextProps = RNTextProps & { variant?: TypeVariant; color?: ColorToken };

/** Themed text. Display variants use TikTok Sans and cap Dynamic Type at 1.15x; the rest scale freely. */
export function Text({ variant = 'body', color = 'text', style, ...rest }: TextProps) {
  const { colors } = useTheme();
  const display = isDisplay(variant);
  return (
    <RNText
      maxFontSizeMultiplier={display ? DISPLAY_MAX_SCALE : undefined}
      {...rest}
      style={[type[variant], display ? s.display : variant === 'title' ? s.title : null, { color: colors[color] }, style]}
    />
  );
}

// ---------- Button ----------

export type ButtonProps = {
  title: string;
  onPress: () => unknown; // may return a promise; the button stays locked until it settles
  variant?: 'main' | 'quiet';
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * `main`: the one full-width orange pill per screen, 56 pt. `quiet`: plain text, 44 pt tap target.
 * Both give a light haptic and ignore presses while the last one is still running (plus 600 ms).
 */
export function Button({ title, onPress, variant = 'main', disabled = false, accessibilityHint, style }: ButtonProps) {
  const { colors } = useTheme();
  const busy = useRef(false);
  const main = variant === 'main';

  const press = async () => {
    if (busy.current || disabled) return;
    busy.current = true;
    tap();
    try {
      await onPress();
    } finally {
      setTimeout(() => (busy.current = false), 600);
    }
  };

  return (
    <Pressable
      onPress={press}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        main ? [s.main, { backgroundColor: colors.accent }] : s.quiet,
        pressed && s.pressed,
        disabled && s.disabled,
        style,
      ]}
    >
      <RNText maxFontSizeMultiplier={1.4} style={[s.label, { color: main ? colors.onAccent : colors.text }]}>
        {title}
      </RNText>
    </Pressable>
  );
}

// ---------- Avatar ----------

/** Coloured circle with the first letter of the username. Decorative: label the control around it. */
export function Avatar({ user, size = 40 }: { user: Pick<User, 'username' | 'color'>; size?: number }) {
  const letter = user.username.match(/[\p{L}\p{N}]/u)?.[0]?.toLowerCase() ?? '?';
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: user.color, alignItems: 'center', justifyContent: 'center' }}
    >
      <RNText allowFontScaling={false} style={{ fontFamily: fonts.display, fontSize: size * 0.48, lineHeight: size * 0.6, color: light.text }}>
        {letter}
      </RNText>
    </View>
  );
}

// ---------- BigWords ----------

export type BigWordsProps = {
  words: string[]; // e.g. ['film.', 'cut.', 'premiere.']; forced to lowercase
  variant?: 'display' | 'displayMedium' | 'displaySmall';
  color?: ColorToken;
  style?: StyleProp<ViewStyle>;
};

/** The huge lowercase words. The last full stop is the orange dot. Static; onboarding animates its own. */
export function BigWords({ words, variant = 'display', color = 'text', style }: BigWordsProps) {
  const { colors } = useTheme();
  const last = words.length - 1;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={words.join(' ')} style={[s.words, style]}>
      {words.map((raw, i) => {
        const word = raw.toLowerCase();
        const dotted = i === last && word.endsWith('.');
        return (
          <Text key={i} variant={variant} color={color} style={{ marginRight: type[variant].fontSize * 0.22 }}>
            {dotted ? word.slice(0, -1) : word}
            {dotted && <RNText style={{ color: colors.accent }}>.</RNText>}
          </Text>
        );
      })}
    </View>
  );
}

// ---------- Countdown ----------

export type CountdownProps = {
  to?: number; // epoch ms; defaults to the next 21:00 premiere
  size?: number; // font size in pt, default 64
  color?: string; // default accent orange
  style?: StyleProp<ViewStyle>;
};

/** Time left in fixed-width digit boxes, recomputed from the clock every second and on return to the app. */
export function Countdown({ to, size = 64, color, style }: CountdownProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    const sub = AppState.addEventListener('change', () => setNow(Date.now()));
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  const left = Math.max(0, (to ?? nextPremiere(new Date(now)).getTime()) - now);
  const fs = size * Math.min(fontScale, size >= type.displaySmall.fontSize ? DISPLAY_MAX_SCALE : 1.6);
  const mins = Math.ceil(left / 60_000);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const label = `${mins >= 60 ? `${plural(Math.floor(mins / 60), 'hour')} ` : ''}${plural(mins % 60, 'minute')} left`;

  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={label} style={[s.row, style]}>
      {formatCountdown(left).split('').map((ch, i) => (
        // Boxes are as wide as TikTok Sans's widest digit ('4' is 0.647 em), so no digit is squeezed.
        <View key={i} style={{ width: fs * (ch === ':' ? 0.3 : 0.66), alignItems: 'center' }}>
          <RNText allowFontScaling={false} style={{ fontFamily: fonts.display, fontSize: fs, lineHeight: fs, color: color ?? colors.accent }}>
            {ch}
          </RNText>
        </View>
      ))}
    </View>
  );
}

// ---------- Screen ----------

export type ScreenProps = {
  children: ReactNode;
  edges?: ('top' | 'bottom' | 'left' | 'right')[]; // safe-area edges to pad, default top and bottom
  scroll?: boolean; // wrap in a ScrollView so huge Dynamic Type never clips
  padded?: boolean; // 20 pt side padding, default true
  style?: StyleProp<ViewStyle>;
};

/** Themed, safe-area screen container. Inside a tab, the bottom edge sits above the tab bar. */
export function Screen({ children, edges = ['top', 'bottom'], scroll = false, padded = true, style }: ScreenProps) {
  const { colors } = useTheme();
  const pad = padded ? s.padded : null;
  return (
    <SafeAreaView
      edges={Object.fromEntries(edges.map((e) => [e, true]))}
      style={[{ flex: 1, backgroundColor: colors.bg }, !scroll && pad, style]}
    >
      {scroll ? (
        <ScrollView contentContainerStyle={[s.grow, pad]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  display: { fontFamily: fonts.display },
  title: { fontWeight: '700' },
  main: { minHeight: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, paddingVertical: space.s, alignSelf: 'stretch' },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.m },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  label: { fontSize: type.body.fontSize, lineHeight: type.body.lineHeight, fontWeight: '600', textAlign: 'center' },
  words: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center' },
  grow: { flexGrow: 1 },
  padded: { paddingHorizontal: space.side },
});
