import { useEffect, useRef, useState, type RefObject } from 'react';
import { Text as RNText, StyleSheet, TextInput, useWindowDimensions, View, type HostInstance, type TextInputInstance } from 'react-native';

import { Text } from '@/components/ui';
import { usernameProblem } from '@/lib/rules';
import { DISPLAY_MAX_SCALE, fonts, radius, space, useTheme } from '@/theme';
import { useStageRect, type Shape } from './Dot';

const PAD = space.l;

type Props = {
  stage: RefObject<HostInstance | null>;
  value: string;
  onChange: (name: string) => void;
  onSubmit: () => void;
  onJob: (cursor: Shape) => void;
  focusAfter: number; // ms, so the keyboard rises after the dot has landed
};

/**
 * Page 8's username field. The system caret is hidden: the dot is the caret, placed at the end of the
 * typed text (measured by an invisible copy of it). The reason line under it updates as you type.
 */
export function NameField({ stage, value, onChange, onSubmit, onJob, focusAfter }: Props) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const { ref, rect, onLayout } = useStageRect(stage);
  const [textW, setTextW] = useState(0);
  const input = useRef<TextInputInstance>(null);
  const size = Math.round(30 * Math.min(fontScale, DISPLAY_MAX_SCALE));
  const font = { fontFamily: fonts.display, fontSize: size, letterSpacing: -size / 64, color: colors.text };

  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), focusAfter);
    return () => clearTimeout(t);
  }, [focusAfter]);

  useEffect(() => {
    if (!rect) return;
    onJob({ x: rect.x + PAD + Math.min(textW, rect.w - PAD * 2) + 3, y: rect.y + rect.h / 2, w: 3, h: Math.round(size * 1.1) });
  }, [rect, textW, size]);

  return (
    // Measured from both views: when the words above appear, only the outer one's frame changes.
    <View style={s.wrap} onLayout={onLayout}>
      <View ref={ref} onLayout={onLayout} style={[s.field, { backgroundColor: colors.surface, borderColor: colors.line, minHeight: size + 34 }]}>
        <TextInput
          ref={input}
          value={value}
          onChangeText={(t) => onChange(t.toLowerCase())}
          onSubmitEditing={onSubmit}
          caretHidden
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="username-new"
          textContentType="username"
          keyboardType="ascii-capable"
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          allowFontScaling={false}
          accessibilityLabel="Username"
          accessibilityHint="3 to 20 letters, numbers, dots or underscores."
          style={[s.input, font]}
        />
        <RNText
          allowFontScaling={false}
          numberOfLines={1}
          onLayout={(e) => setTextW(e.nativeEvent.layout.width)}
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[s.measure, font]}
        >
          {value}
        </RNText>
      </View>
      <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={1.4} style={s.reason}>
        {usernameProblem(value) ?? ' '}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: space.xl },
  field: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
  input: { paddingHorizontal: PAD, paddingVertical: space.m },
  measure: { position: 'absolute', left: PAD, opacity: 0 },
  reason: { marginTop: space.s, minHeight: 20 },
});
