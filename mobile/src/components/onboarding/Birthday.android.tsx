import { DateTimePicker, Host } from '@expo/ui/jetpack-compose';
import { useRef } from 'react';
import { StyleSheet } from 'react-native';

import { isoDate } from '@/lib/rules';
import { space, useTheme } from '@/theme';

/**
 * Onboarding's birthday on Android: Material's date field, typed in (its guidance for a date far back, a birthday).
 * In the app's two colours, not the wallpaper's. Material reports a day as its UTC midnight; the app's dates are local
 * days (rules.ts isoDate), so it is turned into noon of that day here. Half typed, it reports null.
 */
export function Birthday({ value, onChange }: { value: Date; onChange: (date: Date | null) => void }) {
  const { colors, isDark } = useTheme();
  // The field reports the date it starts with as it mounts: that is not an answer.
  const mounted = useRef(false);
  return (
    <Host
      matchContents={{ vertical: true }}
      colorScheme={isDark ? 'dark' : 'light'}
      // The page's KeyboardAvoidingView makes room for the keyboard; Compose doing it as well would make it twice.
      ignoreSafeAreaKeyboardInsets
      colorOverrides={{
        primary: hex(colors.accentText), onPrimary: hex(colors.onAccent), surface: hex(colors.bg), background: hex(colors.bg),
        onSurface: hex(colors.text), onSurfaceVariant: hex(colors.textMuted), outline: hex(colors.textMuted), error: hex(colors.red),
      }}
      style={s.field}
    >
      <DateTimePicker
        variant="input"
        showVariantToggle={false}
        showTitle={false}
        showHeadline={false}
        initialDate={isoDate(value)}
        selectableDates={{ start: new Date(1900, 0, 1), end: new Date() }}
        color={colors.accentText}
        elementColors={{ containerColor: colors.bg }}
        onDateSelected={(d) => {
          if (!mounted.current) {
            mounted.current = true;
            return;
          }
          onChange(d && new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12));
        }}
      />
    </Host>
  );
}

export const ASK = 'Type in your birthday';

// The theme's solid colours are all #RRGGBB.
const hex = (c: string) => c as `#${string}`;

const s = StyleSheet.create({
  field: { alignSelf: 'stretch', marginHorizontal: space.side },
});
