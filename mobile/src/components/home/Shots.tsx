import { GhostFaces } from '@/components/Ghost';
// Home's three shots, the day's photo contest: the deck of three cards (a thing, a place, a moment), the pager's dots,
// and the row of friends with a ring in three parts round each (a part lit for each shot they entered). A card is the
// shot's words until a photo is in for it; then the photo, its score counting up, the judge's line and Swap. One card
// in front, its neighbours a little smaller beside it, peeking in from the screen's edges; a swipe brings the next one
// forward. With today's camera roll open (Roll.tsx, `t` at 1) the same three cards stand small in a row across the
// top, and take clips dropped on them.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import Animated, {
  Extrapolation, interpolate, LinearTransition, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { useTabAgain } from '@/components/chrome';
import { spot } from '@/components/Tutorial';
import { Shade } from '@/components/film';
import { Avatar, BigWords, Button, Press, Text } from '@/components/ui';
import { GAP, kindOf, type Drag } from './Roll';
import { FINAL, useEntered, type Entered } from './still';
import { codeWords, refusedWords, useBestShots, useContest, useStoryShots, type BestShot, type Entry, type Slot } from '@/data/contest';
import { useStore } from '@/data/store';
import type { User } from '@/data/types';
import { fail, land, select, success } from '@/lib/feedback';
import { countAt, entryBits, phase, type Phase } from '@/lib/frames';
import { countBits, hasBit } from '@/lib/shots';
import {
  fonts, control, defaultChannel, DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, shadow, space, type, useTheme, videoChrome,
} from '@/theme';

// The deck: the card in front is CARD of the window wide, its neighbours SIDE_SCALE of that, space.s from it. A swipe
// of one card's step (centre to neighbour's centre) brings the next forward.
const CARD = 0.62;
const SIDE_SCALE = 0.84;
/** The judge's line opening and closing: the words slide up, the points with them. */
const UNFOLD = LinearTransition.duration(motion.screenMs).easing(motion.ease);
const OBJECT = motion.object; // on its own: a worklet that reads `motion` copies all of it

/** The row the cards make when the camera roll is open: each card's width and height there, and how much smaller that is. */
export const rowOf = (width: number, h: number) => {
  const w = (width - 2 * space.side - 2 * GAP) / 3;
  const k = w / Math.round(width * CARD);
  return { w, h: h * k, k };
};

/** What an empty card needs besides its words: its padding, the kind, the friends' line and Shoot. */
const WANTED_ROOM = 160;

/** The picture behind an empty card's words: blurred, and faint enough that the words still read as on a plain card. */
const GHOST = { blur: 40, opacity: 0.28 };
/** With no photo of yours or a friend's to put there: the app's own demo pictures, one a shot, which blurred are only a wash of colour. */
const STAND_INS = [require('../../../assets/clips/clip2.jpg'), require('../../../assets/clips/clip4.jpg'), require('../../../assets/clips/clip3.jpg')];

/** What a card's buttons ask for: pick a new photo for it, send the failed one again, or leave the failed one be. */
export type CardAct = 'swap' | 'retry' | 'drop' | 'share';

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
  /** Shoot: straight to the camera for this shot. */
  onShoot: (i: number) => void;
  onAct: (i: number, act: CardAct) => void;
  /** 0 the deck, 1 the row over the camera roll. */
  t: SharedValue<number>;
  open: boolean;
  /** The shot the next tapped clip goes in for, while open. */
  picking: number | null;
  drag: Drag;
};

