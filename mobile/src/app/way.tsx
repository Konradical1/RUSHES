// Where a reel is made: the picture and the ways as rows (components/onboarding/Way.tsx). Opened from Profile >
// Where it's made, and by the style pick the first time a reel is made (`first`): then it is a question, with only the
// ways this phone can make a reel by, and the make goes on once it is answered.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Stage } from '@/components/onboarding/Pictures';
import { WayPicture } from '@/components/onboarding/Way';
import { Button } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Way } from '@/data/types';
import { capital, whyNot } from '@/lib/localreel';
import { stopDay } from '@/lib/make';
import { PREPARE_DAY } from '@/lib/rules';
import { space, useTheme } from '@/theme';

export default function WayScreen() {
  const { me, setMe, job } = useStore();
  const { colors } = useTheme();
  const first = !!useLocalSearchParams<{ first?: string }>().first;
  const insets = useSafeAreaInsets();
  // iOS's header lies over the screen (the status bar and a navigation bar); Android's sits above it.
  const top = Platform.OS === 'ios' ? insets.top + 44 : 0;
  const [way, setWay] = useState<Way>(me.way ?? 'server');
  const cannot = whyNot(way); // a way this phone can't make reels by says why, on the button
  return (
    <View style={[s.fill, { backgroundColor: colors.bg, paddingTop: top }]}>
      {first && <Stack.Screen options={{ title: 'How to Make Your Reel' }} />}
      <Stage>{(w, h) => <WayPicture w={w} h={h} way={way} onPick={setWay} onlyCan={first} />}</Stage>
      <View style={[s.controls, { paddingBottom: insets.bottom + space.s }]}>
        <Button
          title={cannot ? capital(cannot) : 'Use this'}
          disabled={!!cannot}
          onPress={() => {
            // A best make still sending its picks would go on sending them after the switch: not while it does.
            if (way !== 'server' && job && !job.local && job.status === 'uploading') {
              return Alert.alert('A reel is being made', "The reel you already started finishes on our server first. Change this once its clips are sent.");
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
  controls: { paddingHorizontal: space.side, paddingTop: space.m },
});
