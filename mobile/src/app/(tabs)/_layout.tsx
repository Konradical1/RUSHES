import { NativeTabs } from 'expo-router/native-tabs';
import { DynamicColorIOS, Platform } from 'react-native';

import { dark, light } from '@/theme';

// The real system tab bar (Liquid Glass on iOS 26+). The selected tint is ink or cream, picked by the
// glass itself (it turns dark over video), so orange stays for the dot, the main button and the countdown.
// Screens handle their own safe areas with <Screen>, so automatic scroll-view insets are off on every tab.
const tint = Platform.OS === 'ios' ? DynamicColorIOS({ light: light.text, dark: dark.text }) : light.text;

export default function TabsLayout() {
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
