import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Laurels } from '@/components/film';
import { Glass } from '@/components/Glass';
import { DayPage, type Cut } from '@/components/home/DayPage';
import { Leader } from '@/components/home/Leader';
import { feedPremiere, isLocked, ReelPage, reelIsOut } from '@/components/home/ReelPage';
import { Countdown, Press } from '@/components/ui';
import { ME_ID, myProfile } from '@/data/mock';
import { useReels, useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { motion, OnVideo, radius, space, statusBar, videoChrome } from '@/theme';

type Page = 'day' | Reel;

/** The bottom safe area under the floating tab bar (iOS 26 and later), in case the first frame is told less. */
const TAB_BAR = 83;
// A page is the one on screen once most of it is. FlatList refuses a config that changes, so it lives out here.
const VIEWABLE = { itemVisiblePercentThreshold: 60 };

/** Home: a vertical pager, one window-tall page per flick. Page 1 is your day, then friends' reels. */
export default function Home() {
  const { demo, clips, setDemo } = useStore();
  const reels = useReels();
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
  const [leading, setLeading] = useState(false); // the leader is up: every player pauses under it
  // The page the pager mounts on, fixed for that mount. VirtualizedList scrolls to initialScrollIndex once, on the first
  // content size change after it is above 0, so the live index here jumped the pager back to a stale page when the
  // premiere swapped last night's six reels for tonight's five.
  const [mount, setMount] = useState({ fontScale, index: 0 });
  if (mount.fontScale !== fontScale) setMount({ fontScale, index });
  // Your reel's cut and whether it is posted live here: the pager unmounts page 1 a few reels down.
  const [cut, setCut] = useState<Cut>({ style: null, posted: false });
  const insets = { top: safe.top, bottom };

  const premiere = feedPremiere(demo);
  const pages: Page[] = ['day', ...reels.filter((r) => r.userId !== ME_ID && r.premiere === premiere)];
  const onVideo = index > 0 || reelIsOut(demo);
  const toggleMute = () => setMuted((m) => !m);

  // The status bar belongs to the root stack's (tabs) screen: light over video. The other tabs set their own
  // when they take focus (see (tabs)/_layout), so nothing resets it here; a sheet over Home keeps it light.
  useFocusEffect(
    useCallback(() => {
      navigation.getParent()?.setOptions({ ...statusBar(onVideo ? 'light' : 'auto'), scrollEdgeEffects: { top: 'hidden', bottom: 'hidden' } });
    }, [navigation, onVideo]),
  );

  // A resized window changes the page height; stay on the same page.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: index * height, animated: false });
  }, [height]);

  // 9 pm: tonight's reels replace last night's, and yours exists if you filmed anything. Back to the top to see it.
  const onPremiere = () => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setCut({ style: null, posted: false });
    setDemo({ afterPremiere: true, hasReelTonight: demo.hasReelTonight || clips.length > 0, premiereAt: null });
  };

  return (
    <View style={s.screen}>
      {/* The tab bar can't be measured, so the bottom safe area (which includes it) is read from an empty probe. It
          only ever raises the fallback (see `bottom`), so the first frame is already the settled page. */}
      <SafeAreaView edges={{ bottom: true }} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={s.grow} onLayout={(e) => setProbed(Math.round(height - e.nativeEvent.layout.height))} />
      </SafeAreaView>
      {/* A text size change while the app is open left the pager unable to scroll until relaunch (iOS 27
          simulator, native tabs). Remounting it on that change, on the same page, keeps it working. */}
      <FlatList
        key={fontScale}
        initialScrollIndex={mount.index}
        ref={list}
        data={pages}
        keyExtractor={(p) => (p === 'day' ? 'day' : p.id)}
        renderItem={({ item, index: i }) => {
          const near = Math.abs(i - index) <= 1;
          return item === 'day' ? (
            <DayPage
              height={height} insets={insets} near={near} active={index === 0 && !leading} muted={muted} onToggleMute={toggleMute}
              friendsBelow={pages.length > 1} cut={cut} onCut={setCut}
            />
          ) : (
            <ReelPage reel={item} height={height} insets={insets} near={near} active={i === index && !leading} muted={muted} onToggleMute={toggleMute} locked={isLocked(item, demo)} />
          );
        }}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        pagingEnabled
        bounces={false} // a pull past the cream day page in light mode showed the ink screen behind it
        showsVerticalScrollIndicator={false}
        scrollsToTop={false}
        viewabilityConfig={VIEWABLE}
        onViewableItemsChanged={({ viewableItems }) => {
          const i = viewableItems[0]?.index;
          if (i != null) setIndex(i);
        }}
        initialNumToRender={2}
        windowSize={3}
        style={{ height }}
      />
      {index > 0 && (
        <Animated.View entering={reduced ? undefined : pillIn} exiting={reduced ? undefined : pillOut} pointerEvents="box-none" style={[s.pillRow, { top: insets.top + space.xs }]}>
          <PremierePill onPress={() => list.current?.scrollToOffset({ offset: 0, animated: !reduced })} />
        </Animated.View>
      )}
      <Leader onPremiere={onPremiere} onShow={setLeading} />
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

/** Countdown and streak on liquid glass. */
function PremierePill({ onPress }: { onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityLabel="Back to your day" accessibilityHint="Shows the countdown to the premiere">
      <OnVideo>
        <Glass interactive style={s.pill}>
          <Countdown size={17} />
          <View style={s.divider} />
          <Laurels size={15} accessibilityLabel={`${myProfile.streak} nights in a row`}>{String(myProfile.streak)}</Laurels>
        </Glass>
      </OnVideo>
    </Press>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: videoChrome.bg },
  grow: { flex: 1 },
  pillRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44,
    paddingHorizontal: space.l, borderRadius: radius.pill, overflow: 'hidden',
  },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: space.m, backgroundColor: videoChrome.line },
});
