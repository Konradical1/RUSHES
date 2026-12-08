import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Grain, Streak } from '@/components/film';
import { Glass } from '@/components/Glass';
import { DayPage, useDay } from '@/components/home/DayPage';
import { PullMascot, usePull } from '@/components/Pull';
import { Problem, ReelPage } from '@/components/home/ReelPage';
import { Countdown } from '@/components/ui';
import { useReels, useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { tap } from '@/lib/feedback';
import { motion, OnVideo, radius, space, statusBar, useTheme, videoChrome } from '@/theme';

type Page = 'day' | Reel;

/** The bottom safe area under the floating tab bar (iOS 26 and later), in case the first frame is told less. */
const TAB_BAR = 83;
// A page is the one on screen once most of it is. FlatList refuses a config that changes, so it lives out here.
const VIEWABLE = { itemVisiblePercentThreshold: 60 };
// A refresh (every return to the app) that brings in a newer reel puts it above the one being watched: the pager holds
// on the page in view instead of the reel under it changing. From 0: your day, always first, anchors itself.
const HOLD = { minIndexForVisible: 0 };

/** Home: a vertical pager, one window-tall page per flick. Page 1 is your day, then friends' posted reels, newest first. */
export default function Home() {
  const { me, user, refresh } = useStore();
  const { colors } = useTheme();
  const pulling = usePull(refresh);
  const reels = useReels();
  const { reel: mine, making } = useDay();
  const { height, fontScale } = useWindowDimensions();
  const navigation = useNavigation();
  const reduced = useReducedMotion();
  const list = useRef<FlatList<Page>>(null);
  const safe = useSafeAreaInsets();
  const [probed, setProbed] = useState(0);
  // The probe's first reading comes before its safe area is applied (about 0), so it can only ever add to the fallback.
  const bottom = Math.max(probed, safe.bottom, TAB_BAR);
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  // The page the pager mounts on, fixed for that mount. VirtualizedList scrolls to initialScrollIndex once, on the first
  // content size change after it is above 0, so the live index here jumped the pager back to a stale page when the
  // reels below changed.
  const [mount, setMount] = useState({ fontScale, index: 0 });
  if (mount.fontScale !== fontScale) setMount({ fontScale, index });
  const insets = { top: safe.top, bottom };

  // useReels() is newest day first. The server only sends friends' reels once they are posted; the postedAt check
  // is for yours.
  const friends = reels.filter((r) => r.userId !== me.id && r.postedAt !== null);
  // A Home tap while on the reels deals them again: anything new first (it isn't in `order`), the rest shuffled.
  const [order, setOrder] = useState<string[] | null>(null);
  const [round, setRound] = useState(0); // new keys remount the pages, so even a lone reel plays from the start
  if (order) friends.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const pages: Page[] = ['day', ...friends];
  const reelOnTop = !!mine && !making; // page 1 is your reel, not your day
  const onVideo = index > 0 || reelOnTop;
  const toggleMute = () => setMuted((m) => !m);

  // The status bar belongs to the root stack's (tabs) screen: light over video. The other tabs set their own
  // when they take focus (see (tabs)/_layout), so nothing resets it here; a sheet over Home keeps it light.
  useFocusEffect(
    useCallback(() => {
      navigation.getParent()?.setOptions({ ...statusBar(onVideo ? 'light' : 'auto'), scrollEdgeEffects: { top: 'hidden', bottom: 'hidden' } });
    }, [navigation, onVideo]),
  );

  // Pressing Home reloads. Pressed again while on the reels, it deals them again and plays the first from the start,
  // a different one than was on screen when there are two or more. The navigator emits tabPress before it switches,
  // so isFocused() is only true for a press on Home while Home is showing.
  const onHome = useRef(() => {});
  onHome.current = () => {
    refresh();
    if (!navigation.isFocused() || index === 0) return;
    const ids = shuffle(friends.map((r) => r.id));
    const showing = pages[index];
    if (ids.length > 1 && showing !== 'day' && ids[0] === showing.id) ids.push(ids.shift()!);
    setOrder(ids);
    setRound((n) => n + 1);
    list.current?.scrollToOffset({ offset: height, animated: false });
  };
  useEffect(() => navigation.addListener('tabPress' as never, () => onHome.current()), [navigation]);

  // A resized window changes the page height; stay on the same page.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: index * height, animated: false });
  }, [height]);

  return (
    <View style={s.screen}>
      {/* The tab bar can't be measured, so the bottom safe area (which includes it) is read from an empty probe. It
          only ever raises the fallback (see `bottom`), so the first frame is already the settled page. */}
      <SafeAreaView edges={{ bottom: true }} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={s.grow} onLayout={(e) => setProbed(Math.round(height - e.nativeEvent.layout.height))} />
      </SafeAreaView>
      {/* A text size change while the app is open left the pager unable to scroll until relaunch (iOS 27
          simulator, native tabs). Remounting it on that change, on the same page, keeps it working. */}
      {/* What a pull shows behind page 1 when that is your day, in the day's colour and grain: the screen itself is ink, for the
          reels. All of it when there is nothing below the day, the top half when a pull at the far end shows reels' ink. */}
      {!reelOnTop && (
        <View style={[s.behind, pages.length > 1 && s.behindTop, { backgroundColor: colors.bg }]}>
          <Grain />
        </View>
      )}
      <Animated.FlatList
        key={fontScale}
        initialScrollIndex={mount.index}
        ref={list}
        data={pages}
        keyExtractor={(p) => (p === 'day' ? 'day' : `${p.id}:${round}`)}
        renderItem={({ item, index: i }) => {
          const near = Math.abs(i - index) <= 1;
          return item === 'day' ? (
            <DayPage height={height} insets={insets} near={near} active={index === 0} muted={muted} onToggleMute={toggleMute} friendsBelow={pages.length > 1} />
          ) : (
            <ReelPage reel={item} height={height} insets={insets} near={near} active={i === index} muted={muted} onToggleMute={toggleMute} />
          );
        }}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        pagingEnabled
        maintainVisibleContentPosition={HOLD}
        onScroll={pulling.onScroll} // pull down on page 1 to refresh
        showsVerticalScrollIndicator={false}
        scrollsToTop={false}
        viewabilityConfig={VIEWABLE}
        onViewableItemsChanged={({ viewableItems }) => {
          const i = viewableItems[0]?.index;
          if (i != null) setIndex(i);
        }}
        initialNumToRender={2}
        windowSize={3}
        style={[{ height }, pulling.held]}
      />
      <PullMascot {...pulling} top={insets.top} ink={reelOnTop ? videoChrome.text : colors.text} />
      {index > 0 && (
        <Animated.View entering={reduced ? undefined : pillIn} exiting={reduced ? undefined : pillOut} pointerEvents="box-none" style={[s.pillRow, { top: insets.top + space.xs }]}>
          <DayPill streak={user(me.id)?.streak ?? 0} onPress={() => list.current?.scrollToOffset({ offset: 0, animated: !reduced })} />
        </Animated.View>
      )}
      {/* Under the pill: anything that failed (a make, a like, loading), until it is tapped away. */}
      <Problem style={[s.problem, { top: insets.top + 60 }]} />
    </View>
  );
}

