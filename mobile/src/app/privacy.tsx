import { ScrollView, StyleSheet } from 'react-native';

import { SectionLabel } from '@/components/friends/pieces';
import { BigWords, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

export default function Privacy() {
  const { colors } = useTheme();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.content}>
      <BigWords words={['nothing', 'leaves', 'this', 'phone.']} variant="displayMedium" style={s.words} />
      <Text style={s.p}>
        This is a test build of RUSHES. There are no accounts and no servers yet, so nothing you do here is sent anywhere.
      </Text>

      <SectionLabel>What stays on this phone</SectionLabel>
      <Text style={s.p}>Your username, birthday and chosen style are stored only on this device.</Text>
      <Text style={s.p}>Photos and clips you film are saved in the app's own storage on this phone.</Text>
      <Text style={s.p}>Today's clip list, likes, comments and blocks are kept in memory and are gone when you close the app.</Text>
      <Text style={s.p}>The friends and reels you see are made up for this build. They are not real people.</Text>

      <SectionLabel>What will change</SectionLabel>
      <Text style={s.p}>
        When RUSHES has accounts, the clips you film will be uploaded to our server to be cut into your reel, and your
        username and the reels you post will be visible to your friends.
      </Text>
      <Text style={s.p}>
        Before that happens there will be a full privacy policy, and this page will say exactly what is sent and why.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: space.side, paddingTop: space.l, paddingBottom: space.xxl },
  words: { marginBottom: space.l },
  p: { marginTop: space.m },
});
