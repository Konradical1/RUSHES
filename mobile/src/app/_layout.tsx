import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Launch } from '@/components/brand';
import { Dialogs } from '@/components/Sheet';
import { Tutorial } from '@/components/Tutorial';
import { StoreProvider, useStore } from '@/data/store';
import '@/lib/feedback'; // the sound players are made as the app starts, so the first sound is not late
import { replayDay } from '@/lib/contest';
import { pushData, scheduleWeek } from '@/lib/notify';
import { fonts, radius, statusBar, useStatusBar, useTheme, videoChrome } from '@/theme';

SplashScreen.preventAutoHideAsync();

// A deep link straight to a pushed screen (rushes://user/u1) still gets the tabs underneath, so Back has somewhere to go.
// A screen that throws shows expo-router's retry page instead of closing the app.
export { ErrorBoundary } from 'expo-router';
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.display]: require('../../assets/fonts/Nunito-Black.ttf'),
    [fonts.billing]: require('../../assets/fonts/LeagueGothic-Regular.ttf'),
    [fonts.title]: require('../../assets/fonts/PlusJakartaSans_800ExtraBold.ttf'),
    [fonts.strong]: require('../../assets/fonts/PlusJakartaSans_700Bold.ttf'),
    [fonts.label]: require('../../assets/fonts/PlusJakartaSans_600SemiBold.ttf'),
  });
  return (
    <StoreProvider>
      <App fontsReady={fontsLoaded || !!fontError} />
    </StoreProvider>
  );
}

