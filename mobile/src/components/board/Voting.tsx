import { MotionReveal } from '@/components/gold/Motion';
import { useGold } from '@/data/gold';
import { Ghost, Bone } from '@/components/Ghost';
// Voting, over the Board tab rather than a screen of its own: it rises from the bottom and sinks back. Stars or this
// or that, as Profile's Voting style says. Photos come with the shot's words and nothing else: never whose they are.
// The voter's own bonus sits top right and grows as they vote. The cards are a small deck: the one in front, the next
// waiting behind it (already loaded), and the ones just voted on, flying off while the store catches up.
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing, FadeIn, FadeInDown, FadeOut, FadeOutUp, LayoutAnimationConfig, useAnimatedStyle, useReducedMotion, useSharedValue,
  withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-screens/experimental';

import { reportPhoto } from '@/components/home/moderation';
import { BigWords, Button, Press, Text, type Mascot } from '@/components/ui';
import { codeWords, KINDS, troubleWords, useContest, useVotes, useVotingStyle, type VoteCard } from '@/data/contest';
import { fail } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';
import { DuelCard, DUEL_MS } from './Duel';
import type { Role } from './parts';
import { FLY_MS, StarsCard } from './Stars';

const RISE = { duration: 420, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const SINK_MS = 320;
const SINK = { duration: SINK_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const SNAP = motion.snap;
const LEAVE_MS = Math.max(FLY_MS, DUEL_MS) + 60; // a card voted on is kept this long, to finish flying off
const NOTE_MS = 3000;
const HOW = { stars: 'hold, then slide up. let go to send.', duel: 'tap the better one.' };

/** Mounted when voting opens; plays itself in, and calls `onClosed` once it has played itself out. */
export function Voting({ onClosed }: { onClosed: () => void }) {
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const t = useSharedValue(0); // 0 down off the screen, 1 up
  const shut = useRef(false);

  useEffect(() => {
    t.set(reduced ? 1 : withTiming(1, RISE));
  }, []);

  const close = () => {
    if (shut.current) return;
    shut.current = true;
    t.set(reduced ? 0 : withTiming(0, SINK));
    setTimeout(onClosed, reduced ? 0 : SINK_MS);
  };

  const scrim = useAnimatedStyle(() => ({ opacity: 0.6 * t.get() }));
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - t.get()) * height }] }));
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={close}>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrim]} />
      <Animated.View style={[StyleSheet.absoluteFill, s.sheet, sheet]}>
        <OnVideo>
          <Body onClose={close} />
        </OnVideo>
      </Animated.View>
    </View>
  );
}

type Stars = 1 | 2 | 3 | 4 | 5;

function Body({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const [style] = useVotingStyle();
  const votes = useVotes(style);
  const { mine } = useContest();
  const { data } = useGold();
  const [reveal, show] = useState('');
  useEffect(() => {
    if (!reveal) return;
    const timer = setTimeout(() => show(''), 4800);
    return () => clearTimeout(timer);
  },[reveal]);
  const [gone, setGone] = useState<string[]>([]); // cards voted on (or reported) from here, whatever the store still says
  const [leaving, setLeaving] = useState<VoteCard[]>([]);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nudge = useSharedValue(1);

  const live = [votes.card, votes.after].filter((c): c is VoteCard => !!c && !gone.includes(c.key));
  const front = live[0] ?? null;
  const back = live[1] ?? null;
  // A vote goes to the store's current card, so the one in front takes votes only once the store has caught up to it.
  const ready = !!front && front.key === votes.card?.key;
  const bonus = mine.find((e) => e)?.bonus ?? null;
  const state = votes.closed ? 'closed' : front ? null : votes.empty ? 'empty' : 'loading';

  useEffect(() => () => clearTimeout(noteTimer.current), []);
  const say = (words: string) => {
    setNote(words);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), NOTE_MS);
  };
  const hide = (card: VoteCard) => setGone((g) => [...g.slice(-40), card.key]);
  const cast = (card: VoteCard, choice: { stars: Stars } | { winner: string }, lookMs: number) => {
    hide(card);
    setLeaving((l) => [...l, card]);
    setTimeout(() => setLeaving((l) => l.filter((c) => c.key !== card.key)), LEAVE_MS);
    // The store moves on at once and skips a card the server refused (voted already, gone, closed), so there is
    // nothing to put back: only say so.
    votes.send(choice, lookMs).catch(() => false).then((ok) => {
      if (ok) {
        const id = 'winner' in choice ? choice.winner : card.a.id;
        if (data.motions.includes(id)) show(id);
        return;
      }
      fail();
      say("that one didn't count. on to the next.");
    });
  };
  const report = (card: VoteCard, entryId: string) => reportPhoto(entryId, undefined, () => hide(card));
  const hint = () => {
    nudge.set(withSequence(withTiming(1.08, { duration: 90 }), withSpring(1, SNAP)));
    say('hold it a moment, then slide up.');
  };

  // Back first, then the front, then the ones flying off over both.
  const deck: { card: VoteCard; role: Role }[] = [];
  if (!state && back) deck.push({ card: back, role: 'back' });
  if (!state && front) deck.push({ card: front, role: 'front' });
  for (const c of leaving) if (c.key !== front?.key && c.key !== back?.key) deck.push({ card: c, role: 'leaving' });

  const pop = useAnimatedStyle(() => ({ transform: [{ scale: nudge.get() }] }));
  const shown = front && !state ? front : null;
  return (
    <SafeAreaView edges={{ top: true, bottom: true }} style={s.fill}>
      <View style={s.top}>
        <Press onPress={onClose} accessibilityLabel="Close voting" style={s.hit}>
          <SymbolView name="xmark" size={20} weight="bold" tintColor={colors.text} />
        </Press>
        {bonus !== null && <Bonus value={bonus} onPress={explainBonus} />}
      </View>

      <View style={s.shot}>
        {shown && (
          <LayoutAnimationConfig skipEntering>
            <Animated.View key={`${shown.slot}:${shown.words}`} entering={FadeIn.duration(motion.screenMs)} exiting={FadeOut.duration(motion.swapMs)}>
              <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{KINDS[shown.slot].toUpperCase()}</Text>
              <BigWords words={`${shown.words}.`.split(' ')} variant="displaySmall" />
            </Animated.View>
          </LayoutAnimationConfig>
        )}
      </View>

      <View style={s.area} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {area &&
          deck.map(({ card, role }) =>
            style === 'duel' && card.b ? (
              <DuelCard
                key={card.key}
                card={card}
                role={role}
                w={area.w}
                h={area.h}
                ready={ready}
                onCast={(c, winner, ms) => cast(c, { winner }, ms)}
                onReport={report}
              />
            ) : (
              <StarsCard
                key={card.key}
                card={card}
                role={role}
                w={area.w}
                h={area.h}
                ready={ready}
                onCast={(c, n, ms) => cast(c, { stars: n as Stars }, ms)}
                onHint={hint}
                onReport={report}
              />
            ),
          )}
        {state === 'loading' && <Ghost label="Loading photos"><Bone w="100%" h={area?.h ?? 300} r={radius.card}/></Ghost>}
        {state === 'closed' && <Empty words={["that's", 'a', 'wrap.']} line={codeWords('closed')} action="Back to the board" onAction={onClose} />}
        {state === 'empty' && (
          <Empty
            words={votes.failed ? ['not', 'right', 'now.'] : ['all', 'caught', 'up.']}
            mascot={votes.failed ? undefined : 'hop'}
            line={votes.failed ? troubleWords(votes.failed) : "you've seen every photo there is for now. more come in all day."}
            action="Back to the board"
            onAction={onClose}
          />
        )}
        {!!reveal && <MotionReveal key={reveal} entry={reveal} close={()=>show('')} />}
      </View>

      <Animated.View style={[s.how, pop]}>
        {!state && (
          <Text variant="subhead" color={note ? 'text' : 'textMuted'} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.centreText}>
            {note ?? HOW[style]}
          </Text>
        )}
      </Animated.View>
    </SafeAreaView>
  );
}