/** The three shots as a deck. Opens on the first you have nothing in for. */
export function ShotDeck({ h, words, cards, got, friends, awake, live, front, onFront, onOpen, onShoot, onAct, t, open, picking, drag }: DeckProps) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const deck = useRef<ScrollViewInstance>(null);
  const card = Math.round(width * CARD);
  const row = rowOf(width, h);
  const step = Math.round((card * (1 + SIDE_SCALE)) / 2 + space.s);
  const first = useMemo(() => Math.max(0, cards.findIndex((c) => !c.entry && !c.pending)), []); // once: a new value would move the row mid-swipe
  const x = useSharedValue(first * step);
  const seen = useSharedValue(first);
  const swiping = useSharedValue(false);
  useEffect(() => onFront(first), []);

  // Behind each empty card, one of your own best from another day: of that kind if you have one, else one no other card has.
  const { me } = useStore();
  const { day } = useContest();
  const best = useBestShots(me.id);
  const ghosts = useMemo(() => {
    const old = (best?.shots ?? []).filter((b) => b.uri && b.day !== day);
    const own = [0, 1, 2].map((i) => old.find((b) => b.slot === i) ?? null);
    const spare = old.filter((b) => !own.includes(b));
    return own.map((b) => b ?? spare.shift() ?? null);
  }, [best, day]);

  const show = useCallback((i: number) => {
    swiping.set(false);
    deck.current?.scrollTo({ x: Math.max(0, Math.min(i, 2)) * step, animated: !reduced });
  }, [step, reduced]);
  useTabAgain('index', () => show(0)); // Home pressed while Home is showing: the first shot comes back to the front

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
    <View ref={spot('deck')} collapsable={false} style={[s.deck, { height: h }]}>
      {/* One element for VoiceOver: swipe up or down for the next or the last shot, double tap to enter a photo. */}
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Today's three shots. ${done} of 3 in.`}
        accessibilityValue={{ text: `${front + 1} of 3: ${words[front]}, ${said(phases[front], cards[front]?.entry ?? null)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }, ...(live && phases[front] === 'scored' && cards[front]?.entry?.swapsLeft ? [{ name: 'swap', label: 'Swap' }] : []), ...(phases[front] === 'scored' && cards[front]?.entry?.uri ? [{ name: 'share', label: 'Share' }] : [])]}
        onAccessibilityAction={(e) => {
          const a = e.nativeEvent.actionName;
          if (a === 'activate') onOpen(front);
          else if (a === 'swap' || a === 'share') onAct(front, a);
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
              key={i} index={i} words={wd} card={cards[i]} ghost={ghosts[i]} got={got(i)} x={x} step={step} w={card} h={h}
              awake={awake && !open && i === front} live={live} onPick={pick} onShoot={onShoot} onAct={onAct}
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
  if (ph === 'scored' && entry) return `${entry.score} points${entry.rank ? `, number ${entry.rank} today` : ''}${entry.line ? `. The judge: ${entry.line}` : ''}${entry.face ? '. A face in it: friends only' : ''}`;
  return { empty: 'nothing in yet', sending: 'sending', judging: 'being judged', stuck: "the judge didn't get this one", failed: "didn't go in", refused: 'refused, try another', hidden: 'taken down', scored: '' }[ph];
}

type CardProps = {
  index: number; words: string; card: Entered; ghost: BestShot | null; got: number; x: SharedValue<number>; step: number; w: number; h: number;
  /** In front and on screen: a score counts up now. */
  awake: boolean; live: boolean; onPick: (i: number) => void; onShoot: (i: number) => void; onAct: (i: number, act: CardAct) => void;
  /** The window's width; the roll's `t`; the card's scale and centre in the row; and the roll's own state. */
  width: number; t: SharedValue<number>; k: number; target: number; open: boolean; picked: boolean; drag: Drag;
};

/**
 * One shot. Nothing in: a white card with its kind, its words big, how many friends are in, and Shoot. A photo
 * in: the photo fills the card, "sending." and "judging." over it (the dot hops) until its score counts up, with the
 * judge's line under it.
 */
const ShotCard = memo(function ShotCard({ index, words, card, ghost, got, x, step, w, h, awake, live, onPick, onShoot, onAct, width, t, k, target, open, picked, drag }: CardProps) {
  const { colors, isDark } = useTheme(); // the page's: the card itself sits on the page
  const ph = phase(card.entry, card.pending);
  const place = useAnimatedStyle(() => {
    const p = index - x.get() / step;
    const d = Math.abs(p);
    // In the deck, then (by t) in the row: untransformed, the card's centre is at width / 2 + p * step. In the deck a
    // card two away waits behind its neighbour, one step from the centre.
    const tt = t.get();
    const deckX = d > 1 ? -Math.sign(p) * (d - 1) * step : 0;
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
  // White on the page; a photo's card is dark while the photo loads.
  const bg = { backgroundColor: empty ? colors.surface : videoChrome.surface };
  return (
    <Animated.View style={[{ width: step, height: h }, place]}>
      <Pressable onPress={() => onPick(index)} style={[s.lift, bg, !isDark && shadow, { width: w, height: h, marginHorizontal: (step - w) / 2 }]}>
        <Animated.View style={[s.card, bg, pop]}>
          {empty ? (
            <Wanted
              index={index} words={words} ghost={ghost} got={got} h={h} t={t} live={live} open={open} onShoot={onShoot}
              canPick={live && (ph !== 'refused' || !!card.entry?.swapsLeft)}
              note={ph === 'refused' ? refusedWords(card.entry?.refused ?? '', !!card.entry?.swapsLeft) : null}
            />
          ) : (
            <OnVideo>
              <Shown index={index} words={words} card={card} ph={ph} t={t} live={live} open={open} awake={awake} onAct={onAct} onCheer={cheered} cheer={waited} />
            </OnVideo>
          )}
          <Animated.View pointerEvents="none" style={[s.lit, lit]} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
});

type WantedProps = {
  index: number; words: string; ghost: BestShot | null; got: number; h: number; t: SharedValue<number>; live: boolean; open: boolean;
  /** A photo can go in now: Shoot shows. */
  canPick: boolean; note: string | null; onShoot: (i: number) => void;
};

/** A shot with nothing in: its kind, its words as big as the card takes, and the way in (the button films; the card opens today's roll). */
function Wanted({ index, words, ghost, got, h, t, live, open, canPick, note, onShoot }: WantedProps) {
  const { colors } = useTheme();
  const line = note ?? (!live ? 'Closed for today.' : got ? `${got} ${got === 1 ? 'friend is' : 'friends are'} in.` : null);
  // The small print is too small to read in the row: it goes as the card shrinks.
  const fine = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, t.get() * 2) }));
  return (
    <View style={s.wanted}>
      <Ghost slot={index as Slot} own={ghost} />
      <View style={s.wantedTop}>
        <Animated.View style={fine}>
          <Text variant="label" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{kindOf(index).toUpperCase()}</Text>
        </Animated.View>
        <Text
          variant="hero" numberOfLines={Math.min(4, Math.max(2, Math.floor((h - WANTED_ROOM) / type.hero.lineHeight)))}
          adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={DISPLAY_MAX_SCALE}
        >
          {words}
        </Text>
      </View>
      {/* The card takes a tap anywhere: in the row, the button gives way to it. */}
      <Animated.View pointerEvents={open ? 'none' : 'box-none'} style={[s.wantedFoot, fine]}>
        {!!line && <Text variant="subhead" color="textMuted" numberOfLines={3} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{line}</Text>}
        {canPick && (
          <Press haptic={false} onPress={() => onShoot(index)} accessibilityLabel="Shoot" accessibilityHint="Opens the camera" style={[s.pick, { backgroundColor: colors.text }]}>
            {/* Ink, not the grey pill: grey goes soft against the picture behind the card. */}
            <SymbolView name="camera" size={20} weight="semibold" tintColor={colors.surface} />
            <Text variant="button" numberOfLines={1} style={{ color: colors.surface }} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>Shoot</Text>
          </Press>
        )}
      </Animated.View>
    </View>
  );
}

/**
 * Behind an empty card's words, blurred and faint: a friend's photo for this shot today (the server hands those out
 * once one of yours is judged; until then their rows come without a picture), else one of your own from another day,
 * else the shot's stand-in.
 */
function Ghost({ slot, own }: { slot: Slot; own: BestShot | null }) {
  const { friends } = useStore();
  const stories = useStoryShots();
  const theirs = friends.flatMap(f => stories.of(f.id)).find(x => x.slot === slot && x.row.uri)?.row;
  const id = theirs?.entryId ?? own?.id;
  const uri = theirs?.uri ?? own?.uri;
  return (
    <Image
      pointerEvents="none" accessible={false}
      source={uri ? { uri, cacheKey: uri.startsWith('http') && id ? `entry-${id}` : undefined } : STAND_INS[slot]}
      blurRadius={GHOST.blur} contentFit="cover" transition={motion.swapMs} style={[StyleSheet.absoluteFill, { opacity: GHOST.opacity }]}
    />
  );
}

type ShownProps = {
  index: number; words: string; card: Entered; ph: Phase; t: SharedValue<number>; live: boolean; open: boolean; awake: boolean;
  onAct: (i: number, act: CardAct) => void; onCheer: () => void; cheer: boolean;
};

/** A photo in for the shot: on its way, being judged, scored, refused on the way in, or taken down after reports. */
function Shown({ index, words, card, ph, t, live, open, awake, onAct, onCheer, cheer }: ShownProps) {
  const { entry, pending } = card;
  const uri = pending?.uri ?? entry?.uri ?? null;
  const fine = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, t.get() * 2) }));
  const busy = ph === 'sending' || ph === 'judging';
  // Also on one taken down, or stuck with the judge: Swap is the way on from both.
  const swap = live && (ph === 'scored' || ph === 'hidden' || ph === 'stuck') && !!entry?.swapsLeft;
  const final = !!pending?.code && FINAL.has(pending.code);
  // The judge's line is cut at two lines; a tap opens the rest, another tap or swiping the card away closes it.
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    if (!awake) setWhole(false);
  }, [awake]);
  return (
    <>
      {/* A signed link changes at every refresh: cached by the entry instead, so the photo never reloads in place. */}
      {uri && <Image source={{ uri, cacheKey: uri.startsWith('http') && entry ? `entry-${entry.id}` : undefined }} style={StyleSheet.absoluteFill} contentFit="cover" transition={motion.swapMs} />}
      {(busy || ph === 'failed' || ph === 'hidden' || ph === 'stuck') && <View pointerEvents="none" style={s.veil} />}
      <Shade from="top" height="28%" />
      <Shade height="60%" />
      <Animated.View pointerEvents={open ? 'none' : 'box-none'} style={[s.top, fine]}>
        <View style={s.grow}>
          <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>{kindOf(index).toUpperCase()}</Text>
          <Text variant="title" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{words}</Text>
        </View>
        {/* The share card (Ticket.tsx): this photo and its score as a picture for Stories. */}
        {ph === 'scored' && !!uri && (
          <Press onPress={() => onAct(index, 'share')} accessibilityLabel="Share" accessibilityHint="Makes a picture of this shot and its score to post" hitSlop={6} style={s.swap}>
            <SymbolView name="square.and.arrow.up" size={16} weight="semibold" tintColor={videoChrome.text} />
          </Press>
        )}
        {swap && (
          <Press onPress={() => onAct(index, 'swap')} accessibilityLabel="Swap" accessibilityHint="Pick another photo for this shot. Its votes start over" hitSlop={6} style={s.swap}>
            <SymbolView name="pencil" size={16} weight="semibold" tintColor={videoChrome.text} />
          </Press>
        )}
      </Animated.View>
      <Animated.View pointerEvents={open ? 'none' : 'box-none'} layout={ph === 'scored' ? UNFOLD : undefined} style={[s.printed, fine]}>
        {ph === 'scored' && entry ? (
          <>
            <Points entry={entry} awake={awake} cheer={cheer} onCheer={onCheer} />
            {!!entry.line && (
              <Pressable disabled={!awake} hitSlop={space.m} onPress={() => setWhole((v) => !v)}>
                <Text variant="caption" numberOfLines={whole ? undefined : 2} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>{entry.line}</Text>
              </Pressable>
            )}
            {/* The judge saw a face: this one is shown to your friends, not to everyone. */}
            {entry.face && <Text variant="label" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>FRIENDS ONLY</Text>}
          </>
        ) : busy ? (
          <BigWords words={[ph === 'sending' ? 'sending.' : 'judging.']} variant="displaySmall" mascot="hop" />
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
          <Text variant="subhead" numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{ph === 'stuck' ? "The judge didn't get this one." : 'Taken down after reports.'}</Text>
        )}
      </Animated.View>
    </>
  );
}

/** The top nine see their place (#4); below that, how far up they are (TOP 12%), which a big crowd can't make long. */
export function placeOf(rank: number | null, entrants: number | null): { shown: string; spoken: string } | null {
  if (!rank) return null;
  if (rank < 10 || !entrants) return { shown: `#${rank}`, spoken: `number ${rank}` };
  const top = Math.max(1, Math.ceil((rank / Math.max(rank, entrants)) * 100));
  return { shown: `TOP ${top}%`, spoken: `top ${top} percent` };
}

// Each entry's score as last shown, by entry id: a card back on screen (or the deck rebuilt) does not count again,
// and a score that moves with the votes counts on from where it was.
const counted = new Map<string, number>();

/** The score, counting up in Nunito Black (its digits are all one width, so nothing shuffles), with the rank today. */
function Points({ entry, awake, cheer, onCheer }: { entry: Entry; awake: boolean; cheer: boolean; onCheer: () => void }) {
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
  const place = placeOf(entry.rank, entry.entrants);
  return (
    <View accessible accessibilityLabel={`${score} points${place ? `, ${place.spoken} today` : ''}`} style={s.points}>
      <Text variant="displaySmall" maxFontSizeMultiplier={1}>{String(n)}</Text>
      <Text variant="label" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={[s.line, s.pts]}>PTS</Text>
      {!!place && (
        <View style={s.rank}>
          <Text variant="label" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.rankText}>{place.shown}</Text>
        </View>
      )}
    </View>
  );
}

