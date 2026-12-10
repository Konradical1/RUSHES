// A board photo, large, over the Board tab rather than a screen of its own: it grows out of the thumbnail that was
// tapped, with whose it is, where it stands and the judge's line under it. Drag it down (or tap around it) and it
// shrinks back into its place. Report and Block sit behind the "…".
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { reportPhoto } from '@/components/home/moderation';
import { Avatar, Button, Press, Text } from '@/components/ui';
import { codeWords, useContest, type BoardRow } from '@/data/contest';
import { useStore } from '@/data/store';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, videoChrome } from '@/theme';
import { ordinal } from './maths';
import { HouseMark, Thumb } from './parts';

/** A box in window points. */
export type Rect = { x: number; y: number; w: number; h: number };
/** The photo to show, what it is for ("a thing: something round"), and the thumbnail it grows out of. */
export type Opened = { row: BoardRow; label: string; from: Rect | null };

const OPEN = { duration: 360, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const CLOSE_MS = 280;
const CLOSE = { duration: CLOSE_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const SNAP = motion.snap; // on its own: a worklet that reads `motion` copies all of it
const DISMISS = 110; // dragged this far down, or flicked, it closes
const FLICK = 900;
const BAR = 52; // the top bar under the status bar

/** Mounted when a photo opens; grows itself in, and calls `onClosed` once it has shrunk back (`changed`: reported or blocked). */
export function Viewer({ opened, onClosed }: { opened: Opened; onClosed: (changed: boolean) => void }) {
  const { row, label, from } = opened;
  const { width, height } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { block } = useStore();
  const { unlocked, open: contestOpen } = useContest();
  const [aspect, setAspect] = useState(4 / 5);
  const t = useSharedValue(0); // 0 the thumbnail, 1 open
  const drag = useSharedValue(0);
  const shut = useRef(false);
  const changed = useRef(false);
  const seen = !!row.entryId && !!row.uri;

  // As wide as the screen allows and no taller than 56% of it, so the words fit under it.
  const w = Math.min(width - 2 * space.side, height * 0.56 * aspect);
  const h = w / aspect;
  const box = { x: (width - w) / 2, y: safe.top + BAR, w, h };
  // From the open box to the thumbnail: the move and the scale. Kept between renders, as the styles read it.
  const g = useMemo(
    () => (from
      ? { dx: from.x + from.w / 2 - (box.x + w / 2), dy: from.y + from.h / 2 - (box.y + h / 2), k: from.w / w, fade: false }
      : { dx: 0, dy: 40, k: 0.92, fade: true }),
    [from, box.x, box.y, w, h],
  );

  useEffect(() => {
    t.set(reduced ? 1 : withTiming(1, OPEN));
  }, []);

  const close = () => {
    if (shut.current) return;
    shut.current = true;
    t.set(reduced ? 0 : withTiming(0, CLOSE));
    drag.set(reduced ? 0 : withTiming(0, CLOSE));
    setTimeout(() => onClosed(changed.current), reduced ? 0 : CLOSE_MS);
  };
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
  const visit = () => {
    close();
    router.push({ pathname: '/user/[id]', params: { id: row.userId, username: row.username, color: row.color } });
  };
  const enter = () => {
    close();
    router.navigate('/');
  };

  const pan = usePanGesture({
    activeOffsetY: 12,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      drag.set(e.translationY > 0 ? e.translationY : e.translationY * 0.2);
    },
    onDeactivate: (e) => {
      if (!e.canceled && (e.translationY > DISMISS || e.velocityY > FLICK)) scheduleOnRN(close);
      else drag.set(withSpring(0, { ...SNAP, velocity: e.velocityY }));
    },
  });

  const scrim = useAnimatedStyle(() => ({ opacity: t.get() * (1 - Math.min(0.6, Math.max(0, drag.get()) / 500)) }));
  const photo = useAnimatedStyle(() => {
    const k = 1 - t.get();
    const pull = 1 - Math.min(0.15, Math.max(0, drag.get()) / 1500);
    return {
      opacity: g.fade ? t.get() : 1,
      transform: [{ translateX: g.dx * k }, { translateY: g.dy * k + drag.get() }, { scale: (1 + (g.k - 1) * k) * pull }],
    };
  });
  const chrome = useAnimatedStyle(() => ({
    opacity: Math.max(0, 2 * t.get() - 1) * (1 - Math.min(1, Math.max(0, drag.get()) / 160)),
  }));

  const facts = [ordinal(row.rank), `${row.score.toLocaleString()} pts`, label].join(' · ');
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={close}>
      <OnVideo>
        <GestureDetector gesture={pan}>
          <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrim]}>
              <Pressable accessible={false} onPress={close} style={StyleSheet.absoluteFill} />
            </Animated.View>

            <Animated.View pointerEvents="none" style={[s.box, { left: box.x, top: box.y, width: w, height: h }, photo]}>
              {seen ? (
                <Image
                  source={{ uri: row.uri!, cacheKey: `entry-${row.entryId}` }}
                  contentFit="cover"
                  onLoad={(e) => e.source.width && e.source.height && setAspect(e.source.width / e.source.height)}
                  accessibilityLabel={`${row.isMe ? 'your' : `${row.username}'s`} photo for ${label}`}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                <Thumb id={null} uri={null} color={row.color} style={StyleSheet.absoluteFill} />
              )}
            </Animated.View>

            <Animated.View pointerEvents="box-none" style={[s.bar, { top: safe.top }, chrome]}>
              <Press onPress={close} accessibilityLabel="Close" style={s.hit}>
                <SymbolView name="xmark" size={20} weight="bold" tintColor={videoChrome.text} />
              </Press>
              {seen && !row.isMe && (
                <Press onPress={more} accessibilityLabel="Report or block" style={s.hit}>
                  <SymbolView name="ellipsis" size={20} weight="bold" tintColor={videoChrome.text} />
                </Press>
              )}
            </Animated.View>

            <Animated.View pointerEvents="box-none" style={[s.words, { top: box.y + h + space.l }, chrome]}>
              <Press onPress={visit} accessibilityLabel={`${row.username}${row.house ? ', house player' : ''}`} accessibilityHint="Opens their page" style={s.who}>
                <Avatar user={{ id: row.userId, username: row.username, color: row.color }} size={28} />
                <Text numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.name}>{row.isMe ? 'You' : row.username}</Text>
                {row.house && <HouseMark color={videoChrome.textMuted} />}
              </Press>
              <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{facts.toUpperCase()}</Text>
              {!!row.line && (
                <View accessible accessibilityLabel={`the judge: ${row.line}`} style={s.line}>
                  <Text variant="title" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`“${row.line}”`}</Text>
                  <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>THE JUDGE</Text>
                </View>
              )}
              {!seen && !unlocked && contestOpen && (
                <View style={s.line}>
                  <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>photos unlock when you enter one.</Text>
                  <Button title="Enter a photo" onPress={enter} />
                </View>
              )}
              {!seen && !unlocked && !contestOpen && <Text color="textMuted" style={s.line}>{codeWords('closed')}</Text>}
            </Animated.View>
          </View>
        </GestureDetector>
      </OnVideo>
    </View>
  );
}

const s = StyleSheet.create({
  scrim: { backgroundColor: videoChrome.bg },
  box: { position: 'absolute', borderRadius: radius.card, overflow: 'hidden', backgroundColor: videoChrome.surface },
  bar: { position: 'absolute', left: space.side - 12, right: space.side - 12, height: BAR, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  words: { position: 'absolute', left: space.side, right: space.side, gap: space.s },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.s, alignSelf: 'flex-start', minHeight: 44 },
  name: { fontWeight: '600', flexShrink: 1 },
  line: { gap: space.s, marginTop: space.m },
});
