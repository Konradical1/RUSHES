import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { NOT_LOADED, Pill, Problem, REEL_GONE, ReelPage } from '@/components/home/ReelPage';
import { BigWords, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { OnVideo, space, statusBar, useTheme, videoChrome } from '@/theme';

/** One reel full screen, opened from the reel walls. Same overlay as Home. */
export default function ReelScreen() {
  // sound=1: opened from "Watch it" when a reel was just made, so it plays out loud.
  const { id, sound } = useLocalSearchParams<{ id: string; sound?: string }>();
  const reels = useReels(true); // opened from a muted friend's page too
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(sound !== '1');
  const { loaded, error, job, refresh, clearError } = useStore();
  const reel = reels.find((r) => r.id === id);
  // Your reel just made, which the store is still bringing in.
  const made = job?.status === 'done' && job.reelId === id;

  if (!reel && (!loaded || made)) {
    // A cold link, or the reel just made: never a blank page. Loading, or, when that failed, a way to try again.
    return (
      <OnVideo>
        <View style={s.wait}>
          <Stack.Screen options={statusBar('light')} />
          {error ? (
            <Pill
              text={NOT_LOADED}
              onPress={() => {
                clearError();
                refresh();
              }}
            />
          ) : (
            <Text variant="subhead" style={s.loading}>{made ? 'loading your reel.' : 'loading this reel.'}</Text>
          )}
        </View>
      </OnVideo>
    );
  }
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

  return (
    <>
      <Stack.Screen options={statusBar('light')} />
      {/* Reported, its maker blocked, or your own deleted: it is gone, so the screen goes too (to Home from a cold link). */}
      <ReelPage
        reel={reel} height={height} insets={insets} near active muted={muted} onToggleMute={() => setMuted((m) => !m)}
        onGone={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
      {/* Under the transparent header's back button. */}
      <Problem style={{ position: 'absolute', top: insets.top + 52, left: space.side, right: space.side }} />
    </>
  );
}

const s = StyleSheet.create({
  wait: { flex: 1, backgroundColor: videoChrome.bg },
  loading: { position: 'absolute', top: '48%', left: 0, right: 0, textAlign: 'center', color: `${videoChrome.text}CC` },
});
