import { Stack } from 'expo-router';

import { useTheme } from '@/theme';

// Its own stack so the Friends tab gets a native large title and search field. The tint colours the (large) title
// and the header buttons with the theme's text colour, like the root stack.
export default function FriendsLayout() {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerTintColor: colors.text }} />;
}
