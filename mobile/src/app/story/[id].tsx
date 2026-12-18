// Friends' photos of today, full screen over Home, tapped through like stories: it grows out of the circle that was
// tapped, a bar at the top for each photo that friend has in, their picture and name under the bars (a tap opens their
// page), which shot it is, and at the foot the points and the judge's line. Tap the right of the photo for the next one,
// the left for the one before. Each friend is one face of a cube: past a friend's last photo, or with a swipe sideways,
// the cube turns to the next friend in Home's row (it follows the finger), and after the last friend it closes. A swipe
// down closes. No timer: a photo stays until you tap. Report and Block sit behind the "…".
import type { ImageLoadEventData } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Badges, saidBadges } from '@/components/badges';
import { HouseMark, Photo } from '@/components/board/parts';
import { placeIn } from '@/components/board/place';
import { DARK, RISE } from '@/components/board/Viewer';
import { reportPhoto } from '@/components/home/moderation';
import { ringOrder } from '@/components/home/Shots';
import { SymbolView } from '@/components/Symbol';
import { Avatar, Press, Text } from '@/components/ui';
import { KINDS, useContest, useStoryShots, type StoryFriend, type StoryShot } from '@/data/contest';
import { useStore } from '@/data/store';
import { FIXED_MAX_SCALE, motion, OnVideo, space, videoChrome } from '@/theme';

