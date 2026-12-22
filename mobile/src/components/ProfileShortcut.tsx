import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Ringed, useMyBits } from '@/components/home/Shots';
import { Flame, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { defaultChannel, FIXED_MAX_SCALE, space } from '@/theme';

export function ProfileShortcut({ pictureOnly = false }: { pictureOnly?: boolean }) {
  const { me, user } = useStore();
  const bits = useMyBits();
  const card = user(me.id);
  const streak = card?.streak ?? 0;
  return (
    <View style={s.row}>
      {!pictureOnly && streak > 0 && (
        <View accessible accessibilityLabel={`${streak} ${streak === 1 ? 'day' : 'days'} in a row`} style={s.streak}>
          <Flame size={24} />
          <Text variant="button" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{streak}</Text>
        </View>
      )}
      <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
        <Ringed user={card ?? { id: me.id, username: me.username, color: defaultChannel }} bits={bits} size={32} />
      </Press>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
