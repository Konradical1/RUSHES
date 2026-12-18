import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';

import { useTheme } from '@/theme';

export type MenuPickerProps<T extends string> = {
  label: string;
  options: { value: T; label: string }[];
  selection: T;
  onChange: (value: T) => void;
};

/**
 * One of a few values, shown as the chosen one at the end of a settings row: iOS's own menu picker. Android has no
 * SwiftUI, so it opens a choice sheet there (MenuPicker.android.tsx).
 */
export function MenuPicker<T extends string>({ label, options, selection, onChange }: MenuPickerProps<T>) {
  const { colors, isDark } = useTheme();
  return (
    <Host matchContents colorScheme={isDark ? 'dark' : 'light'} alignment="trailing">
      <Picker label={label} selection={selection} onSelectionChange={onChange} modifiers={[pickerStyle('menu'), tint(colors.textMuted)]}>
        {options.map((o) => (
          <Text key={o.value} modifiers={[tag(o.value)]}>
            {o.label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}