const OPEN = { duration: 280, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const CLOSE_MS = 220;
const CLOSE = { duration: CLOSE_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const TURN = { duration: 300, easing: Easing.bezier(0.4, 0, 0.2, 1) }; // a tap turning the cube to the next friend
const SNAP = motion.snap; // on its own: a worklet that reads `motion` copies all of it
const BACK = 0.32; // this share of the screen, from the left, goes back; the rest goes on
const DOWN = 110; // dragged this far down, or flicked, it closes
const SIDE = 0.25; // dragged this share of the screen sideways, or flicked, the cube turns
const FLICK = 700;
const SEG = 3; // a progress bar's height
const DEPTH = 2.5; // how far the eye is from the cube, in screen widths: nearer and the faces narrow faster as they turn away

type Person = { user: StoryFriend; shots: StoryShot[] };

export default function Story() {
  const { id, x, y, size } = useLocalSearchParams<{ id: string; x?: string; y?: string; size?: string }>();
  const { friends, block } = useStore();
  const stories = useStoryShots();
  const { words } = useContest();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();

  // Everyone in Home's row with a photo in that you can see, in the row's order: the cube's faces.
  const people: Person[] = ringOrder(stories.pretend ?? friends).map((user) => ({ user, shots: stories.of(user.id) })).filter((q) => q.shots.length);
  const first = Math.max(0, people.findIndex((q) => q.user.id === id));
  const [at, setAt] = useState(first); // the friend in front
  const [seen, setSeen] = useState<Record<string, number>>({}); // which photo each friend is on: back at a friend, where you left them
  const last = people.length - 1;
  const person: Person | undefined = people[Math.min(at, last)];
  const nOf = (q: Person) => Math.min(seen[q.user.id] ?? 0, q.shots.length - 1);

  const t = useSharedValue(0); // 0 the circle, 1 open
  const pos = useSharedValue(first); // the friend in front, between two while the cube turns
  const cur = useSharedValue(first); // the friend it settles on, for the gesture's thread
  const drag = useSharedValue(0); // pulled down
  const axis = useSharedValue(0); // 0 not yet known, 1 up/down, 2 sideways
  const faded = useSharedValue(0); // 1 once it leaves by a swipe or from another friend's photos: it fades, not shrinks
  const shut = useRef(false);

  // From the full screen to the circle it grew out of: the move and the scale.
  const g = x && y && size ? { dx: +x + +size / 2 - width / 2, dy: +y + +size / 2 - height / 2, k: +size / width } : null;

  // It grows once the screen is up (the stack says so a moment after this mounts): started sooner, the growing is over
  // before there is anything to see. The timer is for a stack that never says; whichever comes first starts it, once
  // (started again, the growing slows to a crawl near its end). Once it has grown, the friends either side and each
  // friend's next photo load: until then the photo in front has the phone to itself.
  const navigation = useNavigation();
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    let started: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      if (started || shut.current) return;
      t.set(reduced ? 1 : withTiming(1, OPEN));
      started = setTimeout(() => setGrown(true), reduced ? 0 : OPEN.duration);
    };
    const off = navigation.addListener('transitionEnd' as never, open);
    const late = setTimeout(open, 500);
    return () => {
      off();
      clearTimeout(late);
      clearTimeout(started);
    };
  }, []);

  const close = (fade = false) => {
    if (shut.current) return;
    shut.current = true;
    if (fade || person?.user.id !== id) faded.set(1);
    t.set(reduced ? 0 : withTiming(0, CLOSE));
    setTimeout(() => router.back(), reduced ? 0 : CLOSE_MS);
  };
  // Nobody to show (they took theirs down, or you blocked them): nothing to stay for.
  const nobody = !person && !stories.loading;
  useEffect(() => {
    if (nobody) close(true);
  }, [nobody]);

  /** Turns the cube to another friend. */
  const turn = (to: number) => {
    cur.set(to);
    pos.set(reduced ? to : withTiming(to, TURN));
    setAt(to);
  };
  const next = () => {
    if (!person) return;
    const n = nOf(person);
    if (n < person.shots.length - 1) setSeen({ ...seen, [person.user.id]: n + 1 });
    else if (at < last) turn(at + 1);
    else close();
  };
  const back = () => {
    if (!person) return;
    const n = nOf(person);
    if (n > 0) setSeen({ ...seen, [person.user.id]: n - 1 });
    else if (at > 0) turn(at - 1);
  };
  const visit = () => {
    if (!person || shut.current) return;
    shut.current = true;
    router.replace({ pathname: '/user/[id]', params: { id: person.user.id, username: person.user.username } });
  };
  const more = () => {
    const entry = person?.shots[nOf(person)]?.row.entryId;
    if (!person || !entry) return;
    const gone = () => close(true);
    reportPhoto(entry, { username: person.user.username, block: () => { block(person.user.id); gone(); } }, gone);
  };

  const pan = usePanGesture({
    minDistance: 10,
    onUpdate: (e) => {
      // Android's first update comes as the pan starts, with nothing moved in it yet (every swipe read as up or down,
      // so a sideways one did nothing): the way it goes is read from the first that has moved.
      if (axis.get() === 0) {
        if (!e.translationX && !e.translationY) return;
        axis.set(Math.abs(e.translationX) > Math.abs(e.translationY) ? 2 : 1);
      }
      if (axis.get() === 1) {
        drag.set(Math.max(0, e.translationY));
        return;
      }
      let p = cur.get() - e.translationX / width;
      if (p < 0) p *= 0.25; // before the first friend or past the last: it gives a little, then holds
      if (p > last) p = last + (p - last) * 0.25;
      pos.set(p);
    },
    onDeactivate: (e) => {
      const sideways = axis.get() === 2;
      axis.set(0);
      if (!sideways) {
        if (!e.canceled && (e.translationY > DOWN || e.velocityY > FLICK)) scheduleOnRN(close, true);
        else drag.set(withSpring(0, SNAP));
        return;
      }
      const now = cur.get();
      let to = now;
      if (!e.canceled && (e.translationX < -width * SIDE || e.velocityX < -FLICK)) to = now + 1;
      if (!e.canceled && (e.translationX > width * SIDE || e.velocityX > FLICK)) to = now - 1;
      // Past the last friend there is nothing to turn to: it closes, as a tap there does.
      if (to > last) {
        pos.set(withSpring(now, SNAP));
        scheduleOnRN(close, true);
        return;
      }
      to = Math.max(0, to);
      pos.set(reduced ? to : withSpring(to, { ...SNAP, velocity: -e.velocityX / width }));
      cur.set(to);
      if (to !== now) scheduleOnRN(setAt, to);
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

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={() => close()}>
      <OnVideo>
        <GestureDetector gesture={pan}>
          <View style={StyleSheet.absoluteFill}>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.scrim, scrim]} />
            <Animated.View style={[StyleSheet.absoluteFill, s.sheet, sheet]}>
              {/* Only the friend in front and the ones either side are drawn: the faces the cube can show. */}
              {people.map((q, i) => Math.abs(i - at) <= (grown ? 1 : 0) && (
                <Face
                  key={q.user.id} person={q} i={i} pos={pos} n={nOf(q)} words={words} active={i === at} ahead={grown}
                  onNext={next} onBack={back} onVisit={visit} onMore={more} onClose={() => close()}
                />
              ))}
            </Animated.View>
          </View>
        </GestureDetector>
      </OnVideo>
    </View>
  );
}

type FaceProps = {
  person: Person; i: number; pos: SharedValue<number>; n: number; words: readonly string[]; active: boolean; ahead: boolean;
  onNext: () => void; onBack: () => void; onVisit: () => void; onMore: () => void; onClose: () => void;
};

/**
 * One friend: a face of the cube. The face in front lies flat; as the cube turns it swings back on the edge it shares
 * with the face coming in, the two always at a right angle, the edge crossing the screen with the finger.
 */
