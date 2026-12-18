// A friend's photos of today, full screen over Home, tapped through like a story: it grows out of the circle that was
// tapped, a bar at the top for each photo they have in, their picture and name under the bars (a tap opens their page),
// which shot it is, and at the foot the points and the judge's line. Tap the right of the photo for the next one, the
// left for the one before; past a friend's last photo comes the next friend in Home's row, and after the last friend
// it closes. A swipe sideways skips to the next or last friend, a swipe down closes. No timer: a photo stays until
// you tap. Report and Block sit behind the "…".
import type { ImageLoadEventData } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Badges, saidBadges } from '@/components/badges';
import { HouseMark, Photo } from '@/components/board/parts';
import { placeIn } from '@/components/board/place';
import { DARK, RISE } from '@/components/board/Viewer';
import { reportPhoto } from '@/components/home/moderation';
import { ringOrder } from '@/components/home/Shots';
import { Avatar, Press, Text } from '@/components/ui';
import { KINDS, useContest, useStoryShots, type StoryShot } from '@/data/contest';
import { useStore } from '@/data/store';
import { FIXED_MAX_SCALE, motion, OnVideo, space, videoChrome } from '@/theme';

const OPEN = { duration: 280, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const CLOSE_MS = 220;
const CLOSE = { duration: CLOSE_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const SNAP = motion.snap; // on its own: a worklet that reads `motion` copies all of it
const BACK = 0.32; // this share of the screen, from the left, goes back; the rest goes on
const DOWN = 110; // dragged this far down, or flicked, it closes
const SIDE = 70; // dragged this far sideways, or flicked, it skips to the next or last friend
const FLICK = 700;
const SEG = 3; // a progress bar's height

export default function Story() {
  const { id, x, y, size } = useLocalSearchParams<{ id: string; x?: string; y?: string; size?: string }>();
  const { friends, block } = useStore();
  const stories = useStoryShots();
  const { words } = useContest();
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const reduced = useReducedMotion();

  // Everyone in Home's row with a photo in that you can see, in the row's order.
  const people = ringOrder(stories.pretend ?? friends).map((user) => ({ user, shots: stories.of(user.id) })).filter((q) => q.shots.length);
  const [at, setAt] = useState({ who: id, n: 0 });
  const p = people.findIndex((q) => q.user.id === at.who);
  const person = people[p];
  const n = person ? Math.min(at.n, person.shots.length - 1) : 0;
  const shot = person?.shots[n];
  // The photo a tap brings next, drawn underneath so it is there when it is wanted.
  const upNext: StoryShot | undefined = person?.shots[n + 1] ?? people[p + 1]?.shots[0];

  const [bar, setBar] = useState(safe.top + 72); // where the bars and the name end
  const [foot, setFoot] = useState(height * 0.75); // where the words start

  const t = useSharedValue(0); // 0 the circle, 1 open
  const drag = useSharedValue(0); // pulled down
  const axis = useSharedValue(0); // 0 not yet known, 1 up/down, 2 sideways
  const faded = useSharedValue(0); // 1 once it leaves by a swipe or from another friend's photos: it fades, not shrinks
  const shut = useRef(false);

  // From the full screen to the circle it grew out of: the move and the scale.
  const g = x && y && size ? { dx: +x + +size / 2 - width / 2, dy: +y + +size / 2 - height / 2, k: +size / width } : null;

  // It grows once the screen is up (the stack says so a moment after this mounts): started sooner, the growing is over
  // before there is anything to see. The timer is for a stack that never says.
  const navigation = useNavigation();
  useEffect(() => {
    const open = () => {
      if (!shut.current) t.set(reduced ? 1 : withTiming(1, OPEN));
    };
    const off = navigation.addListener('transitionEnd' as never, open);
    const late = setTimeout(open, 500);
    return () => {
      off();
      clearTimeout(late);
    };
  }, []);

  const close = (fade = false) => {
    if (shut.current) return;
    shut.current = true;
    if (fade || at.who !== id) faded.set(1);
    t.set(reduced ? 0 : withTiming(0, CLOSE));
    setTimeout(() => router.back(), reduced ? 0 : CLOSE_MS);
  };
  // Nobody to show (they took theirs down, or you blocked them): nothing to stay for.
  const nobody = !person && !stories.loading;
  useEffect(() => {
    if (nobody) close(true);
  }, [nobody]);

  const next = () => {
    if (!person) return;
    if (n < person.shots.length - 1) return setAt({ who: at.who, n: n + 1 });
    const after = people[p + 1];
    if (after) setAt({ who: after.user.id, n: 0 });
    else close();
  };
  const back = () => {
    if (!person) return;
    if (n > 0) return setAt({ who: at.who, n: n - 1 });
    const before = people[p - 1];
    if (before) setAt({ who: before.user.id, n: before.shots.length - 1 });
  };
  /** A swipe sideways: on to the next friend (1) or back to the last one (-1), from their first photo. */
  const skip = (by: number) => {
    const to = people[p + by];
    if (to) setAt({ who: to.user.id, n: 0 });
    else if (by > 0) close();
  };
  const visit = () => {
    if (!person || shut.current) return;
    shut.current = true;
    router.replace({ pathname: '/user/[id]', params: { id: person.user.id, username: person.user.username } });
  };
  const more = () => {
    if (!person || !shot?.row.entryId) return;
    const gone = () => close(true);
    reportPhoto(shot.row.entryId, { username: person.user.username, block: () => { block(person.user.id); gone(); } }, gone);
  };

  const pan = usePanGesture({
    minDistance: 10,
    onUpdate: (e) => {
      if (axis.get() === 0) axis.set(Math.abs(e.translationX) > Math.abs(e.translationY) ? 2 : 1);
      if (axis.get() === 1) drag.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      const sideways = axis.get() === 2;
      axis.set(0);
      if (sideways) {
        if (!e.canceled && (Math.abs(e.translationX) > SIDE || Math.abs(e.velocityX) > FLICK)) scheduleOnRN(skip, e.translationX < 0 ? 1 : -1);
        return;
      }
      if (!e.canceled && (e.translationY > DOWN || e.velocityY > FLICK)) scheduleOnRN(close, true);
      else drag.set(withSpring(0, SNAP));
    },
  });

  const scrim = useAnimatedStyle(() => ({ opacity: t.get() * (1 - Math.min(0.6, drag.get() / height)) }));
  const sheet = useAnimatedStyle(() => {
    const k = 1 - t.get();
    if (!g || faded.get()) return { opacity: t.get(), borderRadius: 0, transform: [{ translateX: 0 }, { translateY: drag.get() }, { scale: 1 - 0.06 * k }] };
    return {
      opacity: Math.min(1, t.get() * 3),
      borderRadius: (k * width) / 2,
      transform: [{ translateX: g.dx * k }, { translateY: g.dy * k + drag.get() }, { scale: 1 + (g.k - 1) * k }],
    };
  });

  const label = shot ? (words[shot.slot] ? `${KINDS[shot.slot]}: ${words[shot.slot]}` : KINDS[shot.slot]) : '';
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={() => close()}>
      <OnVideo>
        <GestureDetector gesture={pan}>
          <View style={StyleSheet.absoluteFill}>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.scrim, scrim]} />
            <Animated.View style={[StyleSheet.absoluteFill, s.sheet, sheet]}>
              {person && shot && (
                <>
                  {upNext?.row.entryId && <Photo key={`next:${upNext.row.entryId}`} id={upNext.row.entryId} uri={upNext.row.uri} onLoad={shaped(upNext.row.entryId)} style={StyleSheet.absoluteFill} />}
                  <Shot key={shot.row.entryId} shot={shot} label={`${person.user.username}'s photo for ${label}`} bar={bar} foot={foot} />

                  {/* Dark at the top for the bars and the name, and a slow dark at the foot for the words. */}
                  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                    <LinearGradient colors={[`${videoChrome.bg}CC`, `${videoChrome.bg}00`]} style={[s.shade, { height: bar + 48 }]} />
                    <LinearGradient {...DARK} style={[s.fade, { top: foot - RISE }]} />
                  </View>

                  <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Photo before" style={[s.zone, { top: bar, width: width * BACK }]} />
                  <Pressable onPress={next} accessibilityRole="button" accessibilityLabel="Next photo" style={[s.zone, { top: bar, left: width * BACK, right: 0 }]} />

                  <View
                    pointerEvents="box-none"
                    onLayout={(e) => setBar(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
                    style={[s.top, { top: safe.top + space.s }]}
                  >
                    <View accessible accessibilityLabel={`photo ${n + 1} of ${person.shots.length}`} style={s.bars}>
                      {person.shots.map((q, i) => <View key={q.slot} style={[s.seg, i > n && s.later]} />)}
                    </View>
                    <View pointerEvents="box-none" style={s.head}>
                      <Press
                        onPress={visit}
                        accessibilityLabel={`${person.user.username}${person.user.house ? ', house player' : ''}${saidBadges(person.user.badges)}, ${label}`}
                        accessibilityHint="Opens their page"
                        style={s.who}
                      >
                        <Avatar user={person.user} size={36} />
                        <View style={s.about}>
                          <View style={s.nameRow}>
                            <Text numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.name}>{person.user.username}</Text>
                            {person.user.house && <HouseMark color={videoChrome.textMuted} />}
                            <Badges ids={person.user.badges} />
                          </View>
                          <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{label.toUpperCase()}</Text>
                        </View>
                      </Press>
                      <Press onPress={more} accessibilityLabel="Report or block" style={s.hit}>
                        <SymbolView name="ellipsis" size={20} weight="bold" tintColor={videoChrome.text} />
                      </Press>
                      <Press onPress={() => close()} accessibilityLabel="Close" style={s.hit}>
                        <SymbolView name="xmark" size={20} weight="bold" tintColor={videoChrome.text} />
                      </Press>
                    </View>
                  </View>

                  <View pointerEvents="none" onLayout={(e) => setFoot(e.nativeEvent.layout.y)} style={[s.words, { bottom: safe.bottom + space.l }]}>
                    <View accessible accessibilityLabel={`${shot.row.score} points, number ${shot.row.rank} on the board`} style={s.points}>
                      <Text variant="displayMedium" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.score}>{shot.row.score.toLocaleString()}</Text>
                      <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`PTS · #${shot.row.rank}`}</Text>
                    </View>
                    {!!shot.row.line && (
                      <View accessible accessibilityLabel={`the judge: ${shot.row.line}`} style={s.line}>
                        <Text variant="title" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`“${shot.row.line}”`}</Text>
                        <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>THE JUDGE</Text>
                      </View>
                    )}
                  </View>
                </>
              )}
            </Animated.View>
          </View>
        </GestureDetector>
      </OnVideo>
    </View>
  );
}

