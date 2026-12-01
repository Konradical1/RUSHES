import { useEffect, useRef, useState } from 'react';
import {
  AppState, Pressable, Text as RNText, StyleSheet, useWindowDimensions, View,
  type StyleProp, type TextProps as RNTextProps, type ViewStyle,
} from 'react-native';

import type { User } from '@/data/types';
import { tap } from '@/lib/feedback';
import { formatCountdown, nextPremiere } from '@/lib/premiere';
import { DISPLAY_MAX_SCALE, fonts, light, radius, space, type, useTheme, type ColorToken, type TypeVariant } from '@/theme';

const isDisplay = (v: TypeVariant) => v.startsWith('display');

// ---------- Text ----------

type TextProps = RNTextProps & { variant?: TypeVariant; color?: ColorToken };

/** Themed text. Display variants use TikTok Sans and cap Dynamic Type at 1.15x; the rest scale freely. */
export function Text({ variant = 'body', color = 'text', style, ...rest }: TextProps) {
  const { colors } = useTheme();
  const display = isDisplay(variant);
  return (
    <RNText
      maxFontSizeMultiplier={display ? DISPLAY_MAX_SCALE : undefined}
      {...rest}
      style={[type[variant], display && s.display, { color: colors[color] }, style]}
    />
  );
}

// ---------- Button ----------

type ButtonProps = {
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

type BigWordsProps = {
  words: string[]; // e.g. ['film.', 'cut.', 'premiere.']; forced to lowercase
  variant?: 'display' | 'displayMedium' | 'displaySmall';
  style?: StyleProp<ViewStyle>;
};

/** The huge lowercase words. The last full stop is the orange dot. Static; onboarding animates its own. */
export function BigWords({ words, variant = 'display', style }: BigWordsProps) {
  const { colors } = useTheme();
  const last = words.length - 1;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={words.join(' ')} style={[s.words, style]}>
      {words.map((raw, i) => {
        const word = raw.toLowerCase();
        const dotted = i === last && word.endsWith('.');
        return (
          <Text key={i} variant={variant} style={{ marginRight: type[variant].fontSize * 0.22 }}>
            {dotted ? word.slice(0, -1) : word}
            {dotted && <RNText style={{ color: colors.accent }}>.</RNText>}
          </Text>
        );
      })}
    </View>
  );
}

// ---------- Countdown ----------

/**
 * The clock in epoch ms, read again every 250 ms and on return to the app. A 1 s timer drifts later each tick,
 * so a countdown fed by it skips a second every minute or two.
 */
export function useNow() {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const read = () => setNow(Date.now());
    const id = setInterval(read, 250);
    const sub = AppState.addEventListener('change', read);
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  return now;
}

type CountdownProps = {
  to?: number; // epoch ms; defaults to the next 21:00 premiere
  now?: number; // epoch ms from the caller's useNow, so a caller that sizes or labels around it draws the same second
  size?: number; // font size in pt, default 64
  color?: string; // default orange (accentText: deep orange on the light background, accent in dark and on video)
};

/** Time left in fixed-width digit boxes, recomputed from the clock on every tick. */
export function Countdown({ to, now: given, size = 64, color }: CountdownProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const ticking = useNow();
  const now = given ?? ticking;

  const left = Math.max(0, (to ?? nextPremiere(new Date(now)).getTime()) - now);
  const fs = size * Math.min(fontScale, size >= type.displaySmall.fontSize ? DISPLAY_MAX_SCALE : 1.6);
  const mins = Math.ceil(left / 60_000);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const label = `${mins >= 60 ? `${plural(Math.floor(mins / 60), 'hour')} ` : ''}${plural(mins % 60, 'minute')} left`;

  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={label} style={s.row}>
      {formatCountdown(left).split('').map((ch, i) => (
        // Boxes are as wide as TikTok Sans's widest digit ('4' is 0.647 em), so no digit is squeezed.
        <View key={i} style={{ width: fs * (ch === ':' ? 0.3 : 0.66), alignItems: 'center' }}>
          <RNText allowFontScaling={false} style={{ fontFamily: fonts.display, fontSize: fs, lineHeight: fs, color: color ?? colors.accentText }}>
            {ch}
          </RNText>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  display: { fontFamily: fonts.display },
  main: { minHeight: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, paddingVertical: space.s, alignSelf: 'stretch' },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.m },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  label: { fontSize: type.body.fontSize, lineHeight: type.body.lineHeight, fontWeight: '600', textAlign: 'center' },
  words: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center' },
});