type EmptyProps = { words: string[]; line: string; mascot?: Mascot; action: string; onAction: () => void };

/** How the voting bonus grows, said by the meter here and by the Board's bar. */
export const explainBonus = () =>
  Alert.alert(
    'Your voting bonus',
    'Up to 100 points on each of your photos today. It grows as you vote: take a proper look, use all five stars, and be fair.',
  );

/** Nothing to vote on, and why, kindly, with the one way on. */
function Empty({ words, line, mascot, action, onAction }: EmptyProps) {
  return (
    <View style={s.empty}>
      <BigWords words={words} variant="displayMedium" mascot={mascot} />
      <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{line}</Text>
      <Button title={action} onPress={onAction} style={s.emptyButton} />
    </View>
  );
}

/** Your bonus so far, 0 to 100, as a number and a bar that fills in orange; each rise rolls in. */
function Bonus({ value, onPress }: { value: number; onPress: () => void }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const fill = useSharedValue(value / 100);
  useEffect(() => {
    fill.set(reduced ? value / 100 : withTiming(value / 100, { duration: 600, easing: motion.ease }));
  }, [value]);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.min(1, Math.max(0, fill.get())) }] }));
  return (
    <Press onPress={onPress} accessibilityLabel={`Your voting bonus, ${value} of 100`} accessibilityHint="Says how it grows" style={s.bonus}>
      <View style={s.bonusLine}>
        <Text variant="label" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>BONUS</Text>
        <LayoutAnimationConfig skipEntering>
          <Animated.View key={value} entering={FadeInDown.duration(motion.swapMs)} exiting={FadeOutUp.duration(motion.swapMs)}>
            <Text variant="title" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.digits}>{`+${value}`}</Text>
          </Animated.View>
        </LayoutAnimationConfig>
      </View>
      <View style={[s.track, { backgroundColor: colors.fill }]}>
        <Animated.View style={[s.fillBar, { backgroundColor: colors.accent }, bar]} />
      </View>
    </Press>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  scrim: { backgroundColor: '#000' },
  sheet: { backgroundColor: videoChrome.bg, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingLeft: space.side - 12, paddingRight: space.side },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  shot: { paddingHorizontal: space.side, minHeight: 64, justifyContent: 'flex-end', paddingBottom: space.m },
  area: { flex: 1, marginHorizontal: space.side - space.s },
  centre: { flex: 1 },
  how: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.side, paddingTop: space.s },
  centreText: { textAlign: 'center' },
  empty: { ...StyleSheet.absoluteFill, justifyContent: 'center', gap: space.l, paddingHorizontal: space.s },
  emptyButton: { marginTop: space.s },
  bonus: { alignItems: 'flex-end', gap: space.xs, minHeight: 44, justifyContent: 'center' },
  bonusLine: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  digits: { fontVariant: ['tabular-nums'] },
  track: { width: 72, height: 4, borderRadius: 2, overflow: 'hidden' },
  fillBar: { width: '100%', height: '100%', borderRadius: 2, transformOrigin: 'left' },
});