// ---------- the pager's dots ----------

const PIP = 8;

/** Three dots under the deck: orange for the shot in front. VoiceOver hears where it is from the deck itself. */
export function Pips({ front }: { front: number }) {
  const { colors } = useTheme();
  return (
    <View style={s.pips}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[s.pip, i === front ? { backgroundColor: colors.accent } : [s.pipOff, { backgroundColor: colors.textMuted }]]} />
      ))}
    </View>
  );
}

// ---------- friends ----------

const FACE = 40;
const RING = 3;

/** How wide a face of `size` is in its ring. */
export const ringedSize = (size: number) => size + 4 * Math.max(RING, Math.round(size / 16));

// Home's row: bigger faces and wide columns, so fewer fit but names have room.
const HOME_FACE = 56;
const RINGED = ringedSize(HOME_FACE);
const COLUMN = RINGED + space.xl; // a face and its name

/**
 * A ring in three parts round a face: one part lit for each of today's shots they entered. `size` is the face's; the
 * ring and its gap grow with it, so the whole is ringedSize(size) wide.
 */
export function Ringed({ user, bits, size = FACE }: { user: Pick<User, 'id' | 'username' | 'color'>; bits: number; size?: number }) {
  const { colors } = useTheme();
  const ring = Math.max(RING, Math.round(size / 16));
  const box = ringedSize(size);
  const r = (box - ring) / 2;
  const c = 2 * Math.PI * r;
  const part = c / 3;
  const gap = ring * 2.3; // pt of ring left open between two parts
  return (
    <View style={[s.ringed, { width: box, height: box }]}>
      <Svg width={box} height={box} style={s.ringSvg}>
        {[0, 1, 2].map((i) => (
          <Circle
            key={i} cx={box / 2} cy={box / 2} r={r} fill="none" strokeWidth={ring} strokeLinecap="round"
            stroke={hasBit(bits, i) ? colors.accent : colors.textMuted} strokeOpacity={hasBit(bits, i) ? 1 : 0.35}
            strokeDasharray={[part - gap, c - part + gap]}
            strokeDashoffset={-(i * part + gap / 2)}
          />
        ))}
      </Svg>
      <Avatar user={user} size={size} />
    </View>
  );
}