function Face({ person, i, pos, n, words, active, ahead, onNext, onBack, onVisit, onMore, onClose }: FaceProps) {
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  // Where the bars and the name end, and where the words start: the same on every face, so a face that comes in
  // starts where the last one measured, and its photo is not placed twice.
  const [bar, setBar] = useState(laid.bar || safe.top + 72);
  const [foot, setFoot] = useState(laid.foot || height * 0.75);
  const shot = person.shots[n];
  // The photo a tap brings next, loaded underneath so it is there when it is wanted. Never drawn: a turning face draws
  // one photo, not two.
  const upNext = ahead ? person.shots[n + 1] : undefined;

  const face = useAnimatedStyle(() => {
    const o = i - pos.get(); // -1 a whole turn to the left, 0 in front, 1 a whole turn to the right
    const hinge = o < 0 ? width / 2 : -width / 2; // the edge it swings on: its right one going left, its left one coming in
    return {
      opacity: Math.abs(o) >= 1 ? 0 : 1, // edge on, there is nothing of it to see
      transform: [{ perspective: width * DEPTH }, { translateX: o * width + hinge }, { rotateY: `${o * 90}deg` }, { translateX: -hinge }],
    };
  });

  const label = words[shot.slot] ? `${KINDS[shot.slot]}: ${words[shot.slot]}` : KINDS[shot.slot];
  const { user } = person;
  return (
    <Animated.View pointerEvents={active ? 'auto' : 'none'} accessibilityElementsHidden={!active} importantForAccessibility={active ? 'auto' : 'no-hide-descendants'} style={[StyleSheet.absoluteFill, s.face, face]}>
      {upNext?.row.entryId && <Photo key={`next:${upNext.row.entryId}`} id={upNext.row.entryId} uri={upNext.row.uri} onLoad={shaped(upNext.row.entryId)} style={[StyleSheet.absoluteFill, s.unseen]} />}
      <Shot key={shot.row.entryId} shot={shot} label={`${user.username}'s photo for ${label}`} bar={bar} foot={foot} />

      {/* Dark at the top for the bars and the name, and a slow dark at the foot for the words. */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <LinearGradient colors={[`${videoChrome.bg}CC`, `${videoChrome.bg}00`]} style={[s.shade, { height: bar + 48 }]} />
        <LinearGradient {...DARK} style={[s.fade, { top: foot - RISE }]} />
      </View>

      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Photo before" style={[s.zone, { top: bar, width: width * BACK }]} />
      <Pressable onPress={onNext} accessibilityRole="button" accessibilityLabel="Next photo" style={[s.zone, { top: bar, left: width * BACK, right: 0 }]} />

      <View pointerEvents="box-none" onLayout={(e) => setBar((laid.bar = e.nativeEvent.layout.y + e.nativeEvent.layout.height))} style={[s.top, { top: safe.top + space.s }]}>
        <View accessible accessibilityLabel={`photo ${n + 1} of ${person.shots.length}`} style={s.bars}>
          {person.shots.map((q, k) => <View key={q.slot} style={[s.seg, k > n && s.later]} />)}
        </View>
        <View pointerEvents="box-none" style={s.head}>
          <Press
            onPress={onVisit}
            accessibilityLabel={`${user.username}${user.house ? ', house player' : ''}${saidBadges(user.badges)}, ${label}`}
            accessibilityHint="Opens their page"
            style={s.who}
          >
            <Avatar user={user} size={36} />
            <View style={s.about}>
              <View style={s.nameRow}>
                <Text numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.name}>{user.username}</Text>
                {user.house && <HouseMark color={videoChrome.textMuted} />}
                <Badges ids={user.badges} />
              </View>
              <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{label.toUpperCase()}</Text>
            </View>
          </Press>
          <Press onPress={onMore} accessibilityLabel="Report or block" style={s.hit}>
            <SymbolView name="ellipsis" size={20} weight="bold" tintColor={videoChrome.text} />
          </Press>
          <Press onPress={onClose} accessibilityLabel="Close" style={s.hit}>
            <SymbolView name="xmark" size={20} weight="bold" tintColor={videoChrome.text} />
          </Press>
        </View>
      </View>

      <View pointerEvents="none" onLayout={(e) => setFoot((laid.foot = e.nativeEvent.layout.y))} style={[s.words, { bottom: safe.bottom + space.l }]}>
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
    </Animated.View>
  );
}

const laid = { bar: 0, foot: 0 }; // the last face's bar and foot, as measured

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
  sheet: { overflow: 'hidden', backgroundColor: videoChrome.bg }, // the dark round the cube while it turns
  face: { overflow: 'hidden', backgroundColor: videoChrome.surface },
  unseen: { opacity: 0 }, // laid out, so it loads; at no opacity it is never drawn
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
