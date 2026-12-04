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
  // sound=1: opened from "Watch it" when a reel was just made, so it plays out loud.
  const { id, sound } = useLocalSearchParams<{ id: string; sound?: string }>();
  const reels = useReels();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(sound !== '1');
  const { loaded, error, job } = useStore();
  const reel = reels.find((r) => r.id === id);

  if (!reel) {
    // A cold link, or a reel just made that the store is still bringing in: the reels are still on their way.
    if ((!loaded && !error) || (job?.status === 'done' && job.reelId === id)) return <Stack.Screen options={{ headerTintColor: colors.text }} />;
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
