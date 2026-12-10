// The Board tab: today's contest. Four pages to swipe between, overall and one per shot titled with its words; a
// countdown to 9 pm New York time, then "final"; the Vote button. Voting and a photo seen large open over this tab in
// place (components/board/Voting.tsx and Viewer.tsx), not as screens of their own.
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  interpolate, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';
import { scheduleOnRN } from 'react-native-worklets';

import { Standings } from '@/components/board/Standings';
import { Viewer, type Opened } from '@/components/board/Viewer';
import { Voting } from '@/components/board/Voting';
import { Caps, Grain } from '@/components/film';
import { Avatar, BigWords, Button, Countdown, Press, Text, useNow } from '@/components/ui';
import { KINDS, useContest, type Slot } from '@/data/contest';
import { useStore } from '@/data/store';
import { select } from '@/lib/feedback';
import { defaultChannel, FIXED_MAX_SCALE, space, statusBar, useTheme } from '@/theme';

const PAGES: (Slot | null)[] = [null, 0, 1, 2];
const LABELS = ['overall', ...KINDS];
const AT = [0, 1, 2, 3];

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
  const [pageH, setPageH] = useState(0);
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
  const final = () => {
    contest.refresh();
    setStamp((n) => n + 1);
  };

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <SafeAreaView edges={{ top: true, bottom: true }} style={s.root}>
        <View style={s.pad}>
          <View style={s.title}>
            <BigWords words={['board.']} variant="displayMedium" />
            <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
              <Avatar user={user(me.id) ?? { id: me.id, username: me.username, color: defaultChannel }} size={36} />
            </Press>
          </View>
          <Closes to={contest.closesAt} open={contest.open} pretend={contest.pretend} onFinal={final} />
        </View>
        <Strip page={page} index={index} onPick={go} />

        <Animated.ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          directionalLockEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onLayout={(e) => setPageH(e.nativeEvent.layout.height)}
          style={s.root}
        >
          {pageH > 0 &&
            PAGES.map((slot, i) => (
              <Standings
                key={i}
                slot={slot}
                words={slot === null ? '' : contest.words[slot]}
                width={width}
                height={pageH}
                active={index === i}
                stamp={stamp}
                open={contest.open}
                onOpen={(row, from, label) => setOpened({ row, from, label })}
              />
            ))}
        </Animated.ScrollView>

        {contest.open && (
          <View style={s.bar}>
            {contest.unlocked ? (
              <Button title="Vote" onPress={() => setVoting(true)} />
            ) : (
              <Button title="Enter a photo to vote" onPress={() => router.navigate('/')} />
            )}
          </View>
        )}
      </SafeAreaView>
      <Grain />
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
 * Time left until 9 pm New York time, when the board goes final; then "final". Re-renders every second, so it is a
 * leaf of its own. `onFinal` runs when it turns final while you look.
 */
function Closes({ to, open, pretend, onFinal }: { to: number; open: boolean; pretend: boolean; onFinal: () => void }) {
  const now = useNow();
  const final = !open || now >= to;
  useEffect(() => {
    if (final && open) onFinal(); // the clock got there first: ask the server, which closes the day on that read
  }, [final]);
  return (
    <View style={s.closes}>
      {final ? (
        <>
          <Caps size={22} color="bulb">final</Caps>
          <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.shrink}>
            new three at midnight, New York time.
          </Text>
        </>
      ) : (
        <>
          <Caps color="textMuted">final in</Caps>
          <Countdown to={to} size={22} />
        </>
      )}
      {pretend && <Caps color="bulb" style={s.pretend}>pretend</Caps>}
    </View>
  );
}

/** The four page names, the one in view brighter, with a line under it that slides as the pages do. Tap one to go there. */
function Strip({ page, index, onPick }: { page: SharedValue<number>; index: number; onPick: (i: number) => void }) {
  const { colors } = useTheme();
  const [spots, setSpots] = useState<({ x: number; w: number } | null)[]>([null, null, null, null]);
  const xs = useSharedValue(AT);
  const ws = useSharedValue(AT);
  const ready = useSharedValue(false);
  const place = (i: number) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout; // the tab's box; the line goes under its words, inside the padding
    setSpots((all) => all.map((p, j) => (j === i ? { x: x + space.s, w: width - 2 * space.s } : p)));
  };
  useEffect(() => {
    if (!spots.every(Boolean)) return;
    xs.set(spots.map((p) => p!.x));
    ws.set(spots.map((p) => p!.w));
    ready.set(true);
  }, [spots]);
  const line = useAnimatedStyle(() => {
    const p = Math.min(3, Math.max(0, page.get()));
    return { opacity: ready.get() ? 1 : 0, transform: [{ translateX: interpolate(p, AT, xs.get()) }, { scaleX: interpolate(p, AT, ws.get()) }] };
  });
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.stripView} contentContainerStyle={s.strip}>
      {LABELS.map((label, i) => (
        <Tab key={label} i={i} label={label} page={page} selected={index === i} onPress={() => onPick(i)} onLayout={place(i)} />
      ))}
      <Animated.View pointerEvents="none" style={[s.line, { backgroundColor: colors.text }, line]} />
    </ScrollView>
  );
}

type TabProps = { i: number; label: string; page: SharedValue<number>; selected: boolean; onPress: () => void; onLayout: (e: LayoutChangeEvent) => void };

function Tab({ i, label, page, selected, onPress, onLayout }: TabProps) {
  const bright = useAnimatedStyle(() => ({ opacity: 1 - 0.55 * Math.min(1, Math.abs(page.get() - i)) }));
  return (
    <Press onPress={onPress} onLayout={onLayout} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }} style={s.tab}>
      <Animated.View style={bright}>
        <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.tabText}>{label}</Text>
      </Animated.View>
    </Press>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  pad: { paddingHorizontal: space.side, paddingTop: space.m },
  title: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  closes: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s, marginTop: space.xs, minHeight: 28 },
  shrink: { flexShrink: 1 },
  pretend: { marginLeft: 'auto' },
  stripView: { flexGrow: 0, marginTop: space.m },
  strip: { paddingHorizontal: space.side - space.s },
  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.s },
  tabText: { fontWeight: '600' },
  line: { position: 'absolute', left: 0, bottom: 6, width: 1, height: 2, transformOrigin: 'left' },
  bar: { paddingHorizontal: space.side, paddingTop: space.xs, paddingBottom: space.s },
});
