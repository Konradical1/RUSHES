import { useNavigation, usePathname } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { DynamicColorIOS, Platform } from 'react-native';

import { dark, light } from '@/theme';

// The real system tab bar (Liquid Glass on iOS 26+). The selected tint is ink or cream, picked by the
// glass itself (it turns dark over video), so orange stays for the dot, the main button and the countdown.
// Screens handle their own safe areas, so automatic scroll-view insets are off on every tab.
const tint = Platform.OS === 'ios' ? DynamicColorIOS({ light: light.text, dark: dark.text }) : light.text;

export default function TabsLayout() {
  // The status bar is an option of the root stack's (tabs) screen. Home sets it itself (light only over
  // video); the camera is always dark, so light text; Friends follows the system.
  const navigation = useNavigation();
  const path = usePathname();
  useEffect(() => {
    if (path === '/camera') navigation.setOptions({ statusBarStyle: 'light' });
    else if (path.startsWith('/friends')) navigation.setOptions({ statusBarStyle: 'auto' });
  }, [navigation, path]);

  return (
    <NativeTabs tintColor={tint}>
      <NativeTabs.Trigger name="index" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="camera" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Camera</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="camera.fill" md="photo_camera" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="friends" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>Friends</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
