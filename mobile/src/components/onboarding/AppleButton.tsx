import { AppleAuthenticationButton, AppleAuthenticationButtonStyle, AppleAuthenticationButtonType } from 'expo-apple-authentication';
import { StyleSheet, View } from 'react-native';

import { control, useTheme } from '@/theme';

/**
 * Apple's own Continue with Apple button, keyed by scheme: its colours are set when it is made. `waiting` while a sign
 * in runs. Android has none (AppleButton.android.tsx), so expo-apple-authentication is never loaded there.
 */
export function AppleButton({ onPress, waiting }: { onPress: () => void; waiting: boolean }) {
  const { isDark } = useTheme();
  return (
    <View pointerEvents={waiting ? 'none' : 'auto'} style={waiting && s.waiting}>
      <AppleAuthenticationButton
        key={isDark ? 'dark' : 'light'}
        buttonType={AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={isDark ? AppleAuthenticationButtonStyle.WHITE : AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={control.main / 2}
        onPress={onPress}
        style={s.apple}
      />
    </View>
  );
}

const s = StyleSheet.create({
  apple: { height: control.main, alignSelf: 'stretch' },
  waiting: { opacity: 0.4 },
});
