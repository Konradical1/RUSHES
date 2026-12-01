import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isLocked, REEL_GONE, ReelPage } from '@/components/home/ReelPage';
import { BigWords, Screen, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { space, useTheme } from '@/theme';

/** One reel full screen, opened from the reel grids. Same overlay and lock as Home. */
export default function ReelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { reels, demo } = useStore();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(true);
  const reel = reels.find((r) => r.id === id);

  if (!reel) {
    return (
      <Screen style={{ justifyContent: 'center', gap: space.m }}>
        <Stack.Screen options={{ headerTintColor: colors.text }} />
        <BigWords words={['not', 'here.']} />
        <Text color="textMuted">{REEL_GONE}</Text>
      </Screen>
    );
  }

  const locked = isLocked(reel, demo);
  return (
    <>
      <Stack.Screen options={{ statusBarStyle: 'light' }} />
      <ReelPage
        reel={reel}
        height={height}
        insets={insets}
        near
        active
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        locked={locked}
      />
    </>
  );
}
