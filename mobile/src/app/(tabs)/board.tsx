import { useGold } from '@/data/gold';
import { BoardScope, Crews } from '@/components/gold/Crews';
// The Board tab: today's contest. Four pages to swipe between, overall and one per shot, picked with the chips; beside
// them how long is left before it closes (9 pm New York time), then "Final". At the foot, over the board, your voting
// bonus as a bar (what voting is worth, and how much of it you have), the Vote button and a round button that scrolls
// to your row on the page in view. Voting
// and a photo seen large open over this tab in place (components/board/Voting.tsx and Viewer.tsx), not as screens of
// their own.
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, scrollTo, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type AnimatedRef, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';
import { scheduleOnRN } from 'react-native-worklets';

import { timeLeft } from '@/components/board/maths';
import { Standings } from '@/components/board/Standings';
import { Viewer, type Opened } from '@/components/board/Viewer';
import { explainBonus, Voting } from '@/components/board/Voting';
import { Header, useTabAgain } from '@/components/chrome';
import { Grain } from '@/components/film';
import { ProfileShortcut } from '@/components/ProfileShortcut';
import { PullMascot, usePull, usePullLogo } from '@/components/Pull';
import { spot } from '@/components/Tutorial';
import { Button, Press, Text, useNow } from '@/components/ui';
import { KINDS, useBoard, useContest, type Slot } from '@/data/contest';
import { warmReplay } from '@/data/replay';
import { DEV_TOOLS, useStore } from '@/data/store';
import { select } from '@/lib/feedback';
import { control, FIXED_MAX_SCALE, motion, radius, space, statusBar, type, useTheme } from '@/theme';

const PAGES: (Slot | null)[] = [null, 0, 1, 2];