/** Your shots in today, as Home's own ring counts them: one on its way counts, a refused one doesn't. */
export function useMyBits() {
  const cards = useEntered(useContest().mine);
  return entryBits(cards.map((c) => (c.pending?.state === 'sending' ? { status: 'scoring' } : c.entry)));
}

/** Where a face is on screen: its box's corner and width, in window points. */
export type FaceBox = { x: number; y: number; size: number };
/** Friends in the order Home's row shows them: most shots in today first. The stories go through them in it. */
export const ringOrder = <T extends { shotsToday: number }>(friends: readonly T[]): T[] =>
  [...friends].sort((a, b) => countBits(b.shotsToday) - countBits(a.shotsToday));

/** A face (or Add) with its name under it. `onPress` is told where the face is on screen, for what grows out of it. */
function Face({ name, label, hint, onPress, children }: { name: string; label: string; hint?: string; onPress: (from: FaceBox | null) => void; children: ReactNode }) {
  const ref = useRef<HostInstance>(null);
  return (
    <Press
      onPress={() => (ref.current ? ref.current.measureInWindow((x, y, size) => onPress({ x, y, size })) : onPress(null))}
      accessibilityLabel={label} accessibilityHint={hint} style={s.face}
    >
      <View ref={ref} collapsable={false}>{children}</View>
      <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.name}>{name}</Text>
    </Press>
  );
}

