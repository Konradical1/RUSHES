import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Problem, REEL_GONE, ReelPage } from '@/components/home/ReelPage';
import { BigWords, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { space, statusBar, useTheme } from '@/theme';

/** One reel full screen, opened from the reel walls. Same overlay as Home. */
export default function ReelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const reels = useReels();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(true);
  const { loaded, error } = useStore();
  const reel = reels.find((r) => r.id === id);

  if (!reel) {
    if (!loaded && !error) return <Stack.Screen options={{ headerTintColor: colors.text }} />; // a cold link: the reels are still on their way
    return (
      // No background: the stack's theme already paints colors.bg under the bars too.
      <SafeAreaView edges={{ top: true, bottom: true }} style={{ flex: 1, justifyContent: 'center', gap: space.m, paddingHorizontal: space.side }}>
        <Stack.Screen options={{ headerTintColor: colors.text }} />
        <BigWords words={['not', 'here.']} />
        <Text color="textMuted">{REEL_GONE}</Text>
      </SafeAreaView>
    );
  }

  return (
    <>
      <Stack.Screen options={statusBar('light')} />
      <ReelPage reel={reel} height={height} insets={insets} near active muted={muted} onToggleMute={() => setMuted((m) => !m)} />
      {/* Under the transparent header's back button. */}
      <Problem style={{ position: 'absolute', top: insets.top + 52, left: space.side, right: space.side }} />
    </>
  );
}
