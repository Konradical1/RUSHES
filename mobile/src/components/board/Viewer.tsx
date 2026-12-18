// A board photo, full screen, over the Board tab rather than a screen of its own: it grows out of the thumbnail that
// was tapped, with where it stands (big), whose it is and the judge's line under it. Swipe up or down for the next or last
// person on that board, like a feed; swipe it left or right (or tap around it) and it closes. Report and Block sit
// behind the "…".
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StatusBar, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useBack } from '@/components/chrome';
import { reportPhoto } from '@/components/home/moderation';
import { SymbolView } from '@/components/Symbol';
import { Avatar, Press, Text } from '@/components/ui';
import type { BoardRow } from '@/data/contest';
import { useStore } from '@/data/store';
import { FIXED_MAX_SCALE, motion, OnVideo, space, videoChrome } from '@/theme';
import { Badges, saidBadges } from '@/components/badges';
import { HouseMark, Photo, Thumb } from './parts';
import { placeIn } from './place';

/** A box in window points. */
export type Rect = { x: number; y: number; w: number; h: number };
/**
 * The photo to show, what it is for ("a thing: something round"), the thumbnail it grows out of, and the board it is on.
 * `labels`: one per row instead, when the rows are one person's photos from different days (Best Photos); rank 0 has no place.
 */
export type Opened = { row: BoardRow; label: string; from: Rect | null; rows: BoardRow[]; labels?: string[] };