/**
 * You and your friends, each in their ring with their name, most shots first, centred and scrolling sideways when
 * they don't fit; Add at the end goes to Friends to add more. A friend's face opens their photos of today as a story
 * (app/story/[id].tsx), or their page when they have none in that you can see.
 */
export function FriendRings({ height, bits }: { height: number; bits: number }) {
  const { colors } = useTheme();
  const { me, user, friends, loaded, error } = useStore();
  const you = user(me.id) ?? { id: me.id, username: me.username, color: defaultChannel };
  const stories = useStoryShots();
  const sorted = ringOrder(stories.pretend ?? friends);
  // Reserve the exact row while the friend list arrives, so Add never flashes by itself.
  if (!loaded && !error) return <View style={[s.cast, { height, justifyContent: 'center' }]}><GhostFaces /></View>;
  return (
    <ScrollView
      horizontal showsHorizontalScrollIndicator={false} alwaysBounceHorizontal={false}
      style={[s.cast, s.faces, { height }]} contentContainerStyle={s.facesIn}
    >
      <Face name="You" label={`You, ${countBits(bits)} of 3 shots in`} onPress={() => router.navigate('/profile')}>
        <Ringed user={you} bits={bits} size={HOME_FACE} />
      </Face>
      {sorted.map((f) => (
        <Face
          key={f.id} name={f.username} label={`${f.username}, ${countBits(f.shotsToday)} of 3 shots in`}
          hint={stories.of(f.id).length ? 'Shows their photos from today' : 'Opens their page'}
          onPress={(from) =>
            stories.of(f.id).length
              ? router.navigate({ pathname: '/story/[id]', params: { id: f.id, ...from } })
              : router.navigate({ pathname: '/user/[id]', params: { id: f.id } })
          }
        >
          <Ringed user={f} bits={f.shotsToday} size={HOME_FACE} />
        </Face>
      ))}
      <Face name="Add" label="Add friends" onPress={() => router.navigate('/friends')}>
        <View style={[s.plus, { borderColor: colors.line }]}>
          <SymbolView name="plus" size={22} weight="semibold" tintColor={colors.text} />
        </View>
      </Face>
    </ScrollView>
  );
}

