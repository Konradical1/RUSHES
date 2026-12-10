// The Board tab: today's contest. Four pages to swipe between, overall and one per shot, picked with the chips; a pill
// saying when it closes (9 pm New York time), then "final"; the Vote button on each page under the top three. Voting
// and a photo seen large open over this tab in place (components/board/Voting.tsx and Viewer.tsx), not as screens of
// their own.
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';
import { scheduleOnRN } from 'react-native-worklets';

import { timeLeft } from '@/components/board/maths';
import { Pinned, Standings } from '@/components/board/Standings';
import { Viewer, type Opened } from '@/components/board/Viewer';
import { Voting } from '@/components/board/Voting';
import { Header, useTabAgain } from '@/components/chrome';
import { Grain } from '@/components/film';
import { Ringed, useMyBits } from '@/components/home/Shots';
import { PullMascot, usePull, usePullLogo } from '@/components/Pull';
import { Button, Press, Text, useNow } from '@/components/ui';
import { KINDS, useBoard, useContest, type Slot } from '@/data/contest';
import { useStore } from '@/data/store';
import { select } from '@/lib/feedback';
import { control, defaultChannel, FIXED_MAX_SCALE, radius, space, statusBar, useTheme } from '@/theme';

const PAGES: (Slot | null)[] = [null, 0, 1, 2];

export default function Board() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const navigation = useNavigation();
  const { me, user } = useStore();
  const contest = useContest();
  const pager = useAnimatedRef<Animated.ScrollView>();
  const page = useSharedValue(0); // the pager's place, in pages
  const [index, setIndex] = useState(0);
  const [pinned, setPinned] = useState(0);
  const myBits = useMyBits();
  // One board per page, held here: the whole tab pulls to refresh the page in view, and your row floats over all of it.
  const boards = [useBoard(PAGES[0]), useBoard(PAGES[1]), useBoard(PAGES[2]), useBoard(PAGES[3])];
  const pulling = usePull(() => boards[index].refresh());
  const pullLogo = usePullLogo(pulling);
  const safe = useSafeAreaInsets();
  const slot = PAGES[index];
  const [voting, setVoting] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [stamp, setStamp] = useState(0); // bumped to reload the page in view (voting closed, the day went final)

  // Light text over voting and a photo seen large, which are dark whatever the scheme; the system's otherwise.
  const over = voting || !!opened;
  useFocusEffect(
    useCallback(() => {
      navigation.getParent()?.setOptions(statusBar(over ? 'light' : 'auto'));
    }, [navigation, over]),
  );

  const turned = (i: number) => {
    setIndex(i);
    select();
  };
  const onScroll = useAnimatedScrollHandler((e) => {
    page.set(e.contentOffset.x / width);
  });
  useAnimatedReaction(
    () => Math.min(3, Math.max(0, Math.round(page.get()))),
    (i, was) => {
      if (was !== null && i !== was) scheduleOnRN(turned, i);
    },
  );
  const go = (i: number) => pager.current?.scrollTo({ x: i * width, animated: !reduced });
  // Board pressed while Board is showing: back to Overall at the top, with nothing open over it.
  const whole = useAnimatedRef<Animated.ScrollView>();
  useTabAgain('board', () => {
    setVoting(false);
    setOpened(null);
    go(0);
    whole.current?.scrollTo({ y: 0, animated: !reduced });
  });
  const final = () => {
    contest.refresh();
    setStamp((n) => n + 1);
  };

  // The chips: the shot's words when there are some, its kind when not; VoiceOver hears both.
  const chips = PAGES.map((slot) => {
    if (slot === null) return { title: 'Overall', said: 'Overall' };
    const words = contest.words[slot];
    return { title: words || KINDS[slot], said: words ? `${KINDS[slot]}: ${words}` : KINDS[slot] };
  });
  const vote = !contest.open ? null : contest.unlocked ? (
    <Button title="Vote" onPress={() => setVoting(true)} />
  ) : (
    <Button title="Enter a photo to vote" onPress={() => router.navigate('/')} />
  );

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <SafeAreaView edges={{ top: true, bottom: true }} style={s.root}>
        <Animated.ScrollView
          ref={whole}
          onScroll={pulling.onScroll}
          style={[s.root, pulling.held]}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: pinned + space.xl }}
        >
          <Header
            label={contest.pretend ? 'Pretend photo contest' : "Today's photo contest"}
            logo={pullLogo.logo}
            right={
              <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
                <Ringed user={user(me.id) ?? { id: me.id, username: me.username, color: defaultChannel }} bits={myBits} size={32} />
              </Press>
            }
          />
          <View style={s.titleRow}>
            <Text variant="heading" accessibilityRole="header" maxFontSizeMultiplier={FIXED_MAX_SCALE}>Leaderboard</Text>
            <Closes to={contest.closesAt} open={contest.open} onFinal={final} />
          </View>
          <Chips chips={chips} index={index} onPick={go} />

          <Animated.ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
          >
            {PAGES.map((slot, i) => (
              <Standings
                key={i}
                slot={slot}
                words={slot === null ? '' : contest.words[slot]}
                width={width}
                board={boards[i]}
                active={index === i}
                stamp={stamp}
                open={contest.open}
                action={vote}
                onOpen={(row, from, label) => setOpened({ row, from, label })}
              />
            ))}
          </Animated.ScrollView>
        </Animated.ScrollView>
        <Pinned
          slot={slot}
          words={slot === null ? '' : contest.words[slot]}
          board={boards[index]}
          open={contest.open}
          onOpen={(row, from, label) => setOpened({ row, from, label })}
          onHeight={setPinned}
        />
      </SafeAreaView>
      <Grain />
      {/* Pull down anywhere to refresh the page in view: the header's logo drops into the gap under the status bar. */}
      <PullMascot {...pulling} top={safe.top} from={pullLogo.from} />
      {opened && (
        <Viewer
          key={opened.row.entryId ?? opened.row.userId}
          opened={opened}
          onClosed={(changed) => {
            setOpened(null);
            if (changed) setStamp((n) => n + 1); // someone blocked, a photo reported: the page drops them
          }}
        />
      )}
      {voting && (
        <Voting
          onClosed={() => {
            setVoting(false);
            setStamp((n) => n + 1);
          }}
        />
      )}
    </View>
  );
}

