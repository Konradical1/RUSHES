import { StyleSheet } from 'react-native';

import type { MenuPickerProps } from '@/components/MenuPicker';
import { showSheet } from '@/components/Sheet';
import { SymbolView } from '@/components/Symbol';
import { Press, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

/** Android: the chosen value and a down chevron; a tap lists the values in a choice sheet. */
export function MenuPicker<T extends string>({ label, options, selection, onChange }: MenuPickerProps<T>) {
  const { colors } = useTheme();
  const chosen = options.find((o) => o.value === selection)?.label ?? '';
  const open = () =>
    showSheet({ title: label, options: [...options.map((o) => o.label), 'Cancel'], cancelButtonIndex: options.length }, (i) => {
      const o = options[i];
      if (o && o.value !== selection) onChange(o.value);
    });
  return (
    <Press onPress={open} accessibilityLabel={`${label}, ${chosen}`} accessibilityHint="Lists the choices" style={s.row}>
      <Text color="textMuted" maxFontSizeMultiplier={2.5}>{chosen}</Text>
      <SymbolView name="chevron.down" size={13} tintColor={colors.textMuted} />
    </Press>
  );
}

const s = StyleSheet.create({
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