/** How tall the friends row is: the ringed faces and a line for their names. */
export const castHeight = (scale: number) => RINGED + space.xs + Math.ceil(type.caption.lineHeight * scale);

const s = StyleSheet.create({
  grow: { flex: 1 },
  // A row of cards as wide as the screen, out past the page's margins. Its top margin is in DayPage's sums (deckTop).
  deck: { marginTop: space.l, marginHorizontal: -space.side },
  row: { overflow: 'visible' }, // a card's shadow falls below the row
  lift: { borderRadius: radius.card },
  card: { flex: 1, borderRadius: radius.card, overflow: 'hidden' },
  lit: { ...StyleSheet.absoluteFill, borderRadius: radius.card, borderWidth: 8, borderColor: videoChrome.accent, backgroundColor: 'rgba(255,106,19,0.18)' },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: `${videoChrome.bg}73` },
  wanted: { flex: 1, padding: space.l, justifyContent: 'space-between', gap: space.m },
  wantedTop: { gap: space.xs, flexShrink: 1 },
  wantedFoot: { gap: space.m },
  pick: {
    minHeight: control.pill, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.s, paddingHorizontal: space.l,
  },
  top: { position: 'absolute', left: space.l, right: space.l, top: space.l, flexDirection: 'row', alignItems: 'flex-start', gap: space.s },
  // Over a photo, so a dark pill of its own rather than glass: the row fades it with the card's small print, and glass must never be faded.
  swap: {
    width: control.chip, height: control.chip, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.pill, backgroundColor: `${videoChrome.bg}A6`,
  },
  printed: { position: 'absolute', left: space.l, right: space.l, bottom: space.l, gap: space.xs },
  points: { flexDirection: 'row', alignItems: 'center', columnGap: space.s },
  pts: { marginLeft: -space.xs, marginTop: space.s },
  rank: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, borderWidth: 1.5, borderColor: videoChrome.accent },
  rankText: { fontFamily: fonts.title, color: videoChrome.accent, letterSpacing: 0.5 },
  // On a photo a second line is cream at 80%, never the muted grey, which goes grey on grey.
  line: { color: `${videoChrome.text}CC` },
  acts: { flexDirection: 'row', marginLeft: -space.m }, // the quiet buttons' own padding: their words line up with the line above
  pips: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, minHeight: 44 },
  pip: { width: PIP, height: PIP, borderRadius: PIP / 2 },
  pipOff: { opacity: 0.35 }, // as a ring's unlit part
  cast: { marginTop: space.l },
  faces: { marginHorizontal: -space.side, flexGrow: 0 },
  // Centred while they fit; the first ring then starts on the page's margin.
  facesIn: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.side - (COLUMN - RINGED) / 2 },
  face: { width: COLUMN, alignItems: 'center', gap: space.xs },
  name: { alignSelf: 'stretch', textAlign: 'center' },
  ringed: { width: RINGED, height: RINGED, alignItems: 'center', justifyContent: 'center' },
  ringSvg: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  plus: { width: RINGED, height: RINGED, borderRadius: RINGED / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
