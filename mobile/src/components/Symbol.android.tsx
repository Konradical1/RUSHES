import { MaterialSymbols_400Regular_Filled } from '@expo-google-fonts/material-symbols/400Regular_Filled';
import { SymbolView as Native } from 'expo-symbols';
import { useWindowDimensions } from 'react-native';

import { MATERIAL, type SymbolProps } from '@/components/symbols';

// expo-symbols loads only the outlined face; an SF `.fill` name is drawn from the filled one (expo-symbols' own font
// package ships it), so a liked heart and a lit star still read as filled.
const FILLED = { name: 'MaterialSymbols_400Regular_Filled', font: MaterialSymbols_400Regular_Filled };

/**
 * The Material Symbol for an SF name (symbols.ts). expo-symbols draws it as a glyph of text, which grows with the
 * system font size while its box does not, so the size is taken back by the font scale and the icon fills its box as
 * an SF Symbol does. Keyed by face: the font is loaded when the view mounts, so a heart turning filled mounts anew.
 */
export function SymbolView({ name, size = 24, style, ...rest }: SymbolProps) {
  const { fontScale } = useWindowDimensions();
  const filled = name.includes('.fill');
  return (
    <Native
      key={filled ? 'filled' : 'outlined'}
      {...rest}
      name={{ android: MATERIAL[name] }}
      weight={filled ? { ios: 'regular', android: FILLED } : undefined}
      size={size / fontScale}
      style={[{ width: size, height: size }, style]}
    />
  );
}
