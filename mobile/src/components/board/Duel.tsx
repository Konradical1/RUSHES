// This or that: two photos of the same shot, one over the other. Tap the better one: it steps forward in a ring of
// bulb light while the other steps back, and a moment later the pair slides off for the next. The pick starts on the
// UI thread at the tap; JavaScript hears it after.
import { useEffect, type ComponentProps } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import { GestureDetector, useTapGesture, type TapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Caps } from '@/components/film';
import type { VoteCard } from '@/data/contest';
import { land } from '@/lib/feedback';
import { fonts, motion, radius, space, useTheme } from '@/theme';
import { More, Photo, useArrive, useLook, type Role } from './parts';

const GAP = space.s;
const OR = 44; // the "or" between them
const PICK_MS = 320; // the picked one shows off this long before the pair goes
export const DUEL_MS = PICK_MS + 280; // from the tap until the pair is gone
const OBJECT = motion.object; // on its own: a worklet that reads `motion` copies all of it
const QUICK = { duration: 140, easing: motion.ease };
const FLY = { duration: DUEL_MS - PICK_MS, easing: motion.ease };
const NOW = { duration: 0 };

type Pic = VoteCard['a'];
type Props = {
  card: VoteCard;
  role: Role;
  w: number;
  h: number;
  /** The store's current card is this one: a vote now goes to it. */
  ready: boolean;
  onCast: (card: VoteCard, winner: string, lookMs: number) => void;
  onReport: (card: VoteCard, entryId: string) => void;
};

export function DuelCard({ card, role, w, h, ready, onCast, onReport }: Props) {
  const reduced = useReducedMotion();
  const arrive = useArrive(role);
  const sides: Pic[] = card.b ? [card.a, card.b] : [card.a];
  const look = useLook(role, (card.a.uri ? 1 : 0) | (card.b?.uri ? 2 : 0));
  const press = useSharedValue(-1); // the photo a finger is on
  const pick = useSharedValue(-1); // the photo picked
  const fly = useSharedValue(0); // 0 here, 1 slid off to the left
  const enabled = role === 'front' && ready && !!card.b;
  const out = reduced ? NOW : FLY;
  const half = (h - GAP) / 2;

  useEffect(() => {
    if (role !== 'front') return;
    fly.set(0);
    pick.set(-1);
  }, [role]);

  const send = (i: number) => {
    land();
    onCast(card, sides[i].id, look.look());
  };
  // Two gestures, one per photo, written out in full: an arrow function shared into a worklet is what the React
  // Compiler lifts out of it, and that throws on the UI thread.
  const tapTop = useTapGesture({
    enabled,
    maxDuration: 800,
    onBegin: () => {
      press.set(0);
    },
    onActivate: () => {
      if (pick.get() >= 0) return;
      pick.set(0);
      fly.set(withDelay(PICK_MS, withTiming(1, out)));
      scheduleOnRN(send, 0);
    },
    onFinalize: () => {
      press.set(-1);
    },
  });
  const tapBottom = useTapGesture({
    enabled,
    maxDuration: 800,
    onBegin: () => {
      press.set(1);
    },
    onActivate: () => {
      if (pick.get() >= 0) return;
      pick.set(1);
      fly.set(withDelay(PICK_MS, withTiming(1, out)));
      scheduleOnRN(send, 1);
    },
    onFinalize: () => {
      press.set(-1);
    },
  });
  // VoiceOver's double tap does not reach the gestures.
  const choose = (i: number) => {
    if (!enabled || pick.get() >= 0) return;
    pick.set(i);
    fly.set(withDelay(PICK_MS, withTiming(1, out)));
    send(i);
  };

  const place = useAnimatedStyle(() => {
    const a = arrive.get();
    const f = fly.get();
    return {
      opacity: 1 - 0.5 * f,
      transform: [{ translateX: -f * w * 1.1 }, { translateY: (1 - a) * 22 }, { rotate: `${-4 * f}deg` }, { scale: 0.93 + 0.07 * a }],
    };
  });
  const between = useAnimatedStyle(() => ({ opacity: withTiming(pick.get() >= 0 ? 0 : arrive.get(), QUICK) }));

  return (
    <Animated.View pointerEvents={role === 'front' ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, place]}>
      {sides.map((p, i) => (
        <Side
          key={p.id}
          i={i}
          photo={p}
          top={i * (half + GAP)}
          height={card.b ? half : h}
          gesture={i ? tapBottom : tapTop}
          pick={pick}
          press={press}
          arrive={arrive}
          onDisplay={() => look.displayed(i)}
          onChoose={() => choose(i)}
        />
      ))}
      {card.b && <Or style={[{ top: half + GAP / 2 - OR / 2, left: w / 2 - OR / 2 }, between]} />}
      {role === 'front' &&
        sides.map((p, i) => <More key={p.id} onPress={() => onReport(card, p.id)} style={[s.more, { top: i * (half + GAP) + space.m }]} />)}
    </Animated.View>
  );
}