export default function Board() {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const navigation = useNavigation();
  const { me } = useStore();
  const gold = useGold();
  const [crews, setCrews] = useState(false);
  const params = useLocalSearchParams<{ crews?: string }>();
  useEffect(() => { if (params.crews && gold.enabled) setCrews(true); }, [params.crews, gold.enabled]);
  useFocusEffect(useCallback(() => {
    if (crews) void gold.reload();
  }, [crews, gold.reload]));
  const contest = useContest();
  const pager = useAnimatedRef<Animated.ScrollView>();
  const page = useSharedValue(0); // the pager's place, in pages
  const jump = useSharedValue(-1); // the chip just tapped: the orange goes there at once, ahead of the pager's glide
  const [index, setIndex] = useState(0);
  const [foot, setFoot] = useState(0); // the Vote bar's height: the board's bottom padding
  const [pagerY, setPagerY] = useState(0); // where the pages start in the whole scroll
  const [seen, setSeen] = useState(0); // the whole scroll's height on screen
  const [mineY, setMineY] = useState<(number | null)[]>([null, null, null, null]); // your row's place on each page
  // One board per page, held here: the whole tab pulls to refresh the page in view.
  const boards = [useBoard(PAGES[0]), useBoard(PAGES[1]), useBoard(PAGES[2]), useBoard(PAGES[3])];
  const lastPrivacy = useRef(gold.data.incognito);
  useEffect(() => {
    if (lastPrivacy.current === gold.data.incognito) return;
    lastPrivacy.current = gold.data.incognito;
    for (const board of boards) void board.refresh();
  }, [gold.data.incognito]);
  const pulling = usePull(async () => {
    if (crews) await gold.reload();
    else await Promise.all([boards[index].refresh(), gold.reload()]);
  });
  const pullLogo = usePullLogo(pulling);
  // One vertical scroll owns the header, swipe pager and rows. Move its render window in
  // eight-row increments, without sending every scroll event to the React thread.
  const rowHeight = Math.max(68, Math.ceil(44 * Math.min(fontScale, FIXED_MAX_SCALE)) + space.l);
  const [first, setFirst] = useState(0);
  const offset = pulling.offset;
  useAnimatedReaction(
    () => Math.max(0, Math.floor((offset.get() - pagerY) / rowHeight / 8) * 8),
    (next, prev) => { if (next !== prev) scheduleOnRN(setFirst, next); },
  );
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
  // The Daily Replay button's day, loaded with its photos while the board is in front, so it opens at once.
  const pretend = DEV_TOOLS && !!me.devContest;
  useFocusEffect(useCallback(() => warmReplay(me.id, me.username, pretend), [me.id, me.username, pretend, contest.open]));

  const turned = (i: number) => {
    setIndex(i);
    select();
  };
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      page.set(e.contentOffset.x / width);
      if (jump.get() >= 0 && Math.abs(page.get() - jump.get()) < 0.01) jump.set(-1); // the pager caught up with the chip
    },
    onBeginDrag: () => {
      jump.set(-1);
    },
  });
  useAnimatedReaction(
    () => Math.min(3, Math.max(0, Math.round(page.get()))),
    (i, was) => {
      if (was !== null && i !== was) scheduleOnRN(turned, i);
    },
  );
  const go = (i: number) => {
    jump.set(i);
    pager.current?.scrollTo({ x: i * width, animated: !reduced });
  };
  // Board pressed while Board is showing: back to Overall at the top, with nothing open over it.
  const whole = useAnimatedRef<Animated.ScrollView>();
  useTabAgain('board', () => {
    setCrews(false);
    setVoting(false);
    setOpened(null);
    go(0);
    whole.current?.scrollTo({ y: 0, animated: !reduced });
  });
  // Your row on the page in view, scrolled to the middle of what shows above the Vote bar.
  const mine = mineY[index];
  const toMine = () => {
    if (mine === null) return;
    select();
    whole.current?.scrollTo({ y: Math.max(0, pagerY + mine - (seen - foot) / 2 + 32), animated: !reduced });
  };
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
  // The voting bonus, 0 to 100 on each of your photos; null with no photo in, or once the day is final. Held while
  // voting covers the board, so the bar fills and the number counts up as you come back.
  const earned = contest.open ? (contest.mine.find((e) => e)?.bonus ?? null) : null;
  const [bonus, setBonus] = useState(earned);
  useEffect(() => {
    if (!voting) setBonus(earned);
  }, [voting, earned]);
  const vote = !contest.open ? null : (
    <Button title={bonus === null ? 'Vote' : bonus >= 100 ? 'Keep voting' : 'Vote to earn points'} onPress={() => setVoting(true)} style={s.grow} />
  );

  return (
    <View style={[s.root, { backgroundColor: colors.bg }]}>
      <SafeAreaView edges={{ top: true, bottom: true }} style={s.root}>
        <Animated.ScrollView
          ref={whole}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={crews}
          onScroll={pulling.onScroll}
          style={[s.root, pulling.held]}
          showsVerticalScrollIndicator={false}
          onLayout={(e) => setSeen(e.nativeEvent.layout.height)}
          contentContainerStyle={{ paddingBottom: (crews ? 0 : foot) + space.xl }}
        >
          <Header logo={pullLogo.logo} right={<ProfileShortcut />} />
          {gold.enabled && <BoardScope crews={crews} change={on => {
            setCrews(on);
            whole.current?.scrollTo({ y: 0, animated: false });
            if (!on) { setIndex(0); page.set(0); jump.set(-1); }
          }} />}
          {crews ? <Crews /> : <>
          <Press style={[s.replay, { backgroundColor: colors.fill }]} onPress={() => router.push('/replay')} accessibilityLabel="Daily Replay, watch your results">
            <SymbolView name="play.circle.fill" size={23} tintColor={colors.accentText} />
            <Text variant="button" style={s.grow}>Daily Replay</Text>
            <SymbolView name="chevron.right" size={15} weight="semibold" tintColor={colors.textMuted} />
          </Press>
          <View style={s.row}>
            <Chips chips={chips} index={index} page={page} jump={jump} pager={pager} span={width} onPick={go} />
            <Closes to={contest.closesAt} open={contest.open} onFinal={final} />
          </View>

          {/* The tutorial lights the board from here down, and the Vote bar (spot). */}
          <View ref={spot('board')} collapsable={false} onLayout={(e) => setPagerY(e.nativeEvent.layout.y)}>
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
                first={first}
                visible={Math.ceil(seen / rowHeight)}
                rowHeight={rowHeight}
                active={index === i}
                stamp={stamp}
                open={contest.open}
                onMine={(y) => setMineY((was) => (was[i] === y ? was : was.map((v, j) => (j === i ? y : v))))}
                onOpen={(row, from, label) => setOpened({ row, from, label, rows: boards[i].rows })}
              />
            ))}
          </Animated.ScrollView>
          </View>
          </>}
        </Animated.ScrollView>
        {!crews && (!!vote || mine !== null) && (
          <View pointerEvents="box-none" onLayout={(e) => setFoot(e.nativeEvent.layout.height)} style={s.foot}>
            {/* The board fades out under the bar rather than stopping at a line. */}
            <LinearGradient pointerEvents="none" colors={[`${colors.bg}00`, colors.bg]} style={s.fade} />
            <View style={{ backgroundColor: colors.bg }}>
              {bonus !== null && <BonusBar value={bonus} />}
              <View style={s.bar}>
                {vote && <View ref={spot('vote')} collapsable={false} style={s.grow}>{vote}</View>}
                {mine !== null && (
                  <Press onPress={toMine} accessibilityLabel="Jump to you" accessibilityHint="Scrolls the board to your row" style={[s.jump, { backgroundColor: colors.fill }]}>
                    <SymbolView name="scope" size={24} weight="medium" tintColor={colors.text} />
                  </Press>
                )}
              </View>
            </View>
          </View>
        )}
      </SafeAreaView>
      <Grain />
      {/* Pull down anywhere to refresh the page in view: the header's logo drops into the gap under the status bar. */}
      <PullMascot {...pulling} top={safe.top} from={pullLogo.from} />
      {opened && (
        <Viewer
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
 * How long is left before the board goes final (9 pm New York time), as one big number at the end of the chips' row;
 * then "Final". VoiceOver hears the whole of it. Re-renders every second, so it is a leaf of its own. `onFinal` runs
 * when it turns final while you look.
 */
function Closes({ to, open, onFinal }: { to: number; open: boolean; onFinal: () => void }) {
  const now = useNow();
  const final = !open || now >= to;
  useEffect(() => {
    if (final && open) onFinal(); // the clock got there first: ask the server, which closes the day on that read
  }, [final]);
  if (final) {
    return (
      <Text variant="button" accessibilityLabel="Final. New three at midnight, New York time" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        Final
      </Text>
    );
  }
  const at = new Date(to).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={`Closes at ${at}, ${timeLeft(to - now, true)} left`} style={s.closes}>
      <Text variant="displaySmall" allowFontScaling={false} style={s.digits}>{timeLeft(to - now).split(' ')[0]}</Text>
      <Text variant="caption" color="textMuted" allowFontScaling={false}>left</Text>
    </View>
  );
}

const FILL_MS = 600;
const EASE = motion.ease; // read here: a worklet that reads `motion` copies all of it

/**
 * Your voting bonus over the Vote button: how much of the 100 you have, as a number that counts up and a bar that
 * fills in orange when it grows (back from voting). The unfinished part is the reason to vote. A tap says how it grows.
 */
function BonusBar({ value }: { value: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const fill = useSharedValue(value / 100);
  const [n, setN] = useState(value);
  useEffect(() => {
    if (reduced || n === value) {
      fill.set(value / 100);
      return setN(value);
    }
    fill.set(withTiming(value / 100, { duration: FILL_MS, easing: EASE }));
    const from = n;
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / FILL_MS);
      setN(Math.round(from + (value - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.min(1, Math.max(0, fill.get())) }] }));
  return (
    <Press onPress={explainBonus} accessibilityLabel={`Your voting bonus, ${value} of 100`} accessibilityHint="Says how it grows" style={s.bonus}>
      <View style={s.bonusLine}>
        <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>Your voting bonus</Text>
        <Text variant="title" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.tabular}>
          {`+${n}`}
          <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}> / 100</Text>
        </Text>
      </View>
      <View style={[s.meter, { backgroundColor: colors.fill }]}>
        <Animated.View style={[s.meterFill, { backgroundColor: colors.accent }, bar]} />
      </View>
    </Press>
  );
}

