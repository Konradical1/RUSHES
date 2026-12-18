import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';

import { Caps } from '@/components/film';
import { SymbolView } from '@/components/Symbol';
import { Button, Press, Text } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Reel } from '@/data/types';
import { stamp } from '@/lib/feedback';
import { uploadOf, watchUploads } from '@/lib/local';
import { FIXED_MAX_SCALE, motion, radius, space, videoChrome } from '@/theme';

// The post moment, the same on Home, on a reel opened full screen and on the first reel in onboarding. Post squeezes
// into the orange dot, the dot flies up in a small arc to where the stamp goes, and the stamp lands there (from a
// little large, one small overshoot) with a burst of orange dots, the stamp sound and a success haptic; then the line
// "posted. your friends can see it." (ALONE_LINE with no friends yet) takes the button's place. About a second, and
// nothing in it holds a tap up.
// With Reduce Motion there is no flight and no burst: the stamp fades in.
// A reel made on the phone goes up first: the button counts it up, and the moment plays once it all went. If it didn't,
// Post is there again and the store says why. The first time, a line says what posting sends.

const BUTTON = 56;
const FLY_MS = 460;
const BURST_MS = 520;
const STAMP_FROM = 1.35;
const ARC = 60; // how far the dot's path bows up off the straight line, pt
const DOT_END = 0.22; // the dot arrives at 56 x 0.22, about the size of the full stop in the stamp's corner
const LAND = motion.object;
// Gathers, travels, arrives softly. A module constant: worklets copy what they read.
const FLY_EASE = Easing.bezier(0.45, 0, 0.2, 1);
const SPARKS = 8;
export const POSTED_LINE = 'posted. your friends can see it.';
const ALONE_LINE = 'posted. only you can see it until you add friends.';
const TOLD = 'rushes.postTold.v1'; // what posting a reel made on the phone sends was said once

type Rect = { x: number; y: number; width: number; height: number } | undefined;
const centre = (r: NonNullable<Rect>) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

export type Post = ReturnType<typeof usePost>;

/**
 * Posting `reel` (yours), shared by its button and its stamp: hand the result to <PostButton> and <PostStamp>.
 * `offer`: there is something to show (not posted yet, or posted here, this visit); a reel posted long ago is false.
 */
