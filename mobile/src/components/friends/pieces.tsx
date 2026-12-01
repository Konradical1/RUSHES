// Pieces shared by the Friends tab, a friend's page, Profile and Privacy.
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Billing, GenreTag, Glow, Laurels, Poster, Shade } from '@/components/film';
import { isLocked, premiereLabel } from '@/components/home/ReelPage';
import { BigWords, Press, Text } from '@/components/ui';
import { genre } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { radius, space, useTheme, videoChrome } from '@/theme';

/** True at the accessibility text sizes, where rows stack their controls under the label instead of squeezing it. */
export const useStackedRows = () => useWindowDimensions().fontScale >= 1.5;

// A heading grows as iOS's own 22 pt Title 2 does (58 pt at the largest size), so it stays bigger than the body text
// under it (53 pt there). The display cap is for big words on screens that cannot scroll; these screens scroll.
const HEADING_SCALE = 58 / 22;

/** A section heading: TikTok Sans, lowercase, with a quiet count after it when there is one (5, "2 of 7"). */
export function Heading({ children, count }: { children: string; count?: number | string }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={count === undefined ? children : `${children}, ${count}`} style={s.heading}>
      <Text variant="displaySmall" maxFontSizeMultiplier={HEADING_SCALE} style={s.headingText}>{children}</Text>
      {count !== undefined && <Text variant="displaySmall" color="textMuted" maxFontSizeMultiplier={HEADING_SCALE} style={s.headingText}>{count}</Text>}
    </View>
  );
}

type ChipProps = { title: string; onPress: () => void; disabled?: boolean; haptic?: boolean; accessibilityLabel: string };

/** Small quiet pill for row actions (Accept, Knock, Unblock). 36 pt plus hitSlop makes a 44 pt target. */
export function Chip({ title, onPress, disabled, haptic, accessibilityLabel }: ChipProps) {
  const { colors } = useTheme();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      haptic={haptic}
      hitSlop={4}
      accessibilityLabel={accessibilityLabel}
      style={[s.chip, { backgroundColor: colors.line }]}
    >
      <Text variant="subhead" maxFontSizeMultiplier={1.4} style={s.semibold}>{title}</Text>
    </Press>
  );
}

/** A name in the display face with the streak in laurels under it. */
export function NameAndStreak({ name, streak }: { name: string; streak: number }) {
  const nights = `${streak} ${streak === 1 ? 'night' : 'nights'}`;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={streak ? `${name}, ${nights} in a row` : name} style={s.name}>
      <Text variant="displayMedium" numberOfLines={1} adjustsFontSizeToFit>{name}</Text>
      {streak > 0 ? <Laurels size={22}>{nights}</Laurels> : <Text variant="subhead" color="textMuted">no streak. yet.</Text>}
    </View>
  );
}

const GAP = space.m;

/**
 * Split a list into the rows of a poster wall: the first item alone at the top, then rows of two, then rows of
 * three, sized so that no row is left short. (Two items are one row of two.)
 */
function billed<T>(items: T[]): T[][] {
  const n = items.length;
  const rest = n - 1;
  const twos = (3 - (rest % 3)) % 3; // rows of two needed before the rest divides by three
  const sizes = n < 3 ? [n] : [1, ...Array<number>(twos).fill(2), ...Array<number>((rest - twos * 2) / 3).fill(3)];
  let at = 0;
  return sizes.filter(Boolean).map((size) => items.slice(at, (at += size)));
}
if (__DEV__) {
  for (let n = 0; n < 40; n++) {
    const rows = billed(Array.from({ length: n }, (_, i) => i));
    console.assert(rows.flat().length === n && rows.every((r, i) => r.length >= 1 && r.length <= 3 && (i === 0 || r.length > 1)), `billed(${n})`);
  }
}

/**
 * Reels as a wall of posters, newest first: the newest gets top billing on its own with the glow behind it, the next
 * ones go two to a row, older ones three, and the last row is always full. A poster opens its reel. A post-to-see
 * reel shows its poster blurred past reading, and a tap opens the camera.
 */
export function Filmography({ reels }: { reels: Reel[] }) {
  const { width } = useWindowDimensions();
  const { demo } = useStore();
  const inner = width - space.side * 2;
  return (
    <View style={s.wall}>
      {billed(reels).map((row, i) => {
        const top = row.length === 1;
        const w = top ? Math.round(inner * 0.62) : (inner - GAP * (row.length - 1)) / row.length;
        return (
          <View key={i} style={s.wallRow}>
            {/* Centred behind the top poster, which is about 1.1 x the column tall. */}
            {top && <Glow size={inner * 1.5} style={{ position: 'absolute', left: -inner * 0.25, top: -inner * 0.2 }} />}
            {row.map((r) => (
              <ReelPoster key={r.id} reel={r} width={w} top={top} locked={isLocked(r, demo)} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

function ReelPoster({ reel, width, top, locked }: { reel: Reel; width: number; top: boolean; locked: boolean }) {
  const router = useRouter();
  const g = genre[reel.style];
  const date = premiereLabel(reel.premiere);
  return (
    <Press
      onPress={() => (locked ? router.dismissTo('/camera') : router.push({ pathname: '/reel/[id]', params: { id: reel.id } }))}
      accessibilityLabel={locked ? `Reel from ${date}, locked` : `${g.name} reel, ${date}`}
      accessibilityHint={locked ? 'Post your own reel to see it. Opens the camera.' : 'Plays the reel'}
    >
      <Poster source={locked ? null : reel.poster} tilt={top ? -1.5 : 0} still style={{ width }}>
        {locked && <Image source={reel.poster} blurRadius={40} contentFit="cover" style={StyleSheet.absoluteFill} />}
        <Shade />
        {/* The top poster's title already names its genre, so it carries no tag. */}
        {locked ? (
          <SymbolView name="lock.fill" size={15} tintColor={videoChrome.text} style={s.tag} />
        ) : (
          !top && <GenreTag id={reel.style} style={s.tag} />
        )}
        <View style={s.credits}>
          {locked ? (
            <BigWords words={['post', 'to', 'see.']} size={top ? 28 : 17} />
          ) : (
            top && <BigWords words={`${g.name}.`.split(' ')} size={Math.round(width * 0.15)} dot={g.color} />
          )}
          <Billing size={top ? 20 : 15} color="bulb">{date}</Billing>
        </View>
      </Poster>
    </Press>
  );
}

const s = StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.s, marginTop: space.xl, marginBottom: space.m },
  headingText: { fontSize: 22 },
  semibold: { fontWeight: '600' },
  chip: { minHeight: 36, minWidth: 44, borderRadius: radius.pill, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center' },
  name: { alignItems: 'flex-start', gap: space.s, paddingTop: space.l },
  wall: { gap: GAP },
  wallRow: { flexDirection: 'row', justifyContent: 'center', gap: GAP },
  tag: { position: 'absolute', top: space.s, left: space.s },
  credits: { position: 'absolute', left: space.s, right: space.s, bottom: space.s, gap: space.xs },
});
