import { SymbolView as Native } from 'expo-symbols';

import type { SymbolProps } from '@/components/symbols';

export type { SymbolName } from '@/components/symbols';

/** An SF Symbol, as expo-symbols draws it. Android has its own file (Symbol.android.tsx); names come from symbols.ts. */
export function SymbolView(props: SymbolProps) {
  return <Native {...props} />;
}
