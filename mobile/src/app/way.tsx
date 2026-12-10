// Profile > Where it's made: the same picture and switch as onboarding's page (components/onboarding/Way.tsx).
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Stage } from '@/components/onboarding/Pictures';
import { WayPicture, WAYS } from '@/components/onboarding/Way';
import { Button, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Way } from '@/data/types';
import { FIXED_MAX_SCALE, space, type, useTheme } from '@/theme';

export default function WayScreen() {
  const { me, setMe } = useStore();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const top = insets.top + 44; // the header lies over the screen: the status bar and a navigation bar
  const [way, setWay] = useState<Way>(me.way ?? 'server');
  const ready = WAYS[way].ready;
  return (
    <View style={[s.fill, { backgroundColor: colors.bg, paddingTop: top }]}>
      <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>{WAYS[way].line}</Text>
      <Stage>{(w, h) => <WayPicture w={w} h={h} way={way} onPick={setWay} />}</Stage>
      <View style={[s.controls, { paddingBottom: insets.bottom + space.s }]}>
        <Button
          title={ready ? 'Use this' : 'Coming soon'}
          disabled={!ready}
          onPress={() => {
            setMe({ way });
            router.back();
          }}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  // Room for three lines whichever way is shown, so the picture keeps its size as the switch changes.
  line: { paddingHorizontal: space.side, paddingTop: space.xl, minHeight: space.xl + type.body.lineHeight * 3, textAlign: 'center' },
  controls: { paddingHorizontal: space.side, paddingTop: space.m },
});