// Each photo's width over its height, kept once it has loaded (the next one loads ahead, under the one in view), so a
// photo comes up in its own shape instead of settling into it a frame later.
const shapes = new Map<string, number>();
const shaped = (id: string, then?: (ratio: number) => void) => ({ source: { width, height } }: ImageLoadEventData) => {
  if (!(width > 0 && height > 0)) return;
  shapes.set(id, width / height);
  then?.(width / height);
};

/** One photo, whole, between the name and the words. */
function Shot({ shot, label, bar, foot }: { shot: StoryShot; label: string; bar: number; foot: number }) {
  const { width, height } = useWindowDimensions();
  const id = shot.row.entryId!;
  const [ratio, setRatio] = useState(shapes.get(id) ?? 3 / 4);
  return <Photo id={id} uri={shot.row.uri} place={placeIn(ratio, width, height, bar, foot)} style={StyleSheet.absoluteFill} onLoad={shaped(id, setRatio)} label={label} />;
}

const s = StyleSheet.create({
  scrim: { backgroundColor: videoChrome.bg },
  sheet: { overflow: 'hidden', backgroundColor: videoChrome.surface },
  shade: { position: 'absolute', left: 0, right: 0, top: 0 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  zone: { position: 'absolute', bottom: 0 },
  top: { position: 'absolute', left: space.side, right: space.side - 12, gap: space.s },
  bars: { flexDirection: 'row', gap: space.xs, marginRight: 12 },
  seg: { flex: 1, height: SEG, borderRadius: SEG / 2, backgroundColor: videoChrome.text },
  later: { opacity: 0.35 },
  head: { flexDirection: 'row', alignItems: 'center' },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 },
  about: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  name: { fontWeight: '600', flexShrink: 1 },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  words: { position: 'absolute', left: space.side, right: space.side, gap: space.s },
  points: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  score: { transform: [{ translateY: 10 }] }, // Nunito's pull-up leaves the digits ~10 pt high, as in the Board's viewer
  line: { gap: space.s },
});
