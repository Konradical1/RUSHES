// Profile > Where it's made: the same picture and switch as onboarding's page (components/onboarding/Way.tsx).
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Stage } from '@/components/onboarding/Pictures';
import { WayPicture, WAYS } from '@/components/onboarding/Way';
import { Button, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Way } from '@/data/types';
import { capital, whyNot } from '@/lib/localreel';
import { stopDay } from '@/lib/make';
import { PREPARE_DAY } from '@/lib/rules';
import { FIXED_MAX_SCALE, space, type, useTheme } from '@/theme';

export default function WayScreen() {
  const { me, setMe, job } = useStore();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const top = insets.top + 44; // the header lies over the screen: the status bar and a navigation bar
  const [way, setWay] = useState<Way>(me.way ?? 'server');
  const cannot = whyNot(way); // a way this phone can't make reels by says why, on the button
  return (
    <View style={[s.fill, { backgroundColor: colors.bg, paddingTop: top }]}>
      <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>{WAYS[way].line}</Text>
      <Stage>{(w, h) => <WayPicture w={w} h={h} way={way} onPick={setWay} />}</Stage>
      <View style={[s.controls, { paddingBottom: insets.bottom + space.s }]}>
        <Button
          title={cannot ? capital(cannot) : 'Use this'}
          disabled={!!cannot}
          onPress={() => {
            // A best make still sending its picks would go on sending them after the switch: not while it does.
            if (way !== 'server' && job && !job.local && job.status === 'uploading') {
              return Alert.alert('A reel is being made', "The reel you already started finishes with best first. Change this once its clips are sent.");
            }
            // Send as you go sends photos ahead of the make: it ends with best, and what it sent is dropped.
            if (way !== 'server' && PREPARE_DAY && me.prepareAt) {
              stopDay();
              setMe({ way, prepareAt: null });
            } else setMe({ way });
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