const OPEN = { duration: 360, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const CLOSE_MS = 280;
const CLOSE = { duration: CLOSE_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const SNAP = motion.snap; // on its own: a worklet that reads `motion` copies all of it
const SIDE = 90; // dragged this far sideways, or flicked, it closes
const TURN = 0.18; // dragged this share of the screen up or down, or flicked, the page turns
const FLICK = 700;
const BAR = 52; // the top bar under the status bar
const TAB_BAR = 83; // the floating tab bar stays over the photo: the words sit above it
const ANDROID_TAB_BAR = 80; // Android's is Material's 80 dp bar, over the gesture bar's inset (safe.bottom)
// The dark under the words comes in over RISE above them, and slowly at first, so it has no edge to see.
export const RISE = 140;
export const DARK = { colors: ['00', '14', '4D', 'A6', 'D9', 'F2'].map((a) => `${videoChrome.bg}${a}`) as [string, string, ...string[]], locations: [0, 0.15, 0.32, 0.52, 0.75, 1] as [number, number, ...number[]] };

/** Mounted when a photo opens; grows itself in, and calls `onClosed` once it has gone (`changed`: reported or blocked). */
export function Viewer({ opened, onClosed }: { opened: Opened; onClosed: (changed: boolean) => void }) {
  const { label, from } = opened;
  // The board as it was when tapped; your pinned row may sit below the top 100, then it is the only page.
  const rows = useMemo(() => {
    const at = opened.rows.findIndex((r) => r.userId === opened.row.userId && r.entryId === opened.row.entryId);
    return at < 0 ? { list: [opened.row], start: 0 } : { list: opened.rows, start: at };
  }, []);
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { block } = useStore();
  const [at, setAt] = useState(rows.start);
  const row = rows.list[at];
  const t = useSharedValue(0); // 0 the thumbnail, 1 open
  const pos = useSharedValue(rows.start); // the page in view, between pages while dragged
  const cur = useSharedValue(rows.start); // the page it settles on, for the gesture's thread
  const x = useSharedValue(0); // dragged sideways
  const axis = useSharedValue(0); // 0 not yet known, 1 up/down, 2 sideways
  const flung = useSharedValue(0); // 1 once it leaves by a sideways swipe or from another page: it fades, not shrinks
  const shut = useRef(false);
  const changed = useRef(false);
  const seen = !!row.entryId && !!row.uri;

  useEffect(() => {
    t.set(reduced ? 1 : withTiming(1, OPEN));
  }, []);

  const close = (side = 0) => {
    if (shut.current) return;
    shut.current = true;
    if (side) flung.set(1);
    t.set(reduced ? 0 : withTiming(0, CLOSE));
    x.set(reduced ? 0 : withTiming(side * width, CLOSE));
    setTimeout(() => onClosed(changed.current), reduced ? 0 : CLOSE_MS);
  };
  useBack(true, () => close());
  const gone = () => {
    changed.current = true;
    close();
  };
  const more = () =>
    reportPhoto(
      row.entryId!,
      row.isMe ? undefined : { username: row.username, block: () => { block(row.userId); gone(); } },
      gone,
    );

  const last = rows.list.length - 1;
  const pan = usePanGesture({
    minDistance: 10,
    onUpdate: (e) => {
      // Android's first update comes as the pan starts, with nothing moved in it yet (every swipe read as up or down,
      // so a sideways one did nothing): the way it goes is read from the first that has moved.
      if (axis.get() === 0) {
        if (!e.translationX && !e.translationY) return;
        axis.set(Math.abs(e.translationX) > Math.abs(e.translationY) ? 2 : 1);
      }
      if (axis.get() === 2) {
        x.set(e.translationX);
        return;
      }
      let p = cur.get() - e.translationY / height;
      if (p < 0) p *= 0.25; // past the first or last: it gives a little, then holds
      if (p > last) p = last + (p - last) * 0.25;
      pos.set(p);
    },
    onDeactivate: (e) => {
      const sideways = axis.get() === 2;
      axis.set(0);
      if (sideways) {
        if (!e.canceled && (Math.abs(e.translationX) > SIDE || Math.abs(e.velocityX) > FLICK)) scheduleOnRN(close, Math.sign(e.translationX || e.velocityX));
        else x.set(withSpring(0, { ...SNAP, velocity: e.velocityX }));
        return;
      }
      const now = cur.get();
      let to = now;
      if (!e.canceled && (e.translationY < -height * TURN || e.velocityY < -FLICK)) to = Math.min(last, now + 1);
      if (!e.canceled && (e.translationY > height * TURN || e.velocityY > FLICK)) to = Math.max(0, now - 1);
      pos.set(reduced ? to : withSpring(to, { ...SNAP, velocity: -e.velocityY / height }));
      cur.set(to);
      if (to !== now) scheduleOnRN(setAt, to);
    },
  });

  const scrim = useAnimatedStyle(() => ({ opacity: t.get() * (1 - Math.min(0.6, Math.abs(x.get()) / width)) }));
  const chrome = useAnimatedStyle(() => ({ opacity: Math.max(0, 2 * t.get() - 1) * (1 - Math.min(1, Math.abs(x.get()) / 160)) }));

  // A gesture root of its own: on a profile it opens in a Modal, which Android draws in a window outside the app's root
  // (nested in the app's, on the Board, it does nothing; on iOS it is a View).
  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={close}>
      <OnVideo>
        <GestureDetector gesture={pan}>
          <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrim]}>
              <Pressable accessible={false} onPress={() => close()} style={StyleSheet.absoluteFill} />
            </Animated.View>

            {/* Only this page and the ones either side of it are drawn. */}
            {rows.list.map((r, i) => Math.abs(i - at) <= 1 && (
              <Page
                key={r.entryId ?? r.userId}
                row={r}
                i={i}
                label={opened.labels?.[i] ?? label}
                from={i === rows.start ? from : null}
                {...{ t, pos, x, flung, close }}
              />
            ))}

            <Animated.View pointerEvents="box-none" style={[s.bar, { top: safe.top }, chrome]}>
              <Press onPress={() => close()} accessibilityLabel="Close" style={s.hit}>
                <SymbolView name="xmark" size={20} weight="bold" tintColor={videoChrome.text} />
              </Press>
              {rows.list.length > 1 && (
                <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`${at + 1} OF ${rows.list.length}`}</Text>
              )}
              {seen && !row.isMe ? (
                <Press onPress={more} accessibilityLabel="Report or block" style={s.hit}>
                  <SymbolView name="ellipsis" size={20} weight="bold" tintColor={videoChrome.text} />
                </Press>
              ) : <View style={s.hit} />}
            </Animated.View>
          </View>
        </GestureDetector>
      </OnVideo>
    </GestureHandlerRootView>
  );
}

/**
 * The viewer over a profile, in a Modal: over the page's own header, whose back and "…" would cover the viewer's.
 * Android draws a Modal in a window of its own, which copies the page's status bar text (ink by day) as it opens: here
 * it is made light over the photo, in that window and the app's, and put back to the scheme's after.
 */
export function ViewerModal({ opened, onClose, onClosed }: { opened: Opened; onClose: () => void; onClosed: (changed: boolean) => void }) {
  const dark = useColorScheme() === 'dark';
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    StatusBar.setBarStyle('light-content');
    return () => StatusBar.setBarStyle(dark ? 'light-content' : 'dark-content');
  }, [dark]);
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Viewer opened={opened} onClosed={onClosed} />
    </Modal>
  );
}

type PageProps = {
  row: BoardRow; i: number; label: string; from: Rect | null; close: (side?: number) => void;
  t: SharedValue<number>; pos: SharedValue<number>; x: SharedValue<number>; flung: SharedValue<number>;
};

