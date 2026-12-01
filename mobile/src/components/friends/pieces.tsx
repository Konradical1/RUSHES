// Pieces shared by the Friends tab, a friend's page, Profile and Privacy.
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { isLocked, premiereLabel } from '@/components/home/ReelPage';
import { useFirstFrame } from '@/components/ReelVideo';
import { Avatar, Text } from '@/components/ui';
import { styleNames } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Reel, User } from '@/data/types';
import { radius, space, useTheme, videoChrome } from '@/theme';

/** True at the accessibility text sizes, where rows stack their controls under the label instead of squeezing it. */
export const useStackedRows = () => useWindowDimensions().fontScale >= 1.5;

/** Quiet sentence-case label above a list section. */
export function SectionLabel({ children }: { children: string }) {
  return (
    <Text variant="subhead" color="textMuted" accessibilityRole="header" style={s.label}>
      {children}
    </Text>
  );
}

/** Yellow flame and the number of days. Nothing for a streak of 0. */
export function Streak({ days }: { days: number }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  if (!days) return null;
  return (
    <View accessible accessibilityLabel={`${days} day streak`} style={s.streak}>
      <SymbolView name="flame.fill" size={15 * fontScale} tintColor={colors.yellow} />
      <Text variant="subhead" style={s.semibold}>
        {days}
      </Text>
    </View>
  );
}

type ChipProps = { title: string; onPress: () => void; disabled?: boolean; accessibilityLabel: string };

/** Small filled pill for row actions (Accept, Nudge, Unblock). 36 pt plus hitSlop makes a 44 pt target. */
export function Chip({ title, onPress, disabled = false, accessibilityLabel }: ChipProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.chip, !disabled && { backgroundColor: colors.line }, pressed && s.pressed]}
    >
      <Text variant="subhead" color={disabled ? 'textMuted' : 'text'} maxFontSizeMultiplier={1.4} style={s.semibold}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Big avatar, username in the display face, streak. */
export function ProfileHeader({ user }: { user: Pick<User, 'username' | 'color' | 'streak'> }) {
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${user.username}${user.streak ? `, ${user.streak} day streak` : ''}`}
      style={s.header}
    >
      <Avatar user={user} size={96} />
      <Text variant="displaySmall" style={s.centered}>
        {user.username}
      </Text>
      <Streak days={user.streak} />
    </View>
  );
}

const GAP = 2;

/**
 * Three columns of 9:16 tiles, each showing the reel's first frame and its date. A tile opens the reel.
 * A post-to-see reel shows its first frame blurred past reading under a lock, and a tap opens the camera.
 */
export function ReelGrid({ reels }: { reels: Reel[] }) {
  const { width } = useWindowDimensions();
  const { demo } = useStore();
  if (!reels.length) {
    return (
      <Text color="textMuted" style={s.centered}>
        no reels yet.
      </Text>
    );
  }
  const tile = (width - GAP * 2) / 3;
  return (
    <View style={s.grid}>
      {reels.map((r) => (
        <Tile key={r.id} reel={r} width={tile} locked={isLocked(r, demo)} />
      ))}
    </View>
  );
}

function Tile({ reel, width, locked }: { reel: Reel; width: number; locked: boolean }) {
  const router = useRouter();
  const frame = useFirstFrame(reel.video);
  const date = premiereLabel(reel.premiere);
  return (
    <Pressable
      onPress={() => (locked ? router.dismissTo('/camera') : router.push({ pathname: '/reel/[id]', params: { id: reel.id } }))}
      accessibilityRole="button"
      accessibilityLabel={locked ? `Reel from ${date}, locked` : `${styleNames[reel.style]} reel, ${date}`}
      accessibilityHint={locked ? 'Post your own reel to see it. Opens the camera.' : 'Plays the reel'}
      style={({ pressed }) => [{ width, height: (width * 16) / 9 }, s.tile, pressed && s.pressed]}
    >
      {locked ? (
        <>
          {/* expo-image's blurRadius skips a video thumbnail source, so the blur is a view over the frame. */}
          {frame && <Image source={frame} style={StyleSheet.absoluteFill} contentFit="cover" />}
          <BlurView intensity={90} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[s.lock, s.lockShade]}>
            <SymbolView name="lock.fill" size={22} tintColor={videoChrome.text} />
            <Text variant="caption" maxFontSizeMultiplier={1.6} style={[s.semibold, { color: videoChrome.text }]}>
              post to see.
            </Text>
          </View>
        </>
      ) : frame ? (
        <Image source={frame} style={StyleSheet.absoluteFill} contentFit="cover" transition={220} />
      ) : (
        <View style={s.lock}>
          <Text variant="caption" maxFontSizeMultiplier={1.6} style={{ color: videoChrome.textMuted }}>
            {styleNames[reel.style]}
          </Text>
        </View>
      )}
      <LinearGradient colors={['transparent', `${videoChrome.bg}B3`]} style={s.scrim}>
        <Text variant="caption" maxFontSizeMultiplier={1.6} style={[s.semibold, { color: videoChrome.text }]}>
          {date}
        </Text>
      </LinearGradient>
    </Pressable>
  );
}

const s = StyleSheet.create({
  label: { fontWeight: '600', marginTop: space.xl, marginBottom: space.xs },
  streak: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  semibold: { fontWeight: '600' },
  chip: { minHeight: 36, minWidth: 44, borderRadius: radius.pill, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  header: { alignItems: 'center', gap: space.s, paddingHorizontal: space.side, paddingTop: space.l, paddingBottom: space.xl },
  centered: { textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { backgroundColor: videoChrome.surface, overflow: 'hidden' },
  lock: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: space.s, padding: space.s },
  lockShade: { backgroundColor: `${videoChrome.bg}66` },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.s, paddingTop: space.xl, paddingBottom: space.s },
});