/**
 * When the board goes final (9 pm New York time, shown in the phone's own time) and how long is left; then "final".
 * Re-renders every second, so it is a leaf of its own. `onFinal` runs when it turns final while you look.
 */
function Closes({ to, open, onFinal }: { to: number; open: boolean; onFinal: () => void }) {
  const { colors } = useTheme();
  const now = useNow();
  const final = !open || now >= to;
  useEffect(() => {
    if (final && open) onFinal(); // the clock got there first: ask the server, which closes the day on that read
  }, [final]);
  const at = new Date(to).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <View
      accessible
      accessibilityRole={final ? undefined : 'timer'}
      accessibilityLabel={final ? undefined : `Closes at ${at}, ${timeLeft(to - now, true)} left`}
      style={[s.pill, { backgroundColor: colors.fill }]}
    >
      <SymbolView name="clock" size={14} weight="semibold" tintColor={colors.textMuted} />
      <Text variant="caption" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.shrink}>
        {final ? 'Final · new three at midnight, New York time' : `Closes at ${at} · ${timeLeft(to - now)} left`}
      </Text>
    </View>
  );
}

type Chip = { title: string; said: string };

/** Overall and one chip per shot; the page in view is the orange one. Tap one to go there; the row keeps it in view. */
function Chips({ chips, index, onPick }: { chips: Chip[]; index: number; onPick: (i: number) => void }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const strip = useRef<ScrollViewInstance>(null);
  const xs = useRef<number[]>([]);
  useEffect(() => {
    strip.current?.scrollTo({ x: Math.max(0, (xs.current[index] ?? 0) - space.side), animated: !reduced });
  }, [index]);
  return (
    <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={s.chipsView} contentContainerStyle={s.chips}>
      {chips.map((chip, i) => {
        const on = index === i;
        return (
          <Press
            key={i}
            onPress={() => onPick(i)}
            onLayout={(e) => {
              xs.current[i] = e.nativeEvent.layout.x;
            }}
            hitSlop={4}
            accessibilityRole="tab"
            accessibilityLabel={chip.said}
            accessibilityState={{ selected: on }}
            style={[s.chip, { backgroundColor: on ? colors.accent : colors.fill }]}
          >
            <Text variant="subhead" color={on ? 'onAccent' : 'text'} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.semibold}>
              {chip.title}
            </Text>
          </Press>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  titleRow: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.s,
    paddingHorizontal: space.side, marginTop: space.l,
  },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: control.chip, paddingHorizontal: space.m,
    borderRadius: radius.pill, flexShrink: 1,
  },
  shrink: { flexShrink: 1 },
  chipsView: { flexGrow: 0, marginTop: space.l },
  chips: { paddingHorizontal: space.side, gap: space.s, paddingVertical: space.xs },
  chip: { height: control.chip, borderRadius: radius.pill, paddingHorizontal: space.l, justifyContent: 'center' },
  semibold: { fontWeight: '600' },
});