type Chip = { title: string; said: string };

const SHORT = ['All', '1', '2', '3'];
const SHUT = control.chip; // a shut chip is a circle
const SPRING = motion.object; // read here: a worklet that reads `motion` copies all of it
const SQUEEZE = 0.22; // how much smaller the orange is half way between two places

/**
 * One track for the four pages, built like a sliding door. "All", 1, 2, 3 are written on the track and never move:
 * each where it sits when its page is left of the one in view, and again where it sits when right of it. The orange
 * chip slides over them one place a page, so it covers the one it lands on and uncovers the one it leaves. Its own
 * words ride inside it like a small pager. It is on a spring: it chases the pager's scroll under a swipe and goes
 * straight to a tapped chip, squeezes narrower between two places and lands a little wide before it settles. Only the
 * orange changes size; the words keep theirs, and nothing is laid out again.
 */
function Chips({ chips, index, page, jump, pager, span, onPick }: {
  chips: Chip[]; index: number; page: SharedValue<number>; jump: SharedValue<number>;
  /** The pager and one page's width, to turn the pages from here. */
  pager: AnimatedRef<Animated.ScrollView>; span: number; onPick: (i: number) => void;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const last = chips.length - 1;
  const open = width - space.xs * 2 - SHUT * last;
  const at = useDerivedValue(() => withSpring(Math.min(last, Math.max(0, jump.get() >= 0 ? jump.get() : page.get())), SPRING));
  // Smallest half way between two places; the spring carries it past full size as it lands.
  const size = useDerivedValue(() => withSpring(1 - SQUEEZE * Math.sin(Math.PI * Math.abs(at.get() - Math.round(at.get()))), SPRING));
  // Narrower about its own middle, never shorter; the words inside are pushed back so they stay where they were.
  const thumb = useAnimatedStyle(() => ({
    width: open * size.get(),
    transform: [{ translateX: at.get() * SHUT + (open * (1 - size.get())) / 2 }],
  }));
  const steady = useAnimatedStyle(() => ({ transform: [{ translateX: (-open * (1 - size.get())) / 2 }] }));
  // Drag along the track and the orange goes with the finger, point for point, turning the pages under it; let go
  // and it settles on the nearest.
  const from = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetX: [-space.s, space.s],
    failOffsetY: [-space.l, space.l],
    onActivate: () => {
      from.set(page.get());
      jump.set(-1);
    },
    onUpdate: (e) => {
      scrollTo(pager, Math.min(last, Math.max(0, from.get() + e.translationX / SHUT)) * span, 0, false);
    },
    onDeactivate: () => {
      const to = Math.round(Math.min(last, Math.max(0, page.get())));
      jump.set(to);
      scrollTo(pager, to * span, 0, true);
    },
  });
  const words = useAnimatedStyle(() => ({ transform: [{ translateX: -at.get() * open }] }));
  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityRole="tablist"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={[s.track, { backgroundColor: colors.fill }]}
      >
        {width > 0 && (
          <>
            <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
              {SHORT.map((short, i) => [
                i < last && <Short key={`l${i}`} left={space.xs + i * SHUT} title={short} />,
                i > 0 && <Short key={`r${i}`} left={space.xs + open + (i - 1) * SHUT} title={short} />,
              ])}
              <Animated.View style={[s.thumb, { backgroundColor: colors.accent }, thumb]}>
                <Animated.View style={[{ width: open }, steady]}>
                  <Animated.View style={[s.words, words]}>
                    {chips.map((chip, i) => (
                      <View key={i} style={[s.word, { width: open }]}>
                        <Text variant="subhead" color="onAccent" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.semibold}>
                          {chip.title}
                        </Text>
                      </View>
                    ))}
                  </Animated.View>
                </Animated.View>
              </Animated.View>
            </View>
            <View style={s.taps}>
              {chips.map((chip, i) => (
                <Press
                  key={i}
                  onPress={() => onPick(i)}
                  accessibilityRole="tab"
                  accessibilityLabel={chip.said}
                  accessibilityState={{ selected: index === i }}
                  style={{ width: index === i ? open : SHUT }}
                />
              ))}
            </View>
          </>
        )}
      </View>
    </GestureDetector>
  );
}