export function usePost(reel: Reel) {
  const { postReel, friends, loaded } = useStore();
  const reduced = useReducedMotion();
  const posted = reel.postedAt !== null;
  const alone = loaded && !friends.length; // posted, nobody sees it yet
  const [flying, setFlying] = useState(false);
  const [sending, setSending] = useState(false); // a reel made on the phone, going up
  const busy = useRef(false); // set at the tap, before anything is awaited: a second quick tap does nothing
  const sent = useSyncExternalStore(watchUploads, () => uploadOf(reel.id)); // how much of it, 0 to 1
  const [fresh, setFresh] = useState(false); // posted from here, this visit
  const from = useRef<ComponentRef<typeof View>>(null);
  const to = useRef<ComponentRef<typeof View>>(null);
  const trip = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fly = useSharedValue(0); // 0 to 1: the dot's trip; 0 at rest
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const land = useSharedValue(posted ? 1 : 0); // the stamp: 0 not there, 1 settled
  const burst = useSharedValue(1); // 0 to 1: the dots around the stamp; 1 is over

  useEffect(() => () => clearTimeout(trip.current), []);
  useEffect(() => {
    if (!posted) {
      // Refused: the store put it back and says why. Post is there again.
      clearTimeout(trip.current);
      trip.current = undefined;
      setFlying(false);
      fly.set(0);
      land.set(0);
    } else if (!trip.current && !fresh) land.set(1); // posted somewhere else (another screen): the stamp is simply there
  }, [posted]);

  const arrive = () => {
    trip.current = undefined;
    setFlying(false);
    stamp();
    AccessibilityInfo.announceForAccessibility(alone ? 'Posted. Only you can see it until you add friends.' : 'Posted. Your friends can see it.');
    land.set(0);
    if (reduced) return land.set(withTiming(1, { duration: motion.swapMs }));
    land.set(withSpring(1, LAND));
    burst.set(0);
    burst.set(withTiming(1, { duration: BURST_MS, easing: motion.ease }));
  };

  const post = () => {
    // sent: this reel is going up from another screen.
    if (posted || trip.current || sending || busy.current || sent !== null) return;
    if (reel.local) return void upload();
    postReel(reel.id); // shows at once; the store puts it back and says why if the server refuses
    launch();
  };

  // Not returned to the button: its own spinner would stand in for the count.
  const upload = async () => {
    busy.current = true;
    try {
      if (!(await AsyncStorage.getItem(TOLD).catch(() => '1'))) {
        const go = await new Promise<boolean>((resolve) =>
          Alert.alert('Post this reel?', 'Posting sends the finished reel to our server so your friends can watch it.', [
            { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Post', onPress: () => resolve(true) },
          ], { onDismiss: () => resolve(false) }),
        );
        if (!go) return;
        AsyncStorage.setItem(TOLD, '1').catch(() => {});
      }
      setSending(true);
      await postReel(reel.id, launch); // the moment plays once it all went, as it shows as posted
      setSending(false);
    } finally {
      busy.current = false;
    }
  };

  const launch = () => {
    setFresh(true);
    const a: Rect = from.current?.getBoundingClientRect();
    const b: Rect = to.current?.getBoundingClientRect();
    if (reduced || !a || !b) return arrive();
    const p = centre(a);
    const q = centre(b);
    dx.set(q.x - p.x);
    dy.set(q.y - p.y);
    fly.set(0);
    fly.set(withTiming(1, { duration: FLY_MS, easing: FLY_EASE }));
    setFlying(true);
    trip.current = setTimeout(arrive, FLY_MS);
  };

  const progress = sending ? (sent === null ? 'Posting' : `Posting ${Math.round(sent * 100)}%`) : null;
  return { posted, alone, done: posted && !flying, fresh, offer: !posted || fresh, flying, post, progress, from, to, fly, dx, dy, land, burst, reduced };
}

type ButtonProps = {
  p: Post;
  ended?: boolean; // the reel has played through once: the button's ring pulses a few times
  line?: string; // instead of POSTED_LINE (ALONE_LINE)
  lineStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode; // after the line, once posted
};

/** The orange Post button, or once posted the line that says so. The button is what squeezes into the flying dot. */
export function PostButton({ p, ended, line = p.alone ? ALONE_LINE : POSTED_LINE, lineStyle, style, children }: ButtonProps) {
  const { fly, dx, dy, reduced } = p;
  const pill = useAnimatedStyle(() => {
    const k = Math.min(1, fly.get() * 5);
    return { opacity: 1 - k, transform: [{ scaleX: 1 - 0.75 * k }, { scaleY: 1 - 0.1 * k }] };
  });
  const dot = useAnimatedStyle(() => {
    const t = fly.get();
    return {
      opacity: t > 0 && t < 1 ? 1 : 0,
      transform: [
        { translateX: dx.get() * t },
        { translateY: dy.get() * t - ARC * Math.sin(Math.PI * t) },
        { scale: 1 - (1 - DOT_END) * t },
      ],
    };
  });

  if (p.done) {
    return (
      <Animated.View entering={p.fresh ? FadeIn.duration(motion.screenMs) : undefined} style={[s.posted, style]}>
        <Text variant="subhead" style={[s.line, lineStyle]} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{line}</Text>
        {children}
      </Animated.View>
    );
  }
  return (
    <View ref={p.from} style={style}>
      {ended && !reduced && !p.flying && <Animated.View pointerEvents="none" style={[s.ring, pulse]} />}
      <Animated.View style={pill}>
        <Button title={p.progress ?? 'Post'} onPress={p.post} accessibilityHint="Shows it to your friends" />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[s.dot, dot]} />
    </View>
  );
}

