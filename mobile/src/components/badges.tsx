// The badges by a name (Konrad's picks, 2026-12-13): flat, ink and orange only, drawn here so they are sharp at any
// size. Which ones someone wears is worked out by the server (20261213000000_invites.sql).
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { BadgeId } from '@/data/types';
import { useTheme } from '@/theme';

/** Each badge's name, how it is said aloud, and how it is earned (for the invite page). */
export const BADGES: Record<BadgeId, { name: string; said: string; how: string }> = {
  dev: { name: 'Dev', said: 'developer', how: 'Builds RUSHES.' },
  beta: { name: 'Beta', said: 'beta tester', how: Platform.OS === 'ios' ? 'Here before the App Store.' : 'Here before Google Play.' },
  invite: { name: 'First Invite', said: 'invited a friend', how: 'One friend joins with your code.' },
  crew: { name: 'Crew of 3', said: 'invited three friends', how: 'Three friends join with your code.' },
};
/** How many friends must join for each invite badge, lowest first. */
export const INVITE_STEPS: { id: BadgeId; at: number }[] = [{ id: 'invite', at: 1 }, { id: 'crew', at: 3 }];

/** For a spoken label: ", beta tester, invited a friend", or nothing. */
export const saidBadges = (ids?: BadgeId[]) => (ids ?? []).map((id) => `, ${BADGES[id].said}`).join('');

type BadgeProps = { id: BadgeId; size?: number; locked?: boolean };

/** One badge on a 24 pt grid. `locked`: not earned yet, so all grey. */
export function Badge({ id, size = 16, locked = false }: BadgeProps) {
  const { colors } = useTheme();
  const ink = locked ? colors.textMuted : colors.text;
  const orange = locked ? `${colors.textMuted}73` : colors.accent; // lighter than the ink's grey, so the shapes stay apart
  const onOrange = locked ? colors.bg : colors.onAccent;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {id === 'beta' && (
        // The countdown mark at the head of a reel of film: you were here before it started.
        <>
          <Circle cx={12} cy={12} r={9.4} stroke={ink} strokeWidth={2.6} fill="none" />
          <Path d="M12 2.5V21.5M2.5 12H21.5" stroke={ink} strokeWidth={2.2} />
          <Circle cx={12} cy={12} r={3.8} fill={orange} />
        </>
      )}
      {id === 'invite' && (
        // A ticket: you got someone in.
        <>
          <Path
            d="M4.5 5.5H19.5A2.5 2.5 0 0 1 22 8V9.3A2.7 2.7 0 0 0 22 14.7V16A2.5 2.5 0 0 1 19.5 18.5H4.5A2.5 2.5 0 0 1 2 16V14.7A2.7 2.7 0 0 0 2 9.3V8A2.5 2.5 0 0 1 4.5 5.5Z"
            fill={orange}
          />
          <Circle cx={12} cy={12} r={2.4} fill={onOrange} />
        </>
      )}
      {id === 'crew' && (
        // Three faces in a row, as a stack of profile pictures.
        <>
          <Circle cx={6.6} cy={12} r={5.6} fill={orange} />
          <Circle cx={12} cy={12} r={5.6} fill={ink} />
          <Circle cx={17.4} cy={12} r={5.6} fill={orange} />
        </>
      )}
      {id === 'dev' && (
        // Code brackets round the dot.
        <>
          <Path d="M8.6 5.2L2.6 12L8.6 18.8M15.4 5.2L21.4 12L15.4 18.8" stroke={ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Circle cx={12} cy={12} r={3} fill={orange} />
        </>
      )}
    </Svg>
  );
}

/** Someone's badges in a row after their name. Nothing when they have none. Decorative: say them in the row's label. */
export function Badges({ ids, size = 16, style }: { ids?: BadgeId[]; size?: number; style?: StyleProp<ViewStyle> }) {
  if (!ids?.length) return null;
  return (
    <View style={[s.row, { gap: Math.round(size / 4) }, style]}>
      {ids.map((id) => <Badge key={id} id={id} size={size} />)}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
});