/** A shut chip's name, written on the track. */
function Short({ left, title }: { left: number; title: string }) {
  return (
    <View style={[s.short, { left }]}>
      <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.semibold}>{title}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  replay: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginHorizontal: space.side, marginVertical: space.s,
    paddingHorizontal: space.l, minHeight: control.pill, borderRadius: radius.pill },
  root: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.side, marginTop: space.l },
  track: { flex: 1, height: control.chip + space.xs * 2, borderRadius: radius.pill, overflow: 'hidden' },
  thumb: { position: 'absolute', left: space.xs, top: space.xs, height: control.chip, borderRadius: radius.pill, overflow: 'hidden' },
  words: { flexDirection: 'row', height: control.chip },
  word: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.m },
  short: { position: 'absolute', top: space.xs, width: control.chip, height: control.chip, alignItems: 'center', justifyContent: 'center' },
  taps: { ...StyleSheet.absoluteFill, flexDirection: 'row', padding: space.xs },
  closes: { alignItems: 'flex-end' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  fade: { height: space.xl },
  bar: { flexDirection: 'row', gap: space.m, justifyContent: 'flex-end', paddingHorizontal: space.side, paddingBottom: space.s },
  bonus: { minHeight: 44, justifyContent: 'center', gap: space.s, paddingHorizontal: space.side, paddingBottom: space.m },
  bonusLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  tabular: { fontVariant: ['tabular-nums'] },
  meter: { height: space.s, borderRadius: radius.pill, overflow: 'hidden' },
  meterFill: { width: '100%', height: '100%', borderRadius: radius.pill, transformOrigin: 'left' },
  jump: { width: control.main, height: control.main, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  digits: { fontSize: type.title.fontSize },
  semibold: { fontWeight: '600' },
});
