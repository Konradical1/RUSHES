// iOS's action sheet and text prompt, and Android's stand-ins for them. ActionSheetIOS and Alert.prompt are iOS only,
// and Android's own alert takes three buttons at most, so on Android a list of choices comes up from the bottom over a
// dimmed app and a prompt is a card with a field, both drawn by <Dialogs />, mounted once in app/_layout.tsx. On iOS
// every call here is the system call it replaced, with the same arguments.
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type AlertButton } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Text } from '@/components/ui';
import { tap } from '@/lib/feedback';
import { control, FIXED_MAX_SCALE, radius, scrim, space, type, useTheme } from '@/theme';

/** As ActionSheetIOS takes them. */
export type SheetOptions = {
  title?: string;
  message?: string;
  options: string[];
  cancelButtonIndex?: number;
  destructiveButtonIndex?: number | number[];
};

type Open =
  | { kind: 'sheet'; sheet: SheetOptions; done: (i: number) => void }
  | { kind: 'prompt'; title: string; message?: string; buttons: AlertButton[]; value: string };

let show: ((o: Open | null) => void) | null = null;

/** Choices from the bottom of the screen. `done` gets the index tapped; on Android, Back or a tap outside is Cancel's. */
export function showSheet(sheet: SheetOptions, done: (i: number) => void) {
  if (Platform.OS === 'ios') return ActionSheetIOS.showActionSheetWithOptions(sheet, done);
  show?.({ kind: 'sheet', sheet, done });
}

/** A question with a one-line answer, `value` typed in already. The chosen button's onPress gets what was typed. */
export function prompt(title: string, message: string | undefined, buttons: AlertButton[], value = '') {
  if (Platform.OS === 'ios') return Alert.prompt(title, message, buttons, 'plain-text', value);
  show?.({ kind: 'prompt', title, message, buttons, value });
}

/**
 * Alert.alert, except that on Android more than two buttons come up as a sheet: its alert shows three at most, in an
 * order of its own (Cancel can land on the right).
 */
export function choose(title: string, message: string | undefined, buttons: AlertButton[]) {
  if (Platform.OS === 'ios' || buttons.length <= 2) return Alert.alert(title, message, buttons);
  const cancel = buttons.findIndex((b) => b.style === 'cancel');
  showSheet(
    {
      title,
      message,
      options: buttons.map((b) => b.text ?? ''),
      cancelButtonIndex: cancel < 0 ? undefined : cancel,
      destructiveButtonIndex: buttons.flatMap((b, i) => (b.style === 'destructive' ? [i] : [])),
    },
    (i) => buttons[i]?.onPress?.(),
  );
}

/** Android: the sheet or prompt that is open, over everything. Nothing on iOS, where the system draws them. */
export function Dialogs() {
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    if (Platform.OS === 'ios') return;
    show = setOpen;
    return () => {
      show = null;
    };
  }, []);
  if (!open) return null;
  const close = () => setOpen(null);
  return open.kind === 'sheet' ? <Choices {...open} close={close} /> : <Ask {...open} close={close} />;
}

// Over the status bar and the gesture bar too: the app is edge to edge.
const MODAL = { transparent: true, visible: true, animationType: 'fade', statusBarTranslucent: true, navigationBarTranslucent: true } as const;

function Choices({ sheet, done, close }: { sheet: SheetOptions; done: (i: number) => void; close: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const cancel = sheet.cancelButtonIndex;
  const red = [sheet.destructiveButtonIndex ?? []].flat();
  // Closed first: `done` may open the next sheet (report, then why).
  const pick = (i: number) => {
    close();
    done(i);
  };
  const dismiss = () => pick(cancel ?? -1);
  const rows = sheet.options.map((label, i) => ({ label, i })).filter(({ i }) => i !== cancel);
  return (
    <Modal {...MODAL} onRequestClose={dismiss}>
      <Pressable onPress={dismiss} accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: scrim.sheet }]} />
      <View accessibilityViewIsModal style={[s.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + space.s }]}>
        {(!!sheet.title || !!sheet.message) && (
          <View style={s.head}>
            {!!sheet.title && <Text variant="subhead" color="textMuted" accessibilityRole="header" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.strong}>{sheet.title}</Text>}
            {!!sheet.message && <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{sheet.message}</Text>}
          </View>
        )}
        {/* A long list (Profile's styles) scrolls inside the sheet, under its title and over Cancel. */}
        <ScrollView bounces={false} style={{ maxHeight: height * 0.6 }}>
          {rows.map(({ label, i }, n) => (
            <Pressable
              key={i}
              onPress={() => pick(i)}
              onPressIn={tap}
              accessibilityRole="button"
              style={({ pressed }) => [s.row, n > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, pressed && { backgroundColor: colors.line }]}
            >
              <Text color={red.includes(i) ? 'red' : 'text'} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {cancel !== undefined && <Button variant="grey" title={sheet.options[cancel]} onPress={dismiss} style={s.cancel} />}
      </View>
    </Modal>
  );
}

function Ask({ title, message, buttons, value, close }: { title: string; message?: string; buttons: AlertButton[]; value: string; close: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(value);
  const cancel = buttons.find((b) => b.style === 'cancel');
  const answers = buttons.filter((b) => b !== cancel);
  const main = answers.find((b) => b.isPreferred) ?? answers.at(-1);
  const press = (b?: AlertButton) => {
    close();
    b?.onPress?.(text);
  };
  return (
    // High on the screen, so the keyboard never covers it.
    <Modal {...MODAL} onRequestClose={() => press(cancel)}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: scrim.sheet }]} />
      <View accessibilityViewIsModal style={[s.card, { backgroundColor: colors.surface, marginTop: insets.top + space.xxl * 2 }]}>
        <Text variant="title" accessibilityRole="header" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{title}</Text>
        {!!message && <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{message}</Text>}
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => press(main)}
          autoFocus
          selectTextOnFocus
          selectionColor={colors.accent}
          returnKeyType="done"
          maxFontSizeMultiplier={FIXED_MAX_SCALE}
          accessibilityLabel={title}
          style={[s.field, { color: colors.text, backgroundColor: colors.bg, borderColor: colors.line }]}
        />
        <View style={s.buttons}>
          {answers.map((b) => (
            <Button key={b.text} title={b.text ?? ''} variant={b === main ? 'main' : 'quiet'} onPress={() => press(b)} />
          ))}
          {cancel && <Button variant="grey" title={cancel.text ?? 'Cancel'} onPress={() => press(cancel)} />}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.s, paddingHorizontal: space.side,
    borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card,
  },
  head: { paddingVertical: space.m, gap: space.xs },
  strong: { fontWeight: '600' },
  row: { minHeight: control.main, justifyContent: 'center' },
  cancel: { marginTop: space.s },
  card: { marginHorizontal: space.side, padding: space.xl, gap: space.m, borderRadius: radius.card },
  // As onboarding's fields: a grey pill's height, the tile corner. The font size only (no line height) keeps the text centred.
  field: {
    minHeight: control.pill, paddingHorizontal: space.l, borderRadius: radius.tile, borderWidth: StyleSheet.hairlineWidth,
    fontSize: type.body.fontSize,
  },
  buttons: { gap: space.s, marginTop: space.xs },
});
