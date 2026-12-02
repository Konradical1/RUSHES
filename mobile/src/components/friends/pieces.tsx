// Pieces shared by the Friends tab, a friend's page, Profile, Privacy and Terms.
import { Stack, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ScrollView, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { Caps, Glow, Poster, Shade, Streak, StyleTag } from '@/components/film';
import { BigWords, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { isoDate } from '@/lib/rules';
import { radius, space, useTheme } from '@/theme';

/** True at the accessibility text sizes, where rows stack their controls under the label instead of squeezing it. */
export const useStackedRows = () => useWindowDimensions().fontScale >= 1.5;

// A heading grows as iOS's own 22 pt Title 2 does (58 pt at the largest size), so it stays bigger than the body text
// under it (53 pt there). The display cap is for big words on screens that cannot scroll; these screens scroll.
const HEADING_SCALE = 58 / 22;

/** A section heading: the display face, lowercase, with a quiet count after it when there is one (5, "2 of 7"). */
export function Heading({ children, count }: { children: string; count?: number | string }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={count === undefined ? children : `${children}, ${count}`} style={s.heading}>
      <Text variant="displaySmall" maxFontSizeMultiplier={HEADING_SCALE} style={s.headingText}>{children}</Text>
      {count !== undefined && <Text variant="displaySmall" color="textMuted" maxFontSizeMultiplier={HEADING_SCALE} style={s.headingText}>{count}</Text>}
    </View>
  );
}

type ChipProps = { title: string; onPress: () => void; disabled?: boolean; haptic?: boolean; accessibilityLabel: string };

/** Small quiet pill for row actions (Add, Accept, Nudge, Unblock). 36 pt plus hitSlop makes a 44 pt target. */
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

/** A name in the display face with the streak under it, a plain number of days. */
export function NameAndStreak({ name, streak }: { name: string; streak: number }) {
  const days = `${streak} ${streak === 1 ? 'day' : 'days'}`;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={streak ? `${name}, ${days} in a row` : name} style={s.name}>
      <Text variant="displayMedium" numberOfLines={1} adjustsFontSizeToFit>{name}</Text>
      {streak > 0 ? <Streak days={streak} size={22} /> : <Text variant="subhead" color="textMuted">no streak yet.</Text>}
    </View>
  );
}

/** The store's last failure in plain words, with Try again (reloads everything) and a way to put it away. Nothing when all is well. */
export function ErrorLine({ style }: { style?: StyleProp<ViewStyle> }) {
  const { error, clearError, refresh } = useStore();
  const { colors } = useTheme();
  if (!error) return null;
  return (
    <View style={[s.error, { backgroundColor: colors.surface }, style]}>
      <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>
      <Chip
        title="Try again"
        accessibilityLabel="Try again"
        onPress={() => {
          clearError();
          refresh();
        }}
      />
      <Press onPress={clearError} accessibilityLabel="Dismiss" style={s.dismiss}>
        <SymbolView name="xmark" size={14} weight="semibold" tintColor={colors.textMuted} />
      </Press>
    </View>
  );
}

/** A reel's day as people say it: today, yesterday, or "Mon 30 Nov". */
export function dayLabel(day: string): string {
  const now = new Date();
  if (day === isoDate(now)) return 'today';
  if (day === isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'yesterday';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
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
 * Reels as a wall of posters, newest first: the newest on its own at the top with the glow behind it, the next ones
 * two to a row, older ones three, and the last row is always full. A poster opens its reel.
 */
export function ReelsWall({ reels }: { reels: Reel[] }) {
  const { width } = useWindowDimensions();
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
              <ReelPoster key={r.id} reel={r} width={w} top={top} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

function ReelPoster({ reel, width, top }: { reel: Reel; width: number; top: boolean }) {
  const router = useRouter();
  const g = useStore().genre(reel.style);
  const date = dayLabel(reel.day);
  // A reel nobody else can see yet says so: only its author gets it before it is posted.
  const when = reel.postedAt ? date : `${date} · only you`;
  return (
    <Press
      onPress={() => router.push({ pathname: '/reel/[id]', params: { id: reel.id } })}
      accessibilityLabel={`${g.name} reel, ${when}`}
      accessibilityHint="Plays the reel"
    >
      <Poster source={reel.posterUrl} tilt={top ? -1.5 : 0} still style={{ width }}>
        <Shade />
        {/* The top poster's title already names its style, so it carries no tag. */}
        {!top && <StyleTag id={reel.style} style={s.tag} />}
        <View style={s.credits}>
          {top && <BigWords words={`${g.name}.`.split(' ')} size={Math.round(width * 0.15)} dot={g.color} />}
          <Caps size={top ? 20 : 15} color="bulb">{when}</Caps>
        </View>
      </Poster>
    </Press>
  );
}

/**
 * A text from docs/legal as the app shows it, under a header with Back (onboarding opens it too). Blocks are split by
 * blank lines: "# " is the big words, "## " a heading, "> " the draft note, lines starting "- " a list; the rest are paragraphs.
 */
export function Legal({ title, text }: { title: string; text: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.bg }} contentContainerStyle={s.legal}>
      <Stack.Screen options={{ headerShown: true, title }} />
      {text
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) =>
          block.startsWith('# ') ? (
            <BigWords key={i} words={block.slice(2).split(' ')} variant="displayMedium" style={s.legalTitle} />
          ) : block.startsWith('## ') ? (
            <Heading key={i}>{block.slice(3)}</Heading>
          ) : block.startsWith('> ') ? (
            <Text key={i} color="accentText" style={[s.p, s.semibold]}>{block.slice(2)}</Text>
          ) : (
            <Text key={i} style={s.p}>{block.replace(/^- /gm, '•  ')}</Text>
          ),
        )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.s, marginTop: space.xl, marginBottom: space.m },
  headingText: { fontSize: 22 },
  semibold: { fontWeight: '600' },
  chip: { minHeight: 36, minWidth: 44, borderRadius: radius.pill, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center' },
  name: { alignItems: 'flex-start', gap: space.s, paddingTop: space.l },
  error: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, borderRadius: radius.card, paddingLeft: space.l, paddingVertical: space.s },
  errorText: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  wall: { gap: GAP },
  wallRow: { flexDirection: 'row', justifyContent: 'center', gap: GAP },
  tag: { position: 'absolute', top: space.s, left: space.s },
  credits: { position: 'absolute', left: space.s, right: space.s, bottom: space.s, gap: space.xs },
  legal: { paddingHorizontal: space.side, paddingTop: space.l, paddingBottom: space.xxl },
  legalTitle: { marginBottom: space.s },
  p: { marginTop: space.m },
});
