import { useFocusEffect, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { Glass } from '@/components/Glass';
import { DayPage } from '@/components/home/DayPage';
import { countdownPremiere, feedPremiere, isLocked, ReelPage, type Insets } from '@/components/home/ReelPage';
import { Countdown, Text, useNow } from '@/components/ui';
import { ME_ID, myProfile } from '@/data/mock';
import { useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { FIXED_MAX_SCALE, OnVideo, radius, space, statusBar, videoChrome } from '@/theme';

type Page = 'day' | Reel;

/** Home: a vertical pager, one window-tall page per flick. Page 1 is your day, then friends' reels. */
export default function Home() {
  const { reels, demo } = useStore();
  const { height, fontScale } = useWindowDimensions();
  const navigation = useNavigation();
  const reduced = useReducedMotion();
  const list = useRef<FlatList<Page>>(null);
  const { top } = useSafeAreaInsets();
  const [bottom, setBottom] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const insets: Insets | null = bottom === null ? null : { top, bottom };

  const premiere = feedPremiere(demo);
  const pages: Page[] = ['day', ...reels.filter((r) => r.userId !== ME_ID && r.premiere === premiere)];
  const onVideo = index > 0 || (demo.afterPremiere && demo.hasReelTonight);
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

  return (
    <View style={s.screen}>
      {/* The tab bar can't be measured, so read the bottom safe area (which includes it) from an empty probe. */}
      <SafeAreaView edges={{ bottom: true }} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={s.grow} onLayout={(e) => setBottom(height - e.nativeEvent.layout.height)} />
      </SafeAreaView>
      {insets && (
        // A text size change while the app is open left the pager unable to scroll until relaunch (iOS 27
        // simulator, native tabs). Remounting it on that change, on the same page, keeps it working.
        <FlatList
          key={fontScale}
          initialScrollIndex={index}
          ref={list}
          data={pages}
          extraData={[index, muted, insets]}
          keyExtractor={(p) => (p === 'day' ? 'day' : p.id)}
          renderItem={({ item, index: i }) => {
            const near = Math.abs(i - index) <= 1;
            return item === 'day' ? (
              <DayPage height={height} insets={insets} near={near} active={index === 0} muted={muted} onToggleMute={toggleMute} friendsBelow={pages.length > 1} />
            ) : (
              <ReelPage reel={item} height={height} insets={insets} near={near} active={i === index} muted={muted} onToggleMute={toggleMute} locked={isLocked(item, demo)} />
            );
          }}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          pagingEnabled
          bounces={false} // a pull past the cream day page in light mode showed the ink screen behind it
          showsVerticalScrollIndicator={false}
          scrollsToTop={false}
          onScroll={(e) => {
            const i = Math.round(e.nativeEvent.contentOffset.y / height);
            if (i !== index) setIndex(i);
          }}
          scrollEventThrottle={16}
          initialNumToRender={2}
          windowSize={3}
          style={{ height }}
        />
      )}
      {insets && index > 0 && (
        <View pointerEvents="box-none" style={[s.pillRow, { top: insets.top + space.xs }]}>
          <PremierePill onPress={() => list.current?.scrollToOffset({ offset: 0, animated: !reduced })} />
        </View>
      )}
    </View>
  );
}

/** Countdown and streak on liquid glass. */
function PremierePill({ onPress }: { onPress: () => void }) {
  const { demo } = useStore();
  const now = useNow();
  const premiere = countdownPremiere(new Date(now), demo);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Back to your day" accessibilityHint="Shows the countdown to the premiere">
      <OnVideo>
        <Glass interactive style={s.pill}>
          <Countdown to={premiere.getTime()} now={now} size={17} />
          <View style={s.divider} />
          <SymbolView name="flame.fill" size={15} tintColor={videoChrome.yellow} />
          <Text variant="subhead" style={s.streak} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {myProfile.streak}
          </Text>
        </Glass>
      </OnVideo>
    </Pressable>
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
  streak: { fontWeight: '600', marginLeft: -space.xs },
});
