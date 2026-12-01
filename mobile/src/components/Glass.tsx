import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable } from 'expo-glass-effect';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui';
import { tap } from '@/lib/feedback';
import { FIXED_MAX_SCALE, radius, space, videoChrome } from '@/theme';

const glassAvailable = isGlassEffectAPIAvailable();

type GlassProps = { interactive?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode };

/** Liquid glass for controls over video, or a dark blur where glass is missing or Reduce Transparency is on. Never fade it with opacity. */
export function Glass({ interactive = false, style, children }: GlassProps) {
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceTransparencyEnabled().then(setReduceTransparency, () => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduceTransparency);
    return () => sub.remove();
  }, []);

  return glassAvailable && !reduceTransparency ? (
    // The ink tint keeps cream text and orange digits readable over a bright or orange frame, where untinted glass turns clear.
    <GlassView colorScheme="dark" tintColor={`${videoChrome.bg}A6`} isInteractive={interactive} style={style}>
      {children}
    </GlassView>
  ) : (
    <BlurView tint="systemThinMaterialDark" style={[style, s.clip]}>
      {children}
    </BlurView>
  );
}

type GlassButtonProps = {
  label: string; // VoiceOver label
  icon?: SFSymbol;
  title?: string; // visible text; makes it a pill instead of a round button
  iconColor?: string; // the text stays cream: red text on glass over a bright frame falls under 4.5:1
  onPress: () => void;
};

/**
 * A 52 pt round glass icon button, or a glass pill when it has a title. A plain Pressable, not Press: interactive glass
 * answers the finger natively, and Press's scale (or its dimming with Reduce Motion) would fight it.
 */
export function GlassButton({ label, icon, title, iconColor = videoChrome.text, onPress }: GlassButtonProps) {
  return (
    <Pressable
      onPressIn={tap}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Glass interactive style={title ? s.pill : s.round}>
        {icon && <SymbolView name={icon} size={title ? 17 : 22} weight="semibold" tintColor={iconColor} />}
        {title && (
          <Text maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.title}>
            {title}
          </Text>
        )}
      </Glass>
    </Pressable>
  );
}

const s = StyleSheet.create({
  clip: { overflow: 'hidden' },
  round: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  pill: {
    minHeight: 44, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s,
  },
  title: { fontWeight: '600' },
});
