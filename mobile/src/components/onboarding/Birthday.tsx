import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { StyleSheet } from 'react-native';

import { space, useTheme } from '@/theme';

/** Onboarding's birthday: iOS's wheels. Android types it in (Birthday.android.tsx), so `onChange` can get null there. */
export function Birthday({ value, onChange }: { value: Date; onChange: (date: Date | null) => void }) {
  const { isDark } = useTheme();
  return (
    <Host matchContents={{ vertical: true }} alignment="top" colorScheme={isDark ? 'dark' : 'light'} style={s.wheels}>
      <DatePicker
        title="Birthday"
        selection={value}
        range={{ start: new Date(1900, 0, 1), end: new Date() }}
        displayedComponents={['date']}
        onDateChange={onChange}
        modifiers={[datePickerStyle('wheel'), labelsHidden()]}
      />
    </Host>
  );
}

/** How the page asks for it, in its line and the button's hint. */
export const ASK = 'Turn the wheels to your birthday';

const s = StyleSheet.create({
  wheels: { alignSelf: 'stretch', marginHorizontal: space.side },
});