function App({ fontsReady }: { fontsReady: boolean }) {
  const { ready, me, session, refresh } = useStore();
  const { colors, isDark } = useTheme();
  const shown = ready && fontsReady;
  // The app is mounted under the splash screen: only then does the splash go and Launch play, or its first half
  // would run while the screens are still being built and never be seen.
  const [built, setBuilt] = useState(false);
  // Signed in, with a profile, through onboarding, and not locked by an under-13 answer.
  const inApp = me.onboarded && !!session && !!me.username && !me.under13Lock;

  useEffect(() => {
    if (built) SplashScreen.hideAsync();
  }, [built]);

  // The week of nudges, as soon as there is an app to nudge into (it does nothing without permission).
  useEffect(() => {
    if (inApp) scheduleWeek().catch(() => {});
  }, [inApp]);

  // A tapped notification opens its page: "your reel is ready." that reel, once the store has it (the app may have been
  // away the whole make); a comment that reel's comments, a friend request the Friends tab, each after a reload so it is
  // there; a nudge or the daily "film what you're doing" the camera; results open their dated Daily Replay. "today's three." and a failed make stay on Home.
  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const { type, reelId, day } = pushData(tapped?.notification);
    const toCamera = type === 'nudge' || type === 'film';
    const toReplay = type === 'results';
    const open =
      toCamera ? () => router.navigate('/camera')
      : toReplay ? () => router.navigate({ pathname: '/replay', params: { day: replayDay(day) ?? '' } })
      : type === 'reel' && reelId ? () => router.push({ pathname: '/reel/[id]', params: { id: reelId, sound: '1' } })
      : type === 'comment' && reelId ? () => router.push({ pathname: '/comments/[reelId]', params: { reelId } })
      : type === 'request' ? () => router.navigate('/friends')
      : null;
    if (!ready || !open) return;
    // A cold launch needs a mounted navigator. Let the tutorial finish before consuming a replay.
    if (toReplay && inApp && (!built || me.tutorial === 'due')) return;
    // Opened once, not again on the next render or launch, nor on Home right after onboarding's last page.
    Notifications.clearLastNotificationResponse();
    if (!inApp) return;
    // Not under the tutorial, which is on its own way round the tabs and would turn straight back.
    if (me.tutorial === 'due' && (toCamera || type === 'request')) return;
    if (toCamera || toReplay) open();
    else refresh().finally(open);
  }, [tapped, inApp, ready, built, me.tutorial]);

  const onDark = { ...statusBar('light'), contentStyle: { backgroundColor: videoChrome.bg } };
  const auto = useStatusBar('auto');
  // Android's form sheet lays its content out at the top detent and only peeks at a lower one, so at 60% the comment
  // field was under the screen's edge: there the sheets open whole. Its corners are square unless given.
  const sheet = Platform.OS === 'android' ? { sheetAllowedDetents: [1], sheetCornerRadius: radius.card } : { sheetAllowedDetents: [0.6, 1] };
  const base = isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: colors.text, background: colors.bg, card: colors.bg, text: colors.text, border: colors.line },
  };

  // The stack waits for the store and the fonts; Launch is up from the first frame, under the native splash screen.
  return (
    <>
      {shown && (
        <GestureHandlerRootView style={{ flex: 1 }} onLayout={() => setBuilt(true)}>
          <ThemeProvider value={navTheme}>
            {/* Screen titles use the display face, like the Friends tab's large title. On Liquid Glass the title takes its
                colour from headerTintColor (system white or black without it); it also tints the header buttons. */}
            <Stack
              screenOptions={{
                headerShown: false,
                headerBackButtonDisplayMode: 'minimal',
                headerTitleStyle: { fontFamily: fonts.strong },
                headerTintColor: colors.text,
                // Android's screens fall back to white status bar text where no screen says: follow the scheme instead.
                ...(Platform.OS === 'android' ? auto : {}),
              }}
            >
              <Stack.Protected guard={inApp} redirectTo="/onboarding">
                <Stack.Screen name="(tabs)" />
                {/* Dev tools only (the page sends anyone else Home); declared here so a link can't open it signed out. */}
                <Stack.Screen name="background-upload" />
                <Stack.Screen name="profile" options={{ headerShown: true, title: 'Profile' }} />
                <Stack.Screen name="replay" options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="invite" options={{ headerShown: true, title: 'Invite Friends' }} />
                <Stack.Screen name="way" options={{ headerShown: true, title: "Where it's made" }} />
                <Stack.Screen name="user/[id]" options={{ headerShown: true, title: '' }} />
                {/* A friend's photos of today, over Home with Home still under it: it grows out of their circle and
                    fades back by itself, and closes with its own button or a swipe down. */}
                <Stack.Screen
                  name="story/[id]"
                  options={{ ...statusBar('light'), presentation: 'transparentModal', animation: 'none', gestureEnabled: false, contentStyle: { backgroundColor: 'transparent' } }}
                />
                <Stack.Screen
                  name="reel/[id]"
                  options={{ headerShown: true, headerTransparent: true, title: '', headerTintColor: videoChrome.text }}
                />
                {/* Making a reel: pick a style, watch it being made, play while you wait. Dark whatever the system
                    scheme. Style and the game close with their own button, so a drag in a list or a game never
                    dismisses them; swiping back from making just leaves it running. Style does not slide in: Home
                    dissolves into it in 180 ms, around a button that stays where Home's was (see style.tsx). */}
                <Stack.Screen
                  name="style"
                  options={{ ...onDark, animation: 'fade', animationDuration: 180, gestureEnabled: false }}
                />
                {/* Today's camera roll and the three shots, up over Home. Closed by its own button: a clip is dragged in it. */}
                <Stack.Screen name="making" options={{ ...onDark, animation: 'fade', gestureEnabled: true }} />
                <Stack.Screen name="game" options={{ ...onDark, animation: 'slide_from_bottom', gestureEnabled: false }} />
                <Stack.Screen
                  name="comments/[reelId]"
                  options={{
                    presentation: 'formSheet',
                    ...sheet,
                    sheetGrabberVisible: true,
                    contentStyle: { backgroundColor: colors.bg },
                  }}
                />
                {/* Your own reel's "how was it?" and notes pinned to moments: private, only you (and RUSHES) see them. */}
                <Stack.Screen
                  name="notes/[reelId]"
                  options={{
                    presentation: 'formSheet',
                    ...sheet,
                    sheetGrabberVisible: true,
                    contentStyle: { backgroundColor: colors.bg },
                  }}
                />
              </Stack.Protected>
              <Stack.Protected guard={!inApp}>
                <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
              </Stack.Protected>
              {/* Open from the sign-in page too, before there is an account. */}
              <Stack.Screen name="privacy" options={{ headerShown: true, title: 'Privacy' }} />
              <Stack.Screen name="terms" options={{ headerShown: true, title: 'Terms' }} />
            </Stack>
            {/* Over everything, the tab bar too: the app dimmed, one thing lit at a time. */}
            {inApp && me.tutorial === 'due' && <Tutorial />}
          </ThemeProvider>
        </GestureHandlerRootView>
      )}
      <Launch start={built} />
      {/* Android's choice sheets and prompts (components/Sheet.tsx); iOS draws its own. */}
      <Dialogs />
    </>
  );
}