type SideProps = {
  i: number; photo: Pic; top: number; height: number; gesture: TapGesture;
  pick: SharedValue<number>; press: SharedValue<number>; arrive: SharedValue<number>;
  onDisplay: () => void; onChoose: () => void;
};

/** One of the two: pressed it gives a little; picked it steps up in a ring of light, and the other steps back. */
function Side({ i, photo, top, height, gesture, pick, press, arrive, onDisplay, onChoose }: SideProps) {
  const { colors } = useTheme();
  const look = useAnimatedStyle(() => {
    const p = pick.get();
    const to = p === i ? 1.03 : p >= 0 ? 0.94 : press.get() === i ? 0.97 : 1;
    return { opacity: withTiming(p >= 0 && p !== i ? 0.35 : 1, QUICK), transform: [{ scale: withSpring(to, OBJECT) }] };
  });
  // Waiting behind, both photos sit in the dark.
  const shade = useAnimatedStyle(() => ({ opacity: 0.55 * (1 - arrive.get()) }));
  const picked = useAnimatedStyle(() => ({ opacity: withTiming(pick.get() === i ? 1 : 0, QUICK) }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={i ? 'the bottom photo' : 'the top photo'}
        accessibilityHint="Picks it as the better one"
        onAccessibilityTap={onChoose}
        style={[s.side, { top, height }, look]}
      >
        <Photo id={photo.id} uri={photo.uri} onDisplay={onDisplay} style={s.photo}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }, shade]} />
        </Photo>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, picked]}>
          <View style={[s.ring, { borderColor: colors.bulb, shadowColor: colors.bulb }]} />
          <View style={[s.tag, { backgroundColor: colors.bulb }]}>
            <Caps size={20} color="onAccent" maxFontSizeMultiplier={1}>this one.</Caps>
          </View>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/** The little "or" where the two photos meet. */
function Or({ style }: { style: ComponentProps<typeof Animated.View>['style'] }) {
  const { colors } = useTheme();
  return (
    <Animated.View pointerEvents="none" style={[s.or, { backgroundColor: colors.bg, borderColor: colors.line }, style]}>
      <RNText allowFontScaling={false} style={[s.orText, { color: colors.text }]}>or</RNText>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  side: { position: 'absolute', left: 0, right: 0 },
  photo: { ...StyleSheet.absoluteFill, borderRadius: radius.card },
  ring: {
    ...StyleSheet.absoluteFill, borderRadius: radius.card, borderWidth: 3,
    shadowOpacity: 0.8, shadowRadius: 14, shadowOffset: { width: 0, height: 0 },
  },
  tag: { position: 'absolute', left: space.m, bottom: space.m, borderRadius: radius.pill, paddingHorizontal: space.m, paddingTop: 5, paddingBottom: 7 },
  or: { position: 'absolute', width: OR, height: OR, borderRadius: OR / 2, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  orText: { fontFamily: fonts.display, fontSize: 19, lineHeight: 26 },
  more: { position: 'absolute', right: space.m },
});
