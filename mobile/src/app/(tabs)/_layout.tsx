import { useNavigation, usePathname } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { DynamicColorIOS, Platform, useColorScheme } from 'react-native';

import { tabAgain } from '@/components/chrome';
import { useNewComments } from '@/components/friends/pieces';
import { useStore } from '@/data/store';
import { dark, light, statusBar, useStatusBar } from '@/theme';

// The real system tab bar (Liquid Glass on iOS 26+). The selected tint is ink or cream, picked by the
// glass itself (it turns dark over video), so orange stays for the dot, the main button and the countdown.
// Screens handle their own safe areas, so automatic scroll-view insets are off on every tab.
const tint = Platform.OS === 'ios' ? DynamicColorIOS({ light: light.text, dark: dark.text }) : light.text;
const muted = Platform.OS === 'ios' ? DynamicColorIOS({ light: light.textMuted, dark: dark.textMuted }) : light.textMuted;

export default function TabsLayout() {
  // The status bar is an option of the root stack's (tabs) screen. Home sets it itself (light only over
  // video); the camera is always dark, so light text; Board and Friends follow the system.
  const navigation = useNavigation();
  const path = usePathname();
  const { requests } = useStore();
  const waiting = requests.length + useNewComments().length;
  // The camera is dark whatever the system scheme, so over it the bar takes the dark set's colours (by day it would be
  // ink on dark glass). Set both ways, never left unset, so leaving the camera puts them back.
  const onCamera = path === '/camera';
  // Android's bar is a solid strip, not glass: its colours follow the scheme here, the dark set's over the camera, and
  // none of Material's wallpaper colours (the pill behind the selected tab, the ripple) get in.
  const scheme = useColorScheme();
  const set = onCamera || scheme === 'dark' ? dark : light;
  const android = Platform.OS === 'android' ? { backgroundColor: set.bg, indicatorColor: set.fill, rippleColor: set.line } : {};
  const selected = onCamera ? dark.text : Platform.OS === 'android' ? set.text : tint;
  const idle = onCamera ? dark.textMuted : Platform.OS === 'android' ? set.textMuted : muted;
  // On Android 'auto' comes out as the scheme's own style (theme.ts), so a change of scheme sets it again. Board sets
  // its own on focus (light over voting and a photo seen large): setting it here too ran after Board's on a change of
  // scheme (the parent's effect runs last) and put dark text over the voting screen.
  const auto = useStatusBar('auto');
  useEffect(() => {
    if (path === '/camera') navigation.setOptions(statusBar('light'));
    else if (path.startsWith('/friends')) navigation.setOptions(auto);
  }, [navigation, path, auto]);

  return (
    <NativeTabs
      // A press on the tab already showing takes it back to its start (useTabAgain). tabPress comes before the switch,
      // so isFocused() is only true for the tab in view.
      screenListeners={({ route, navigation }) => ({
        tabPress: () => {
          if (navigation.isFocused()) tabAgain(route.name);
        },
      })}
      tintColor={selected}
      iconColor={{ default: idle, selected }}
      labelStyle={{ default: { color: idle }, selected: { color: selected } }}
      {...android}
    >
      <NativeTabs.Trigger name="index" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="camera" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Camera</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="camera.fill" md="photo_camera" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="board" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Board</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="trophy.fill" md="leaderboard" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="friends" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Friends</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
        {/* Friend requests waiting for an answer, and new comments on your reels. */}
        {waiting > 0 && <NativeTabs.Trigger.Badge>{String(waiting)}</NativeTabs.Trigger.Badge>}
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