/** One person's photo and words, a screen tall; the one that was tapped grows out of its thumbnail. */
function Page({ row, i, label, from, close, t, pos, x, flung }: PageProps) {
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const seen = !!row.entryId && !!row.uri;
  const bar = safe.top + BAR;
  const tabBar = Platform.OS === 'android' ? ANDROID_TAB_BAR + safe.bottom : TAB_BAR;
  const [ratio, setRatio] = useState(3 / 4); // the photo's width over its height, once it has loaded
  const [foot, setFoot] = useState(height * 0.7); // where the words start
  const place = placeIn(ratio, width, height, bar, foot);

  // The photo is whole, on a blurred copy of itself that fills the screen. From it to the thumbnail: the move and the scale, kept
  // between renders, as the styles read it.
  const g = useMemo(
    () => (from ? { dx: from.x + from.w / 2 - width / 2, dy: from.y + from.h / 2 - height / 2, k: from.w / width } : null),
    [from, width, height],
  );

  const page = useAnimatedStyle(() => ({ transform: [{ translateY: (i - pos.get()) * height }, { translateX: x.get() }] }));
  const photo = useAnimatedStyle(() => {
    const k = 1 - t.get();
    if (!g || flung.get()) return { opacity: t.get(), transform: [{ scale: 1 - 0.08 * k }] };
    return { transform: [{ translateX: g.dx * k }, { translateY: g.dy * k }, { scale: 1 + (g.k - 1) * k }] };
  });
  const chrome = useAnimatedStyle(() => ({ opacity: Math.max(0, 2 * t.get() - 1) * (1 - Math.min(1, Math.abs(x.get()) / 160)) }));

  const visit = () => {
    close();
    router.push({ pathname: '/user/[id]', params: { id: row.userId, username: row.username, color: row.color } });
  };

  const facts = [`${row.score.toLocaleString()} pts`, label].join(' · ');
  return (
    <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, page]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.box, photo]}>
        {seen ? (
          <Photo
            id={row.entryId!} uri={row.uri} place={place} style={StyleSheet.absoluteFill}
            onLoad={({ source: { width: pw, height: ph } }) => pw > 0 && ph > 0 && setRatio(pw / ph)}
            label={`${row.isMe ? 'your' : `${row.username}'s`} photo for ${label}`}
          />
        ) : (
          <Thumb id={null} uri={null} color={row.color} style={StyleSheet.absoluteFill} />
        )}
      </Animated.View>

      {/* Dark at the top for the bar, and a blurred, darkened fade at the bottom for the words. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, chrome]}>
        <LinearGradient colors={[`${videoChrome.bg}99`, `${videoChrome.bg}00`]} style={[s.top, { height: bar + 40 }]} />
        <LinearGradient {...DARK} style={[s.fade, { top: foot - RISE }]} />
      </Animated.View>

      <Animated.View pointerEvents="box-none" onLayout={(e) => setFoot(e.nativeEvent.layout.y)} style={[s.words, { bottom: tabBar + space.l }, chrome]}>
        <View style={s.head}>
          {row.rank > 0 && <Text variant="displayMedium" accessibilityLabel={`number ${row.rank}`} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.place}>{`#${row.rank}`}</Text>}
          <View style={s.about}>
            <Press onPress={visit} accessibilityLabel={`${row.username}${row.house ? ', house player' : ''}${saidBadges(row.badges)}`} accessibilityHint="Opens their page" style={s.who}>
              <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={28} />
              <Text numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.name}>{row.isMe ? 'You' : row.username}</Text>
              {row.house && <HouseMark color={videoChrome.textMuted} />}
              <Badges ids={row.badges} />
            </Press>
            <Text variant="label" color="textMuted" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{facts.toUpperCase()}</Text>
          </View>
        </View>
        {!!row.line && (
          <View accessible accessibilityLabel={`the judge: ${row.line}`} style={s.line}>
            <Text variant="title" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`“${row.line}”`}</Text>
            <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>THE JUDGE</Text>
          </View>
        )}
        {!seen && row.friendsOnly && <Text color="textMuted" style={s.line}>a face in it, so only their friends see this one.</Text>}
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  scrim: { backgroundColor: videoChrome.bg },
  box: { overflow: 'hidden', backgroundColor: videoChrome.surface },
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bar: { position: 'absolute', left: space.side - 12, right: space.side - 12, height: BAR, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  words: { position: 'absolute', left: space.side, right: space.side, gap: space.s }, // over the photo's foot, above the tab bar
  who: { flexDirection: 'row', alignItems: 'center', gap: space.s, alignSelf: 'flex-start', minHeight: 44 },
  name: { fontWeight: '600', flexShrink: 1 },
  line: { gap: space.s, marginTop: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  place: { flexShrink: 0, transform: [{ translateY: 10 }] }, // Nunito's pull-up leaves the digits ~10 pt high (measured on the phone): this centres them on the name and points
  about: { flex: 1, gap: 2 },
});
