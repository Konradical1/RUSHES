import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Glass } from '@/components/Glass';
import { useTabAgain } from '@/components/chrome';
import { DayPage, useDay } from '@/components/home/DayPage';
import { PullMascot, usePull, usePullLogo } from '@/components/Pull';
import { Problem, ReelPage } from '@/components/home/ReelPage';
import { Countdown, Flame, Text } from '@/components/ui';
import { useContest } from '@/data/contest';
import { useReels, useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { tap } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, statusBar, useTheme, videoChrome } from '@/theme';

type Page = 'day' | 'reel' | Reel;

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
  const pullLogo = usePullLogo(pulling);
  const reels = useReels();
  const { reel: mine, making } = useDay();
  const { open } = useContest();
  const { height, fontScale } = useWindowDimensions();
  const navigation = useNavigation();
  const reduced = useReducedMotion();
  const list = useRef<FlatList<Page>>(null);
  const safe = useSafeAreaInsets();
  const [probed, setProbed] = useState(0);
  // The probe's first reading comes before its safe area is applied (about 0), so it can only ever add to the fallback.
  const bottom = Math.max(probed, safe.bottom, TAB_BAR);
  const [index, setIndex] = useState(0);
  // The page the pager came to rest on. Neighbours' players mount from this, not from `index` (which turns at 60% in,
  // mid-swipe): creating a video player while the page is still gliding cost a dropped frame or two on every flick.
  const [settled, setSettled] = useState(0);
  const [muted, setMuted] = useState(true);
  const [rolling, setRolling] = useState(false); // today's camera roll is open on your day: the pager holds still
  // The page the pager mounts on, fixed for that mount. VirtualizedList scrolls to initialScrollIndex once, on the first
  // content size change after it is above 0, so the live index here jumped the pager back to a stale page when the
  // reels below changed.
  const [mount, setMount] = useState({ fontScale, index: 0 });
  if (mount.fontScale !== fontScale) setMount({ fontScale, index });
  const insets = { top: safe.top, bottom };

  // useReels() is newest day first. The server only sends friends' reels once they are posted; the postedAt check
  // is for yours.
  const friends = reels.filter((r) => r.userId !== me.id && r.postedAt !== null);
  // While the contest is open your day stays page 1 once the reel is made (its three shots live there), the reel page 2.
  const split = !!mine && !making && open;
  const pages: Page[] = split ? ['day', 'reel', ...friends] : ['day', ...friends];
  const reelOnTop = !!mine && !making && !split; // page 1 is your reel, not your day
  const onVideo = index > 0 || reelOnTop;
  const toggleMute = () => setMuted((m) => !m);

  // The status bar belongs to the root stack's (tabs) screen: light over video. The other tabs set their own
  // when they take focus (see (tabs)/_layout), so nothing resets it here; a sheet over Home keeps it light.
  // On Android 'auto' comes out as the scheme's own style (theme.ts), so a change of scheme sets it again.
  const bar = statusBar(onVideo ? 'light' : 'auto');
  useFocusEffect(
    useCallback(() => {
      navigation.getParent()?.setOptions({ ...bar, scrollEdgeEffects: { top: 'hidden', bottom: 'hidden' } });
    }, [navigation, bar.statusBarStyle]),
  );

  // Pressing Home reloads. Pressed again while Home is showing, it goes back to the top: your day.
  const onHome = useRef(() => {});
  onHome.current = refresh;
  useEffect(() => navigation.addListener('tabPress' as never, () => onHome.current()), [navigation]);
  useTabAgain('index', () => index > 0 && list.current?.scrollToOffset({ offset: 0, animated: !reduced }));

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
      {/* What a pull shows behind page 1 when that is your day, in the day's colour: the screen itself is ink, for the
          reels. All of it when there is nothing below the day, the top half when a pull at the far end shows reels' ink. */}
      {!reelOnTop && <View style={[s.behind, pages.length > 1 && s.behindTop, { backgroundColor: colors.bg }]} />}
      <Animated.FlatList
        key={fontScale}
        initialScrollIndex={mount.index}
        ref={list}
        data={pages}
        keyExtractor={(p) => (typeof p === 'string' ? p : p.id)}
        renderItem={({ item, index: i }) => {
          const near = i === index || Math.abs(i - settled) <= 1;
          return typeof item === 'string' ? (
            <DayPage
              height={height} insets={insets} near={near} active={i === index} muted={muted} onToggleMute={toggleMute} friendsBelow={pages.length > i + 1} onRoll={setRolling} logo={pullLogo.logo}
              only={split ? item : undefined} onSeeReel={() => list.current?.scrollToOffset({ offset: height, animated: !reduced })}
            />
          ) : (
            <ReelPage reel={item} height={height} insets={insets} near={near} active={i === index} muted={muted} onToggleMute={toggleMute} />
          );
        }}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        pagingEnabled
        scrollEnabled={!rolling}
        maintainVisibleContentPosition={HOLD}
        onScroll={pulling.onScroll} // pull down on page 1 to refresh
        refreshControl={pulling.refreshControl}
        onMomentumScrollEnd={(e) => setSettled(Math.round(e.nativeEvent.contentOffset.y / height))}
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
      <PullMascot {...pulling} top={insets.top} ink={reelOnTop ? videoChrome.text : colors.text} from={reelOnTop ? null : pullLogo.from} />
      {index > 0 && pages[index] !== 'reel' && (
        <Animated.View entering={reduced ? undefined : pillIn} exiting={reduced ? undefined : pillOut} pointerEvents="box-none" style={[s.pillRow, { top: insets.top + space.xs }]}>
          <DayPill streak={user(me.id)?.streak ?? 0} onPress={() => list.current?.scrollToOffset({ offset: 0, animated: !reduced })} />
        </Animated.View>
      )}
      {/* Under the pill: anything that failed (a make, a like, loading), until it is tapped away. */}
      <Problem style={[s.problem, { top: insets.top + 60 }]} />
    </View>
  );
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
  const days = `${streak} ${streak === 1 ? 'day' : 'days'}`;
  return (
    <Pressable onPressIn={tap} onPress={onPress} accessibilityRole="button" accessibilityLabel="Back to your day" accessibilityHint="Shows your clips and the time until your reel">
      <OnVideo>
        <Glass interactive style={s.pill}>
          <Countdown size={17} color={videoChrome.text} />
          {streak > 0 && (
            <>
              <View style={s.divider} />
              <Flame size={18} />
              <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} accessibilityLabel={`${days} in a row`}>{days}</Text>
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
