import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Grain } from '@/components/film';
import { Filmography, NameAndStreak } from '@/components/friends/pieces';
import { reportOrBlock } from '@/components/home/moderation';
import { BigWords, Text } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import { space, useTheme } from '@/theme';

export default function UserPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { user, block, demo } = useStore();
  const reels = useReels();
  const u = user(id);

  if (!u) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
        <BigWords words={['nobody', 'here.']} variant="displayMedium" />
      </ScrollView>
    );
  }

  // Tonight's reels exist only after the premiere; the wall locks the latest ones until you have one too.
  const theirs = reels.filter((r) => r.userId === u.id && (r.premiere !== 'tonight' || demo.afterPremiere));

  const more = () =>
    reportOrBlock('user', u.username, () => {
      block(u.id);
      router.back();
    });

  return (
    // A fragment: the scroll view stays the screen's first child, and the grain lies over the whole screen.
    <>
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="ellipsis" accessibilityLabel="More" onPress={more} />
        </Stack.Toolbar>
        <NameAndStreak name={u.username} streak={u.streak} />
        <View style={s.wall}>
          {theirs.length ? <Filmography reels={theirs} /> : <Text color="textMuted">no premieres yet. their first one will hang here.</Text>}
        </View>
      </ScrollView>
      <Grain />
    </>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingBottom: space.xxl },
  wall: { marginTop: space.xl },
});
