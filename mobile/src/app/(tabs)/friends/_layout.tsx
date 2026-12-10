import { Stack } from 'expo-router';

// The Friends tab draws its own <Header> and search field, so its stack has no header.
export default function FriendsLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
