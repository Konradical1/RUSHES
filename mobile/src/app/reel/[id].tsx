import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { isLocked, REEL_GONE, ReelPage } from '@/components/home/ReelPage';
import { BigWords, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { space, statusBar, useTheme } from '@/theme';

/** One reel full screen, opened from the reel grids. Same overlay and lock as Home. */
export default function ReelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { demo } = useStore();
  const reels = useReels();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(true);
  const reel = reels.find((r) => r.id === id);

  if (!reel) {
    return (
      // No background: the stack's theme already paints colors.bg under the bars too.
      <SafeAreaView edges={{ top: true, bottom: true }} style={{ flex: 1, justifyContent: 'center', gap: space.m, paddingHorizontal: space.side }}>
        <Stack.Screen options={{ headerTintColor: colors.text }} />
        <BigWords words={['not', 'here.']} />
        <Text color="textMuted">{REEL_GONE}</Text>
      </SafeAreaView>
    );
  }

  const locked = isLocked(reel, demo);
  return (
    <>
      <Stack.Screen options={statusBar('light')} />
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