/** After "only you can see it": the way to Friends, as PostButton's children. */
export function AddFriends() {
  return (
    <Press onPress={() => router.navigate('/friends')} accessibilityLabel="Add friends" accessibilityHint="Opens Friends" style={s.hit}>
      <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={videoChrome.text} />
    </Press>
  );
}

// CSS, because nothing drives it: a ring eases out from the button and fades, three times, then stays still.
const pulse = {
  animationName: { from: { opacity: 0.7, transform: [{ scaleX: 1 }, { scaleY: 1 }] }, to: { opacity: 0, transform: [{ scaleX: 1.06 }, { scaleY: 1.3 }] } },
  animationDuration: 1400,
  animationTimingFunction: 'ease-out',
  animationIterationCount: 3,
  animationDelay: 200,
} as const;

/**
 * The stamp, where `style` puts it (absolute, over the reel). Always there and see-through until posted, so the dot
 * knows where to fly; a reel already posted when this mounts has it settled, with no landing.
 */
export function PostStamp({ p, style }: { p: Post; style?: StyleProp<ViewStyle> }) {
  const { land, burst, reduced } = p;
  const look = useAnimatedStyle(() => {
    const v = land.get();
    return { opacity: Math.min(1, v * 3), transform: [{ scale: reduced ? 1 : STAMP_FROM + (1 - STAMP_FROM) * v }] };
  });
  return (
    <View
      ref={p.to}
      pointerEvents="none"
      style={[style, !reduced && s.tilt]}
      accessible={p.done}
      accessibilityElementsHidden={!p.done}
      accessibilityLabel="Posted"
    >
      <Animated.View style={[s.stamp, look]}>
        <Caps size={44} color="accent">Posted</Caps>
      </Animated.View>
      {!reduced && Array.from({ length: SPARKS }, (_, i) => <Spark key={i} i={i} burst={burst} />)}
    </View>
  );
}

/** One of the dots the stamp throws off as it lands: out from its middle, shrinking as it fades. */
function Spark({ i, burst }: { i: number; burst: SharedValue<number> }) {
  const a = (i / SPARKS) * 2 * Math.PI + 0.35;
  const size = i % 2 ? 7 : 10;
  const far = i % 2 ? 88 : 104;
  const cx = Math.cos(a);
  const cy = Math.sin(a) * 0.7; // the stamp is wider than tall: the burst is too
  const look = useAnimatedStyle(() => {
    const b = burst.get();
    const d = 36 + far * b;
    return {
      opacity: b < 1 ? 1 - b * b : 0,
      transform: [{ translateX: cx * d }, { translateY: cy * d }, { scale: 1 - 0.6 * b }],
    };
  });
  return <Animated.View style={[s.spark, { width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, borderRadius: size / 2 }, look]} />;
}

const s = StyleSheet.create({
  posted: { minHeight: BUTTON, flexDirection: 'row', alignItems: 'center', gap: space.s },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  line: { flexShrink: 1, color: `${videoChrome.text}CC` },
  ring: { ...StyleSheet.absoluteFill, borderRadius: radius.pill, borderWidth: 2, borderColor: videoChrome.accent },
  dot: {
    position: 'absolute', left: '50%', top: '50%', width: BUTTON, height: BUTTON, marginLeft: -BUTTON / 2, marginTop: -BUTTON / 2,
    borderRadius: BUTTON / 2, backgroundColor: videoChrome.accent,
  },
  tilt: { transform: [{ rotate: '-8deg' }] },
  stamp: { borderWidth: 3, borderColor: videoChrome.accent, borderRadius: radius.poster, paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.m },
  spark: { position: 'absolute', left: '50%', top: '50%', backgroundColor: videoChrome.accent },
});
