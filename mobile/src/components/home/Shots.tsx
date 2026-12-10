// Home's three shots, the day's photo contest: the deck of three cards (a thing, a place, a moment), the three pips
// that say how many you have in, and the row of friends with a ring in three parts round each (a part lit for each
// shot they entered). A card is the shot's words until a photo is in for it; then the photo, its score counting up,
// the judge's line and Swap. The deck moves as the day's deck of clips did: one card in front, its neighbours behind
// it, smaller and darker, a swipe bringing the next one forward. With today's camera roll open (Roll.tsx, `t` at 1)
// the same three cards stand small in a row across the top, and take clips dropped on them.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Caps, Shade } from '@/components/film';
import { Avatar, BigWords, Button, Press, Text } from '@/components/ui';
import { GAP, type Drag } from './Roll';
import { FINAL, type Entered } from './still';
import { codeWords, KINDS, refusedWords, type Entry } from '@/data/contest';
import { useStore } from '@/data/store';
import type { User } from '@/data/types';
import { fail, land, select, success } from '@/lib/feedback';
import { countAt, phase, type Phase } from '@/lib/frames';
import { countBits, hasBit } from '@/lib/shots';
import { defaultChannel, DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

// The deck, as the day's deck of clips was: the card in front is CARD of the window wide, a swipe of STEP of the
// window brings the next forward, and the two swing apart by SWING of that swipe on the way.
const CARD = 0.72;
const STEP = 0.62;
const SWING = 0.22;
const SIDE_SCALE = 0.84;
const SIDE_DIM = 0.4;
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

/** What a card's buttons ask for: pick a new photo for it, send the failed one again, or leave the failed one be. */
export type CardAct = 'swap' | 'retry' | 'drop';

type DeckProps = {
  h: number;
  words: readonly string[];
  cards: Entered[];
  /** How many friends have entered each shot. */
  got: (i: number) => number;
  friends: number;
  awake: boolean;
  /** Entries are taken (before 9 pm New York): Swap shows, an empty card asks for a photo. */
  live: boolean;
  front: number;
  onFront: (i: number) => void;
  /** A tap on the card in front, or on any card while the camera roll is open. */
  onOpen: (i: number) => void;
  onAct: (i: number, act: CardAct) => void;
  /** 0 the deck, 1 the row over the camera roll. */
  t: SharedValue<number>;
  open: boolean;
  /** The shot the next tapped clip goes in for, while open. */
  picking: number | null;
  drag: Drag;
};

/** The three shots as a deck. Opens on the first you have nothing in for. */
export function ShotDeck({ h, words, cards, got, friends, awake, live, front, onFront, onOpen, onAct, t, open, picking, drag }: DeckProps) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const deck = useRef<ScrollViewInstance>(null);
  const card = Math.round(width * CARD);
  const row = rowOf(width, h);
  const step = Math.round(width * STEP);
  const rest = width / 2 - space.m - (card * SIDE_SCALE) / 2;
  const first = useMemo(() => Math.max(0, cards.findIndex((c) => !c.entry && !c.pending)), []); // once: a new value would move the row mid-swipe
  const x = useSharedValue(first * step);
  const seen = useSharedValue(first);
  const swiping = useSharedValue(false);
  useEffect(() => onFront(first), []);

  const show = useCallback((i: number) => {
    swiping.set(false);
    deck.current?.scrollTo({ x: Math.max(0, Math.min(i, 2)) * step, animated: !reduced });
  }, [step, reduced]);

  // A photo just sent: its card comes to the front (once the roll has gone back down) to be judged in front of you.
  const was = useRef(cards.map((c) => c.pending?.state === 'sending'));
  useEffect(() => {
    const now = cards.map((c) => c.pending?.state === 'sending');
    const sent = now.findIndex((n, i) => n && !was.current[i]);
    was.current = now;
    if (sent >= 0) setTimeout(() => show(sent), reduced ? 0 : 380);
  }, [cards.map((c) => c.pending?.state ?? '').join()]);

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

  const phases = cards.map((c) => phase(c.entry, c.pending));
  const done = phases.filter((p) => p !== 'empty' && p !== 'refused').length;
  return (
    <View style={[s.deck, { height: h }]}>
      {/* One element for VoiceOver: swipe up or down for the next or the last shot, double tap to enter a photo. */}
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Today's three shots. ${done} of 3 in.`}
        accessibilityValue={{ text: `${front + 1} of 3: ${words[front]}, ${said(phases[front], cards[front]?.entry ?? null)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }, ...(live && phases[front] === 'scored' && cards[front]?.entry?.swapsLeft ? [{ name: 'swap', label: 'Swap' }] : [])]}
        onAccessibilityAction={(e) => {
          const a = e.nativeEvent.actionName;
          if (a === 'activate') onOpen(front);
          else if (a === 'swap') onAct(front, 'swap');
          else show(front + (a === 'increment' ? 1 : -1));
        }}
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
          {words.map((wd, i) => (
            <ShotCard
              key={i} index={i} words={wd} card={cards[i]} got={got(i)} friends={friends} x={x} step={step} rest={rest} w={card} h={h}
              awake={awake && !open && i === front} live={live} onPick={pick} onAct={onAct}
              width={width} t={t} k={row.k} target={space.side + row.w / 2 + i * (row.w + GAP)} open={open} picked={open && picking === i} drag={drag}
            />
          ))}
        </Animated.ScrollView>
      </View>
    </View>
  );
}

/** A card as VoiceOver says it. */
function said(ph: Phase, entry: Entry | null) {
  if (ph === 'scored' && entry) return `${entry.score} points${entry.rank ? `, number ${entry.rank} today` : ''}${entry.line ? `. The judge: ${entry.line}` : ''}`;
  return { empty: 'nothing in yet', sending: 'sending', judging: 'being judged', stuck: "the judge didn't get this one", failed: "didn't go in", refused: 'refused, try another', hidden: 'taken down', scored: '' }[ph];
}

type CardProps = {
  index: number; words: string; card: Entered; got: number; friends: number; x: SharedValue<number>; step: number; rest: number; w: number; h: number;
  /** In front and on screen: a score counts up now. */
  awake: boolean; live: boolean; onPick: (i: number) => void; onAct: (i: number, act: CardAct) => void;
  /** The window's width; the roll's `t`; the card's scale and centre in the row; and the roll's own state. */
  width: number; t: SharedValue<number>; k: number; target: number; open: boolean; picked: boolean; drag: Drag;
};

/**
 * One shot. Nothing in: its words as big as the card takes, and how many friends are in. A photo in: the photo fills
 * the card, "sending." and "judging." over it (the dot hops) until its score counts up, with the judge's line under it.
 */
const ShotCard = memo(function ShotCard({ index, words, card, got, friends, x, step, rest, w, h, awake, live, onPick, onAct, width, t, k, target, open, picked, drag }: CardProps) {
  const ph = phase(card.entry, card.pending);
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
  // A photo sent lands in the card as an object does: up from a little small, with one overshoot.
  const reduced = useReducedMotion();
  const landed = useSharedValue(1);
  const arriving = card.pending?.state === 'sending' ? card.pending.uri : null;
  useEffect(() => {
    if (!arriving) return;
    land();
    if (reduced) return;
    landed.set(0.86);
    landed.set(withSpring(1, OBJECT));
  }, [arriving]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: landed.get() * (1 + 0.06 * hover.get()) }] }));

  // Waited on here (sent, being judged): what comes of it is felt and said. A score cheers as it finishes counting.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (ph === 'sending' || ph === 'judging') return setWaited(true);
    if (!waited || (ph !== 'refused' && ph !== 'failed')) return;
    setWaited(false);
    fail();
    AccessibilityInfo.announceForAccessibility(ph === 'failed' ? (card.pending?.words ?? '') : codeWords(card.entry?.refused ?? ''));
  }, [ph]);
  const cheered = () => {
    setWaited(false);
    success();
    if (card.entry) AccessibilityInfo.announceForAccessibility(said('scored', card.entry));
  };

  const empty = ph === 'empty' || ph === 'refused';
  return (
    <Animated.View style={[{ width: step, height: h }, place]}>
      <Pressable onPress={() => onPick(index)} style={[s.lift, { width: w, height: h, marginHorizontal: (step - w) / 2 }]}>
        <Animated.View style={[s.card, pop]}>
          <OnVideo>
            {empty ? (
              <Wanted
                index={index} words={words} got={got} friends={friends} w={w} t={t} live={live}
                note={ph === 'refused' ? refusedWords(card.entry?.refused ?? '', !!card.entry?.swapsLeft) : null}
              />
            ) : (
              <Shown index={index} words={words} card={card} ph={ph} w={w} t={t} live={live} open={open} awake={awake} onAct={onAct} onCheer={cheered} cheer={waited} />
            )}
          </OnVideo>
          <Animated.View pointerEvents="none" style={[s.dim, dim]} />
          <View pointerEvents="none" style={s.edge} />
          <Animated.View pointerEvents="none" style={[s.lit, lit]} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
});

function Wanted({ index, words, got, friends, w, t, live, note }: { index: number; words: string; got: number; friends: number; w: number; t: SharedValue<number>; live: boolean; note: string | null }) {
  const { fontScale } = useWindowDimensions();
  const line = note ?? (!live ? 'closed for today' : got ? `${got} ${got === 1 ? 'friend is' : 'friends are'} in` : friends ? 'be the first' : 'tap to enter a photo');
  // The small print is too small to read in the row: it goes as the card shrinks.
  const fine = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, t.get() * 2) }));
  return (
    <View style={s.wanted}>
      <Animated.View style={fine}>
        <Caps size={16} color="textMuted" maxFontSizeMultiplier={1}>{`${index + 1} of 3 · ${KINDS[index]}`}</Caps>
      </Animated.View>
      <View style={s.wantedWords}>
        <BigWords words={bigWords(words)} size={wordSize(w - 2 * space.l, words, fontScale)} />
        <Animated.View style={fine}>
          <Caps size={16} color={note || got ? 'bulb' : 'textMuted'} maxFontSizeMultiplier={1}>{line}</Caps>
        </Animated.View>
      </View>
    </View>
  );
}

type ShownProps = {
  index: number; words: string; card: Entered; ph: Phase; w: number; t: SharedValue<number>; live: boolean; open: boolean; awake: boolean;
  onAct: (i: number, act: CardAct) => void; onCheer: () => void; cheer: boolean;
};

/** A photo in for the shot: on its way, being judged, scored, refused on the way in, or taken down after reports. */
function Shown({ index, words, card, ph, w, t, live, open, awake, onAct, onCheer, cheer }: ShownProps) {
  const { entry, pending } = card;
  const uri = pending?.uri ?? entry?.uri ?? null;
  const fine = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, t.get() * 2) }));
  const busy = ph === 'sending' || ph === 'judging';
  // Also on one taken down, or stuck with the judge: Swap is the way on from both.
  const swap = live && (ph === 'scored' || ph === 'hidden' || ph === 'stuck') && !!entry?.swapsLeft;
  const final = !!pending?.code && FINAL.has(pending.code);
  return (
    <>
      {/* A signed link changes at every refresh: cached by the entry instead, so the photo never reloads in place. */}
      {uri && <Image source={{ uri, cacheKey: uri.startsWith('http') && entry ? `entry-${entry.id}` : undefined }} style={StyleSheet.absoluteFill} contentFit="cover" transition={motion.swapMs} />}
      {(busy || ph === 'failed' || ph === 'hidden' || ph === 'stuck') && <View pointerEvents="none" style={s.veil} />}
      <Shade from="top" height="28%" />
      <Shade height="60%" />
      <Animated.View pointerEvents={open ? 'none' : 'box-none'} style={[s.top, fine]}>
        <Caps size={16} color="textMuted" maxFontSizeMultiplier={1} style={s.grow}>{`${index + 1} of 3 · ${KINDS[index]}`}</Caps>
        {swap && (
          <Press onPress={() => onAct(index, 'swap')} accessibilityLabel="Swap" accessibilityHint="Pick another photo for this shot. Its votes start over" hitSlop={6} style={s.swap}>
            <SymbolView name="arrow.triangle.2.circlepath" size={14} weight="semibold" tintColor={videoChrome.text} />
            <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.swapText}>Swap</Text>
          </Press>
        )}
      </Animated.View>
      <Animated.View pointerEvents={open ? 'none' : 'box-none'} style={[s.printed, fine]}>
        <Caps size={16} color="bulb" numberOfLines={2} maxFontSizeMultiplier={1}>{words}</Caps>
        {ph === 'scored' && entry ? (
          <>
            <Points entry={entry} w={w} awake={awake} cheer={cheer} onCheer={onCheer} />
            {!!entry.line && (
              <Text variant="subhead" numberOfLines={3} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>{`“${entry.line}”`}</Text>
            )}
          </>
        ) : busy ? (
          <BigWords words={[ph === 'sending' ? 'sending.' : 'judging.']} size={Math.min(34, w * 0.12)} mascot="hop" />
        ) : ph === 'failed' && pending ? (
          <>
            <Text variant="subhead" numberOfLines={3} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{pending.words}</Text>
            <View style={s.acts}>
              {final ? live && <Button variant="quiet" title="Pick another" onPress={() => onAct(index, 'swap')} />
                : <Button variant="quiet" title="Try again" onPress={() => onAct(index, 'retry')} />}
              <Button variant="quiet" title="Leave it" onPress={() => onAct(index, 'drop')} />
            </View>
          </>
        ) : (
          <Text variant="subhead" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{ph === 'stuck' ? "the judge didn't get this one." : 'taken down after reports.'}</Text>
        )}
      </Animated.View>
    </>
  );
}

// Each entry's score as last shown, by entry id: a card back on screen (or the deck rebuilt) does not count again,
// and a score that moves with the votes counts on from where it was.
const counted = new Map<string, number>();

/** The score, counting up in Nunito Black (its digits are all one width, so nothing shuffles), with the rank today. */
function Points({ entry, w, awake, cheer, onCheer }: { entry: Entry; w: number; awake: boolean; cheer: boolean; onCheer: () => void }) {
  const reduced = useReducedMotion();
  const { id, score } = entry;
  const [n, setN] = useState(() => counted.get(id) ?? (reduced ? score : 0));
  useEffect(() => {
    if (!awake && !counted.has(id)) return; // counts up when it is in front of you
    const from = counted.get(id) ?? 0;
    counted.set(id, score);
    if (reduced || from === score) {
      setN(score);
      if (cheer && !from) onCheer();
      return;
    }
    const ms = from ? 500 : 900;
    const start = Date.now();
    let frame = requestAnimationFrame(function step() {
      const k = (Date.now() - start) / ms;
      setN(countAt(from, score, k));
      if (k < 1) frame = requestAnimationFrame(step);
      else if (cheer && !from) onCheer();
    });
    return () => cancelAnimationFrame(frame);
  }, [id, score, awake]);
  const size = Math.min(60, w * 0.2);
  return (
    <View accessible accessibilityLabel={`${score} points${entry.rank ? `, number ${entry.rank} today` : ''}`} style={s.points}>
      <Text variant="display" maxFontSizeMultiplier={1} style={{ fontSize: size }}>{String(n)}</Text>
      <Caps size={16} color="textMuted" maxFontSizeMultiplier={1}>points</Caps>
      {!!entry.rank && <Caps size={16} color="bulb" maxFontSizeMultiplier={1}>{`#${entry.rank} today`}</Caps>}
    </View>
  );
}

// ---------- pips ----------

const PIP = 10;

/** Three dots: orange for a shot you have a photo in for, an outline for one you have not; the one in front stands a little bigger. */
export function Pips({ bits, front }: { bits: number; front: number }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`${countBits(bits)} of 3 shots in`} style={s.pips}>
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

/** A ring in three parts round a face: one part lit for each of today's shots they entered. */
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
  const line = !friends.length ? 'add friends to see their three.' : all3 ? `${all3} ${all3 === 1 ? 'friend has' : 'friends have'} all three in.` : 'nobody has all three in yet.';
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
        <Press onPress={() => router.navigate('/profile')} accessibilityLabel={`You, ${countBits(bits)} of 3 shots in`} style={s.faceHit}>
          <Ringed user={you} bits={bits} />
        </Press>
        {sorted.map((f) => (
          <Press
            key={f.id}
            onPress={() => router.navigate({ pathname: '/user/[id]', params: { id: f.id } })}
            accessibilityLabel={`${f.username}, ${countBits(f.shotsToday)} of 3 shots in`}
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
  veil: { ...StyleSheet.absoluteFill, backgroundColor: `${videoChrome.bg}73` },
  wanted: { flex: 1, padding: space.l, justifyContent: 'space-between' },
  wantedWords: { gap: space.m },
  top: { position: 'absolute', left: space.l, right: space.s, top: space.s, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s },
  // Over a photo, so a dark pill of its own rather than glass: the row fades it with the card's small print, and glass must never be faded.
  swap: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 32, paddingHorizontal: space.m,
    borderRadius: radius.pill, backgroundColor: `${videoChrome.bg}A6`, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(246,239,228,0.32)',
  },
  swapText: { fontWeight: '600' },
  printed: { position: 'absolute', left: space.l, right: space.l, bottom: space.l, gap: space.xs },
  points: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: space.s },
  // On a photo a second line is cream at 80%, never the muted grey, which goes grey on grey.
  line: { color: `${videoChrome.text}CC` },
  acts: { flexDirection: 'row', marginLeft: -space.m }, // the quiet buttons' own padding: their words line up with the line above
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
