import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { Badge, BADGES } from '@/components/badges';
import { Mark, useGoldBadge } from '@/components/gold/Shared';
import { Button, Press, Text } from '@/components/ui';
import type { BadgeId } from '@/data/types';
import { space, useTheme } from '@/theme';

type ProfileBadge = BadgeId | 'gold' | 'house';
const meanings: Record<ProfileBadge, { name: string; body: string }> = {
  dev: { name: BADGES.dev.name, body: 'This player is part of the team that builds RUSHES.' },
  beta: { name: BADGES.beta.name, body: 'This player joined RUSHES during beta testing, before the App Store launch.' },
  invite: { name: BADGES.invite.name, body: 'A friend joined RUSHES using this player’s invite code.' },
  crew: { name: BADGES.crew.name, body: 'Three friends joined RUSHES using this player’s invite code.' },
  gold: { name: 'RUSHES Gold', body: 'This player has Gold and chose to show the crown on their profile.' },
  house: { name: 'House player', body: 'RUSHES runs this account. It enters AI-generated pictures so there’s always someone to play against.' },
};

function Icon({ id, size }: { id: ProfileBadge; size: number }) {
  const { colors } = useTheme();
  if (id === 'gold') return <Mark size={size} />;
  if (id === 'house') return <SymbolView name="theatermasks.fill" size={size} tintColor={colors.text} />;
  return <Badge id={id} size={size} />;
}

// Other surfaces keep their passive, inline badges. Only the profile owns a detail popup.
export function ProfileBadges({ user, ids, house }: { user: string; ids?: BadgeId[]; house: boolean }) {
  const { colors } = useTheme();
  const gold = useGoldBadge(user);
  const reduced = useReducedMotion();
  const [active, select] = useState<ProfileBadge | null>(null);
  const badges: ProfileBadge[] = [...(ids ?? [])];
  if (house) badges.unshift('house');
  if (gold) badges.unshift('gold');
  if (!badges.length) return null;
  const close = () => select(null);
  return (
    <View style={s.row}>
      {badges.map(id => (
        <Press key={id} style={s.hit} accessibilityLabel={meanings[id].name + ' badge'}
          accessibilityHint="Explains this badge" onPress={() => select(id)}>
          <View style={[s.token, { backgroundColor: colors.fill }]}><Icon id={id} size={22} /></View>
        </Press>
      ))}
      {active && (
        <Modal transparent visible animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
          <View style={s.backdrop} accessibilityViewIsModal onAccessibilityEscape={close}>
            <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
            <Animated.View entering={reduced ? undefined : ZoomIn.duration(180)} style={[s.card, { backgroundColor: colors.bg }]}>
              <ScrollView contentContainerStyle={s.content} bounces={false}>
                <View style={[s.large, { backgroundColor: colors.fill }]}><Icon id={active} size={58} /></View>
                <Text variant="heading" accessibilityRole="header" style={s.center}>{meanings[active].name}</Text>
                <Text color="textMuted" style={s.center}>{meanings[active].body}</Text>
              </ScrollView>
              <Button title="Got it" onPress={close} />
            </Animated.View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginVertical: -3 },
  hit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  token: { width: 35, height: 35, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#090603A8', padding: space.xl },
  card: { width: '100%', maxWidth: 360, maxHeight: '85%', borderRadius: 30, padding: space.xl, gap: space.xl },
  content: { alignItems: 'center', gap: space.m },
  large: { width: 94, height: 94, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
});
