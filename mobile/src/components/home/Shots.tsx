// Home's three shots: the deck of three cards (a thing, a person, a moment), the three pips that say how far you are,
// and the row of friends with a ring in three parts round each. The deck moves as the day's deck of clips did: one
// card in front, its neighbours behind it, smaller and darker, a swipe bringing the next one forward. With today's
// camera roll open (Roll.tsx, `t` at 1) the same three cards stand small in a row across the top, and take clips dropped on them.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { ClipImage } from '@/components/ClipImage';
import { Caps, Shade } from '@/components/film';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Press, Text } from '@/components/ui';
import { Draggable, GAP, type Drag } from './Roll';
import { useStore } from '@/data/store';
import type { RollItem, User } from '@/data/types';
import { land, select, success } from '@/lib/feedback';
import { countBits, hasBit, type Shot } from '@/lib/shots';
import { defaultChannel, DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

// The deck, as the day's deck of clips was: the card in front is CARD of the window wide, a swipe of STEP of the
// window brings the next forward, and the two swing apart by SWING of that swipe on the way.
const CARD = 0.72;
const STEP = 0.62;
const SWING = 0.22;
const SIDE_SCALE = 0.84;
const SIDE_DIM = 0.4;
const KINDS = ['a thing', 'a person', 'a moment'];
const OBJECT = motion.object; // on its own: a worklet that reads `motion` copies all of it

/** The row the cards make when the camera roll is open: each card's width and height there, and how much smaller that is. */
export const rowOf = (width: number, h: number) => {
  const w = (width - 2 * space.side - 2 * GAP) / 3;
  const k = w / Math.round(width * CARD);
  return { w, h: h * k, k };
};

/** "something red" as the big words: ['something', 'red.']. */
const bigWords = (words: string) => `${words}.`.split(' ');
/** The words as big as the card allows: short shots shout, long ones still fit in four lines or so. */
const wordSize = (w: number, words: string, fontScale: number) =>
  Math.min(w * 0.17, Math.max(22, (w * 1.55) / Math.sqrt(words.length + 4))) / Math.min(fontScale, DISPLAY_MAX_SCALE);

type DeckProps = {
  h: number;
  shots: Shot[];
  clips: (RollItem | null)[];
  /** How many friends have each shot. */
  got: (i: number) => number;
  friends: number;
  awake: boolean;
  front: number;
  onFront: (i: number) => void;
  /** A tap on the card in front, or on any card while the camera roll is open. */
  onOpen: (i: number) => void;
  /** 0 the deck, 1 the row over the camera roll. */
  t: SharedValue<number>;
  open: boolean;
  /** The shot the next tapped clip fills, while open. */
  picking: number | null;
  drag: Drag;
};

/** The three shots as a deck. Opens on the first you have not got. */
export function ShotDeck({ h, shots, clips, got, friends, awake, front, onFront, onOpen, t, open, picking, drag }: DeckProps) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const deck = useRef<ScrollViewInstance>(null);
  const card = Math.round(width * CARD);
  const row = rowOf(width, h);
  const step = Math.round(width * STEP);
  const rest = width / 2 - space.m - (card * SIDE_SCALE) / 2;
  const first = useMemo(() => Math.max(0, clips.findIndex((c) => !c)), []); // once: a new value would move the row mid-swipe
  const x = useSharedValue(first * step);
  const seen = useSharedValue(first);
  const swiping = useSharedValue(false);
  useEffect(() => onFront(first), []);

  const show = useCallback((i: number) => {
    swiping.set(false);
    deck.current?.scrollTo({ x: Math.max(0, Math.min(i, 2)) * step, animated: !reduced });
  }, [step, reduced]);

  // A shot you just got: the deck says so, then moves on to the next one you have not.
  const had = useRef(clips.map((c) => !!c));
  useEffect(() => {
    const now = clips.map((c) => !!c);
    const won = now.findIndex((n, i) => n && !had.current[i]);
    had.current = now;
    if (won < 0) return;
    if (now.every(Boolean)) success();
    else land();
    const next = now.findIndex((n) => !n);
    if (next >= 0 && awake) setTimeout(() => show(next), 700);
  }, [clips.map((c) => c?.id ?? '').join()]);

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      swiping.set(true);
    },
    onMomentumEnd: () => {
      swiping.set(false);
    },
    onScroll: (e) => {
      x.set(e.contentOffset.x);
      const i = Math.max(0, Math.min(Math.round(e.contentOffset.x / step), 2));
      if (i === seen.get()) return;
      seen.set(i);
      scheduleOnRN(onFront, i);
      if (swiping.get()) scheduleOnRN(select);
    },
  });
  const pick = useCallback((i: number) => {
    if (open || i === seen.get()) return onOpen(i);
    select();
    show(i);
  }, [show, onOpen, open]);

  const done = clips.filter(Boolean).length;
  return (
    <View style={[s.deck, { height: h }]}>
      {/* One element for VoiceOver: swipe up or down for the next or the last shot, double tap to choose its clip. */}
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Today's three shots. ${done} of 3 done.`}
        accessibilityValue={{ text: `${front + 1} of 3: ${shots[front]?.words}, ${clips[front] ? 'done' : 'not yet'}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'activate' ? onOpen(front) : show(front + (e.nativeEvent.actionName === 'increment' ? 1 : -1)))}
        style={StyleSheet.absoluteFill}
      >
        <Animated.ScrollView
          ref={deck}
          horizontal
          contentOffset={{ x: first * step, y: 0 }}
          snapToInterval={step}
          disableIntervalMomentum
          decelerationRate="fast"
          scrollEnabled={!open}
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          style={s.row}
          contentContainerStyle={{ paddingHorizontal: (width - step) / 2 }}
        >
          {shots.map((sh, i) => (
            <ShotCard
              key={i} index={i} shot={sh} clip={clips[i]} got={got(i)} friends={friends} x={x} step={step} rest={rest} w={card} h={h}
              playing={awake && !open && i === front} loaded={!reduced && Math.abs(i - front) <= 1} onPick={pick}
              width={width} t={t} k={row.k} target={space.side + row.w / 2 + i * (row.w + GAP)} open={open} picked={open && picking === i} drag={drag}
            />
          ))}
        </Animated.ScrollView>
      </View>
    </View>
  );
}

type CardProps = {
  index: number; shot: Shot; clip: RollItem | null; got: number; friends: number; x: SharedValue<number>; step: number; rest: number; w: number; h: number;
  playing: boolean; loaded: boolean; onPick: (i: number) => void;
  /** The window's width; the roll's `t`; the card's scale and centre in the row; and the roll's own state. */
  width: number; t: SharedValue<number>; k: number; target: number; open: boolean; picked: boolean; drag: Drag;
};

/**
 * One shot. Not got: its words as big as the card takes, and how many friends have it. Got: your clip fills the card
 * (a video plays without sound in front) and the words are printed along its bottom.
 */
const ShotCard = memo(function ShotCard({ index, shot, clip, got, friends, x, step, rest, w, h, playing, loaded, onPick, width, t, k, target, open, picked, drag }: CardProps) {
  const place = useAnimatedStyle(() => {
    const p = index - x.get() / step;
    const d = Math.abs(p);
    const out = d < 1 ? rest * d + SWING * step * Math.sin(Math.PI * d) : rest;
    // In the deck, then (by t) in the row: untransformed, the card's centre is at width / 2 + p * step.
    const tt = t.get();
    const deckX = Math.sign(p) * out - p * step;
    const deckScale = interpolate(d, [0, 1, 2], [1, SIDE_SCALE, SIDE_SCALE * 0.9], Extrapolation.CLAMP);
    return {
      zIndex: d < 0.5 ? 2 : d < 1.5 ? 1 : 0,
      transform: [
        { translateX: deckX + (target - width / 2 - p * step - deckX) * tt },
        { translateY: (-(h * (1 - k)) / 2) * tt }, // up to the top of the deck's place
        { scale: deckScale + (k - deckScale) * tt },
      ],
    };
  });
  const dim = useAnimatedStyle(() => ({ opacity: (1 - t.get()) * interpolate(Math.abs(index - x.get() / step), [0, 1], [0, SIDE_DIM], Extrapolation.CLAMP) }));
  // A clip carried over this shot: the card swells a little and lights.
  const hover = useDerivedValue(() => withTiming(drag.over.get() === index ? 1 : 0, { duration: 120 }));
  const lit = useAnimatedStyle(() => ({ opacity: Math.max(hover.get(), picked ? 1 : 0) }));
  // The clip lands in the card as an object does: up from a little small, with one overshoot.
  const reduced = useReducedMotion();
  const landed = useSharedValue(1);
  const id = clip?.id;
  const was = useRef(id);
  useEffect(() => {
    if (id && id !== was.current && !reduced) {
      landed.set(0.86);
      landed.set(withSpring(1, OBJECT));
    }
    was.current = id;
  }, [id]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: landed.get() * (1 + 0.06 * hover.get()) }] }));
  const body = (
      <Pressable onPress={() => onPick(index)} style={[s.lift, { width: w, height: h, marginHorizontal: (step - w) / 2 }]}>
        <Animated.View style={[s.card, pop]}>
          <OnVideo>
            {clip ? <Got shot={shot} clip={clip} w={w} playing={playing} loaded={loaded} /> : <Wanted index={index} shot={shot} got={got} friends={friends} w={w} t={t} />}
          </OnVideo>
          <Animated.View pointerEvents="none" style={[s.dim, dim]} />
          <View pointerEvents="none" style={s.edge} />
          <Animated.View pointerEvents="none" style={[s.lit, lit]} />
        </Animated.View>
      </Pressable>
  );
  return (
    <Animated.View style={[{ width: step, height: h }, place]}>
      {/* With the roll open, the clip in a shot can be picked up out of it. */}
      {clip ? <Draggable held={{ item: clip, from: index }} drag={drag} enabled={open}>{body}</Draggable> : body}
    </Animated.View>
  );
});

function Wanted({ index, shot, got, friends, w, t }: { index: number; shot: Shot; got: number; friends: number; w: number; t: SharedValue<number> }) {
  const { fontScale } = useWindowDimensions();
  const line = got ? `${got} ${got === 1 ? 'friend has' : 'friends have'} this` : friends ? 'be the first' : 'tap to pick a clip';
  // The small print is too small to read in the row: it goes as the card shrinks.
  const fine = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, t.get() * 2) }));
  return (
    <View style={s.wanted}>
      <Animated.View style={fine}>
        <Caps size={16} color="textMuted" maxFontSizeMultiplier={1}>{`${index + 1} of 3 · ${KINDS[index]}`}</Caps>
      </Animated.View>
      <View style={s.wantedWords}>
        <BigWords words={bigWords(shot.words)} size={wordSize(w - 2 * space.l, shot.words, fontScale)} />
        <Animated.View style={fine}>
          <Caps size={16} color={got ? 'bulb' : 'textMuted'} maxFontSizeMultiplier={1}>{line}</Caps>
        </Animated.View>
      </View>
    </View>
  );
}

function Got({ shot, clip, w, playing, loaded }: { shot: Shot; clip: RollItem; w: number; playing: boolean; loaded: boolean }) {
  const { fontScale } = useWindowDimensions();
  return (
    <>
      <ClipImage item={clip} style={StyleSheet.absoluteFill} />
      {loaded && clip.kind === 'video' && <Playing uri={clip.uri} active={playing} />}
      <Shade height="46%" />
      <View pointerEvents="none" style={s.printed}>
        <View style={s.gotRow}>
          <SymbolView name="checkmark.circle.fill" size={18} tintColor={videoChrome.accent} />
          <Caps size={16} color="accent" maxFontSizeMultiplier={1}>got it</Caps>
        </View>
        <BigWords words={bigWords(shot.words)} size={Math.min(30, wordSize(w - 2 * space.l, shot.words, fontScale) * 0.62)} />
      </View>
    </>
  );
}

/** A card's video, looping without sound while `active`. Its first frame holds until it plays, and if it can't. */
function Playing({ uri, active }: { uri: string; active: boolean }) {
  const frame = useFirstFrame(uri);
  return <ReelVideo source={uri} poster={frame ?? undefined} active={active} failed={null} />;
}

// ---------- pips ----------

const PIP = 10;

/** Three dots: orange for a shot you have, an outline for one you have not; the one in front stands a little bigger. */
export function Pips({ bits, front }: { bits: number; front: number }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`${countBits(bits)} of 3 shots`} style={s.pips}>
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={[
            s.pip,
            hasBit(bits, i) ? { backgroundColor: colors.accent, borderColor: colors.accent } : { borderColor: colors.textMuted },
            i === front && s.pipFront,
          ]}
        />
      ))}
    </View>
  );
}

// ---------- friends ----------

const FACE = 40;
const RING = 3;
const RING_GAP = 3;
const RINGED = FACE + 2 * (RING + RING_GAP);
const ARC_GAP = 7; // pt of ring left open between two parts

/** A ring in three parts round a face: one part lit for each of today's shots they have. */
function Ringed({ user, bits }: { user: Pick<User, 'id' | 'username' | 'color'>; bits: number }) {
  const { colors } = useTheme();
  const r = (RINGED - RING) / 2;
  const c = 2 * Math.PI * r;
  const part = c / 3;
  return (
    <View style={s.ringed}>
      <Svg width={RINGED} height={RINGED} style={s.ringSvg}>
        {[0, 1, 2].map((i) => (
          <Circle
            key={i} cx={RINGED / 2} cy={RINGED / 2} r={r} fill="none" strokeWidth={RING} strokeLinecap="round"
            stroke={hasBit(bits, i) ? colors.accent : colors.textMuted} strokeOpacity={hasBit(bits, i) ? 1 : 0.35}
            strokeDasharray={[part - ARC_GAP, c - part + ARC_GAP]}
            strokeDashoffset={-(i * part + ARC_GAP / 2)}
          />
        ))}
      </Svg>
      <Avatar user={user} size={FACE} />
    </View>
  );
}

/**
 * You and your friends, each in their ring, most shots first, scrolling sideways; a plus at the end goes to Friends to
 * add more. A face opens that person. `below`: friends' reels are a swipe up from here.
 */
export function FriendRings({ height, bits, below }: { height: number; bits: number; below: boolean }) {
  const { colors } = useTheme();
  const { me, user, friends, loaded } = useStore();
  const you = user(me.id) ?? { id: me.id, username: me.username, color: defaultChannel };
  const sorted = useMemo(() => [...friends].sort((a, b) => countBits(b.shotsToday) - countBits(a.shotsToday)), [friends]);
  const all3 = sorted.filter((f) => f.shotsToday === 7).length;
  const line = !friends.length ? 'add friends to see their three.' : all3 ? `${all3} ${all3 === 1 ? 'friend has' : 'friends have'} all three.` : 'nobody has all three yet.';
  // Until your friends have arrived, no row: "add friends" would be said to people who have them.
  if (!loaded) return <View style={[s.cast, { height }]} />;
  return (
    <View style={[s.cast, { height }]}>
      <View style={s.castTop}>
        <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.grow}>
          {line}
        </Text>
        {below && <Caps size={15} color="textMuted" maxFontSizeMultiplier={1}>reels below</Caps>}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} alwaysBounceHorizontal={false} style={s.faces} contentContainerStyle={s.facesIn}>
        <Press onPress={() => router.navigate('/profile')} accessibilityLabel={`You, ${countBits(bits)} of 3 shots`} style={s.faceHit}>
          <Ringed user={you} bits={bits} />
        </Press>
        {sorted.map((f) => (
          <Press
            key={f.id}
            onPress={() => router.navigate({ pathname: '/user/[id]', params: { id: f.id } })}
            accessibilityLabel={`${f.username}, ${countBits(f.shotsToday)} of 3 shots`}
            style={s.faceHit}
          >
            <Ringed user={f} bits={f.shotsToday} />
          </Press>
        ))}
        <Press onPress={() => router.navigate('/friends')} accessibilityLabel="Add friends" style={s.faceHit}>
          <View style={[s.plus, { borderColor: colors.textMuted }]}>
            <SymbolView name="plus" size={20} weight="semibold" tintColor={colors.textMuted} />
          </View>
        </Press>
      </ScrollView>
    </View>
  );
}

/** How tall the friends row is: its line of words and the ringed faces. */
export const castHeight = (scale: number) => Math.ceil(20 * scale) + space.s + RINGED;

const s = StyleSheet.create({
  grow: { flex: 1 },
  // A row of cards as wide as the screen, out past the page's margins.
  deck: { marginTop: space.xs, marginHorizontal: -space.side },
  row: { overflow: 'visible' }, // a card's shadow falls below the row
  lift: {
    borderRadius: radius.card, backgroundColor: videoChrome.surface,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 },
  },
  card: { flex: 1, borderRadius: radius.card, overflow: 'hidden', backgroundColor: videoChrome.surface },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  lit: { ...StyleSheet.absoluteFill, borderRadius: radius.card, borderWidth: 8, borderColor: videoChrome.accent, backgroundColor: 'rgba(255,106,19,0.18)' },
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(246,239,228,0.32)' },
  wanted: { flex: 1, padding: space.l, justifyContent: 'space-between' },
  wantedWords: { gap: space.m },
  printed: { position: 'absolute', left: space.l, right: space.l, bottom: space.l, gap: space.xs },
  gotRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  pips: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 },
  pip: { width: PIP, height: PIP, borderRadius: PIP / 2, borderWidth: 2 },
  pipFront: { transform: [{ scale: 1.35 }] },
  cast: { marginTop: space.l, gap: space.s },
  castTop: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  faces: { marginHorizontal: -space.side, flexGrow: 0 },
  facesIn: { paddingHorizontal: space.side - RING_GAP, gap: space.s },
  faceHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  ringed: { width: RINGED, height: RINGED, alignItems: 'center', justifyContent: 'center' },
  ringSvg: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  plus: { width: FACE, height: FACE, borderRadius: FACE / 2, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', margin: RING + RING_GAP },
});
