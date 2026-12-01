import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';

import { ProfileHeader, ReelGrid } from '@/components/friends/pieces';
import { reportOrBlock } from '@/components/home/moderation';
import { BigWords } from '@/components/ui';
import { useStore } from '@/data/store';
import { space, useTheme } from '@/theme';

export default function UserPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { user, reels, block, demo } = useStore();
  const u = user(id);

  if (!u) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.missing}>
        <BigWords words={['nobody', 'here.']} variant="displayMedium" />
      </ScrollView>
    );
  }

  // Tonight's reels exist only after the premiere; the grid locks the latest ones until you have one too.
  const theirs = reels.filter((r) => r.userId === u.id && (r.premiere !== 'tonight' || demo.afterPremiere));

  const more = () =>
    reportOrBlock('user', u.username, () => {
      block(u.id);
      router.back();
    });

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="ellipsis" accessibilityLabel="More" onPress={more} />
      </Stack.Toolbar>
      <ProfileHeader user={u} />
      <ReelGrid reels={theirs} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingBottom: space.xxl },
  missing: { padding: space.side },
});