/** Fisher-Yates, on a copy. */
function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The pill drops in from above the screen and leaves the same way. Transform only: glass must never be faded.
const PILL_FROM = -120;
const PILL_IN = motion.snap; // plain values out here: a worklet copies what it closes over, and `motion` as a whole does not copy
const PILL_OUT = { duration: motion.swapMs, easing: motion.ease };
function pillIn() {
  'worklet';
  return { initialValues: { transform: [{ translateY: PILL_FROM }] }, animations: { transform: [{ translateY: withSpring(0, PILL_IN) }] } };
}
function pillOut() {
  'worklet';
  return { initialValues: { transform: [{ translateY: 0 }] }, animations: { transform: [{ translateY: withTiming(PILL_FROM, PILL_OUT) }] } };
}

/**
 * The countdown to your reel and the streak, on liquid glass. A plain Pressable, as GlassButton: interactive glass
 * answers the finger itself, and Press's scale (or its fade with Reduce Motion) would fight it.
 */
function DayPill({ streak, onPress }: { streak: number; onPress: () => void }) {
  return (
    <Pressable onPressIn={tap} onPress={onPress} accessibilityRole="button" accessibilityLabel="Back to your day" accessibilityHint="Shows your clips and the time until your reel">
      <OnVideo>
        <Glass interactive style={s.pill}>
          <Countdown size={17} />
          {streak > 0 && (
            <>
              <View style={s.divider} />
              <Streak days={streak} size={15} />
            </>
          )}
        </Glass>
      </OnVideo>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: videoChrome.bg },
  grow: { flex: 1 },
  behind: { ...StyleSheet.absoluteFill },
  behindTop: { bottom: '50%' },
  pillRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44,
    paddingHorizontal: space.l, borderRadius: radius.pill, overflow: 'hidden',
  },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: space.m, backgroundColor: videoChrome.line },
  problem: { position: 'absolute', left: space.side, right: space.side },
});
