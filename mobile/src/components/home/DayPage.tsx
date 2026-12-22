import { ProfileShortcut } from '@/components/ProfileShortcut';
import { Four } from '@/components/gold/Four';
import { visit } from '@/components/gold/CrewKit';
import { useGold } from '@/data/gold';
import { File as MotionFile } from 'expo-file-system';
import { Ghost as LoadingGhost, Bone } from '@/components/Ghost';
import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Alert, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing, Extrapolation, FadeIn, FadeOutUp, interpolate, LayoutAnimationConfig, useAnimatedStyle,
  useReducedMotion, useSharedValue, withDelay, withSpring, withTiming, type EntryAnimationsValues, type SharedValue,
} from 'react-native-reanimated';

import { Header, useTabAgain } from '@/components/chrome';
import type { PullLogo } from '@/components/Pull';
import { Shade } from '@/components/film';
import { AddFriends, PostButton, PostStamp, usePost } from '@/components/home/Post';
import { GAP, Ghost, kindOf, RollPanel, useRoll, type Entering } from '@/components/home/Roll';
import { useTicket } from '@/components/home/Ticket';
import { EnterPanel } from '@/components/home/Scrubber';
import { castHeight, FriendRings, Pips, rowOf, ShotDeck, type CardAct } from '@/components/home/Shots';
import { aimAt, aimed, drop, retry, send, unaim, useEntered, type Still } from '@/components/home/still';
import {
  Action, FirstComment, MusicCredit, NOT_LOADED, Pill, Reactions, SeenBy, useLoad, useNote, useOwnReel, type Insets,
} from '@/components/home/ReelPage';
import { ReelVideo } from '@/components/ReelVideo';
import { spot } from '@/components/Tutorial';
import { BigWords, Button, clockNow, Countdown, Flame, Press, setDevClock, Text, useNow } from '@/components/ui';
import { codeWords, troubleWords, useContest, type Slot } from '@/data/contest';
import { useShots } from '@/data/shots';
import { DEV_TOOLS, reelTime, useReels, useStore } from '@/data/store';
import type { Job, Reel } from '@/data/types';
import { closesAt, contestDay } from '@/lib/contest';
import { success, tap } from '@/lib/feedback';
import { entryBits } from '@/lib/frames';
import { countBits, hasBit } from '@/lib/shots';
import { useMaking } from '@/lib/making';
import { control, DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, space, type, useTheme, videoChrome } from '@/theme';

type Props = {
  height: number;
  insets: Insets;
  near: boolean;
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  friendsBelow: boolean;
  /** Today's camera roll opened or closed on your day's page: the pager holds still while it is open. */
  onRoll?: (open: boolean) => void;
  /** Home's pull to refresh borrows the header's logo (usePullLogo). */
  logo?: PullLogo;
};

const MAKING: Job['status'][] = ['uploading', 'queued', 'running'];

/**
 * Your reel of today (of me.devDay when dev tools set one), and whether a reel is being made. Home reads it too, for
 * the status bar. The daily one; until there is one, a first reel made that day (onboarding's), which a remake
 * replaces in place just as it would the daily one.
 */
export function useDay() {
  const { me, job, roll } = useStore();
  const reels = useReels();
  // Dev tools only: a release build ignores a Home state a dev build left saved on this phone.
  const devHome = DEV_TOOLS ? me.devHome : undefined;
  useEffect(() => setDevClock(devHome ? DEV_CLOCK[devHome] : null), [devHome]);
  const mine = devHome ? [] : reels.filter((r) => r.userId === me.id && r.day === roll.day);
  const reel = mine.find((r) => r.kind === 'daily') ?? mine.find((r) => r.kind === 'first');
  // A finished job whose reel the store is still fetching counts as making, so the make button doesn't flash back.
  const making = !!job && (MAKING.includes(job.status) || (job.status === 'done' && !!job.reelId && !reels.some((r) => r.id === job.reelId)));
  return { reel, making };
}

// Dev tools (Profile > dev > Home shows): the time of day each choice moves the clock to, in minutes.
const DEV_CLOCK = { countdown: 15 * 60, hour: 20 * 60 + 40, nine: 20 * 60 + 59 + 50 / 60, ready: 21 * 60 + 30 };

/**
 * Page 1 of Home: your day (today's three, the countdown to 9 pm, Make my reel), the reel being made, or your reel once
 * it exists. `only`: while the contest is open Home shows your day and your reel as two pages, so the three shots stay
 * reachable after the reel is made; `onSeeReel` then takes the day's button down to the reel.
 */
export function DayPage({ only, onSeeReel, ...props }: Props & { only?: 'day' | 'reel'; onSeeReel?: () => void }) {
  const { reel, making } = useDay();
  const showReel = only ? only === 'reel' : !!reel && !making;
  return showReel && reel ? <MyReel reel={reel} {...props} />
    : <Day {...props} making={making} onSeeReel={reel && !making ? onSeeReel : undefined} />;
}

// ---------- your day ----------

const TOP = 56;
const HEADER_ROW = 44; // the Header's row (chrome.tsx)
const BUTTON = control.main;
const FEW_CLIPS = 6; // fewer going in, and Make my reel first offers clips from other days
/** Before 9 pm New York: the 9 pm being counted to is today's contest day's. */
const isEarly = (to: number) => to === closesAt(contestDay(clockNow()));

const DIGITS = 28;
/** The countdown's column: 28 pt digits with the hours showing, and a little air. */
const COLUMN = Math.ceil(Countdown.width('00:00:00', DIGITS)) + 4;
/** The row under the deck: tall enough for the small line and the countdown, or two lines of words while making. */
const underHeight = (scale: number) => Math.max(44, Math.ceil(type.subhead.lineHeight * scale) + space.xs + Math.ceil(DIGITS * 1.2 * Math.min(scale, DISPLAY_MAX_SCALE)));

/**
 * Your day as three shots, the day's photo contest: the header (the date the three are of, your picture), the deck of
 * today's three (a thing, a place, a moment; a card takes the photo you enter for it, then its score and the judge's
 * line), under it the countdown to 9 pm, the pager's dots and the way into today's camera roll, then your friends in
 * their rings, then the button: Film the shot in
 * front until all three are in (or it is 9), Make my reel after. A reel can be made at any time; before the three are
 * in, the app asks first. While a reel is being made, the countdown gives way to how far it has got. Every height is
 * worked out from the window, and the deck takes what the rest leaves, so the page fits an iPhone SE and the cards
 * grow with a taller phone.
 */
function Day({ height, insets, active, making, onRoll, onSeeReel, logo }: Props & { making: boolean; onSeeReel?: () => void }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { me, roll, friends, addFromRoll, loaded, error } = useStore();
  const shots = useShots(); // the reel's picks: a clip entered for a shot is that shot in tonight's reel too
  const contest = useContest();
  const cards = useEntered(contest.mine);
  // In for a shot: sent or on its way, not refused. The pips, your ring and the Film button go by it.
  const bits = entryBits(cards.map((c) => (c.pending?.state === 'sending' ? { status: 'scoring' } : c.entry)));
  const live = contest.open; // a dev build stays open after 9 pm New York, as the server does for a dev account
  /** Why a shot takes no photo now, or null. */
  const why = (i: number) => {
    const c = cards[i];
    return !live ? codeWords('closed')
      // Your entries didn't load: entering now could swap out one you can't see.
      : contest.failed ? troubleWords(contest.failed)
      : c.pending?.state === 'sending' ? 'that one is still on its way.'
      : c.entry && !c.entry.swapsLeft ? codeWords('no_swaps')
      : null;
  };
  const [front, setFront] = useState(0);
  const focused = useIsFocused();
  // On screen: the page in front and Home not under another tab or screen. The slow loops pause otherwise.
  const awake = active && focused;
  // The 9 pm counted to. Told by the Hero, which ticks; this page re-renders only when it changes.
  const [to, setTo] = useState(() => reelTime(clockNow()));
  // Until your reels have arrived, Make my reel waits: your reel may be a second away.
  const waiting = !loaded && !error;

  const scale = Math.min(fontScale, FIXED_MAX_SCALE);
  // The header's height: its row, its caps line and their space, until it has been measured (its line can wrap at large text).
  const [head, setHead] = useState(() => 2 * space.s + HEADER_ROW + Math.ceil(type.label.lineHeight * scale));
  const under = underHeight(scale);
  const cast = castHeight(scale);
  // The deck's top: under the header and the deck's own top margin (Shots.tsx s.deck).
  const deckTop = insets.top + head + space.l;
  const gold = useGold();
  const crew = gold.data.crews.find(c=>c.id===gold.selected) ?? gold.data.crews[0];
  const fourth = !making && crew && (crew.prompt || crew.host===me.id) ? crew : undefined;
  const room = height - deckTop - under - cast - BUTTON - insets.bottom - 4 * space.l;
  const fullRow = !!fourth && room >= 344 && scale <= 1.25;
  const viewer = room - (fullRow ? 59 : 0);
  const goFourth=()=>{if(fourth)visit(fourth.prompt?'fourth':'editor',fourth.id);};
  // Today's camera roll opens in this page: the cards go to a row where the deck's top was, the grid comes up under it.
  const row = rowOf(width, viewer);
  const mode = useRoll({
    words: contest.words,
    // The grid tags a clip with the shot it went in for (the reel's pick for a shot you have in).
    slotOf: (id) => shots.clips.findIndex((c, i) => c?.id === id && hasBit(bits, i)),
    why,
    zones: [0, 1, 2].map((i) => ({ x: space.side + i * (row.w + GAP), y: deckTop, w: row.w, h: row.h })),
    onChange: onRoll,
  });
  useTabAgain('index', () => mode.open && mode.hide()); // Home pressed while Home is showing: the roll goes back down
  const panelTop = deckTop + row.h + space.m;
  const early = isEarly(to);
  // You deleted this day's reel: its done job still counts on the server, so no other is made of it.
  const spent = !making && me.spentDay === roll.day;
  const seeing = me.savePictures === false || roll.items.length > 0 || roll.access === 'all' || roll.access === 'limited';
  // Clips to make it from, and nothing in the way: after 9 the page lights up (see useLit).
  const primed = !making && !spent && !onSeeReel && roll.items.length > 0 && seeing;
  const ready = primed && !early;
  const lit = useLit(ready, awake);
  // The shot the main button films: the one in front, or the next with nothing in.
  const wants = (i: number) => !hasBit(bits, i) && !why(i);
  const next = wants(front) ? front : [0, 1, 2].findIndex(wants);
  const left = 3 - countBits(bits);
  // Before 9 with shots to go, the main button films; Make my reel is the small one beside it.
  const filming = next >= 0 && !ready;
  // The style pick opens by growing its button out of this one, so it is told where this one is on the screen.
  const action = useRef<ComponentRef<typeof View>>(null);
  const open = () => {
    const r = action.current?.getBoundingClientRect();
    const from = r && [r.x, r.y, r.width - BUTTON - space.m, r.height].map(Math.round).join(',');
    router.navigate({ pathname: '/style', params: from ? { from } : {} });
  };
  // A thin day is offered clips from any other day first.
  const pick = () => {
    const n = roll.picked.length;
    if (n >= FEW_CLIPS) return open();
    // The style pick opens after the picker whatever came back: a cancel or nothing new must not drop you on Home.
    const add = async () => {
      await addFromRoll();
      open();
    };
    Alert.alert(
      n ? `Only ${n} ${n === 1 ? 'clip' : 'clips'} today` : 'Nothing from today yet',
      'Add a few more from your camera roll?',
      [
        { text: 'Add from camera roll', onPress: add, isPreferred: true },
        ...(n ? [{ text: 'Make it anyway', onPress: open }] : []),
        { text: 'Cancel', style: 'cancel' as const },
      ],
    );
  };
  const film = (slot: number) => {
    aimAt(slot as Slot); // the contest: the capture comes back here, up large for this shot
    router.navigate('/camera');
  };
  // A capture made for a shot (above, or the roll's "Shoot it now") arrives in the roll: up large here, to be entered.
  useEffect(() => {
    const a = aimed();
    const got = a?.captured && [...shots.today].reverse().find((i) => i.at >= a.since);
    if (!a || !got) return;
    unaim();
    mode.enter(a.slot, got, a.motion);
  }, [shots.today]);
  // "Enter it": the reel takes the clip as that shot, the roll goes back down, and the card shows it sending.
  const enter = (at: Entering, still: Still) => {
    shots.put(at.slot, at.item.id);
    mode.hide();
    const clip = still.motionUri;
    void send(at.slot, still, at.item.at).then(async result => {
      if (!clip) return;
      if (result.ok && !contest.pretend) {
        if (!await gold.post(clip, {entry:result.entry.id})) {
          Alert.alert('Your still went in', 'The clip didn’t upload. Your photo will still be scored.');
        }
      }
      try { new MotionFile(clip).delete(); } catch {}
    });
  };
  const ticket = useTicket();
  const onAct = (i: number, act: CardAct) => {
    const entry = cards[i].entry;
    if (act === 'share') return void (entry && ticket.share({ entry, kind: kindOf(i), words: contest.words[i], day: contest.day, name: me.username }));
    if (act === 'retry') return void retry(i as Slot);
    if (act === 'drop' || cards[i].pending?.state === 'failed') drop(i as Slot);
    if (act === 'swap') mode.show(i);
  };
  // A tap on a card: one with nothing in opens today's roll for it; one with a photo in keeps it (Swap is on the card).
  const onOpen = (i: number) => {
    if (mode.open) return mode.slotTap(i);
    const c = cards[i];
    if (!c.pending && (!c.entry || c.entry.status === 'refused' || c.entry.hidden || c.entry.stalled) && !why(i)) mode.show(i);
  };
  // Never blocked, but asked: the reel is better with the three in it.
  const makeEarly = () =>
    Alert.alert(
      left === 3 ? "None of today's three yet" : `${left} of today's three to go`,
      'Your reel is built around them. Get them in first?',
      [
        { text: 'Keep filming', onPress: () => film(next), isPreferred: true },
        { text: 'Make it anyway', onPress: pick },
        { text: 'Cancel', style: 'cancel' as const },
      ],
    );
  const words = contest.words[next] ?? '';

  return (
    <View style={[s.page, { height, backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View onLayout={(e) => setHead(Math.round(e.nativeEvent.layout.height))} style={s.head}>
        <Header launch logo={logo} right={<ProfileShortcut />} />
      </View>
      {contest.loading ? <View style={{ height: viewer, marginTop: space.l, justifyContent: 'center' }}>
        <LoadingGhost label="Loading your shots"><View style={{ alignItems: 'center' }}><Bone w="69%" h={Math.max(1, viewer)} r={radius.card} /></View></LoadingGhost>
      </View> : <ShotDeck
        h={viewer} words={contest.words} cards={cards} got={shots.got} friends={friends.length} awake={awake} live={live} front={front} onFront={setFront}
        onOpen={onOpen} onShoot={film} onAct={onAct} t={mode.t} open={mode.open} picking={mode.picking} drag={mode.drag}
      />}
      {fourth && fullRow && <Press onPress={goFourth} style={{flexDirection:'row',alignItems:'center',gap:12,height:51,marginTop:8}}>
        <View style={[s.hit,{borderRadius:13,backgroundColor:colors.accent}]}><Four size={25} color={colors.onAccent} /></View>
        <View style={s.grow}><Text variant="button">Fourth Shot</Text><Text variant="caption" numberOfLines={1} color="textMuted">{fourth.name} · {fourth.photos.some(p=>p.uid===me.id)?'Entered':fourth.prompt?'Open until midnight ET':'Set today’s prompt'}</Text></View>
        <SymbolView name="chevron.right" size={15} weight="bold" tintColor={colors.textMuted}/>
      </Press>}
      <View style={[s.under, { height: under }]}>
        {/* The tutorial lights the countdown here, the deck (Shots.tsx) and the Film button below (spot). After 9
            there is no countdown, and the tutorial goes past that step. */}
        <View ref={making || !seeing || !early ? undefined : spot('clock')} collapsable={false} style={s.grow}>
          {making ? <Progress awake={awake} />
            : !seeing ? <AccessNote />
            : <Hero spent={spent} empty={!roll.items.length} primed={primed} onClock={setTo} />}
        </View>
        <Pips front={front} />
        <View style={[s.grow, {flexDirection:'row',justifyContent:'flex-end',alignItems:'center',gap:6}]}>
          {fourth && !fullRow && <Press onPress={goFourth} accessibilityLabel={'Fourth Shot, '+fourth.name} style={[s.hit,{backgroundColor:colors.accent,borderRadius:14}]}><Four size={25} color={colors.onAccent} /></Press>}
          <Press onPress={() => mode.show()} accessibilityLabel="Today's camera roll" accessibilityHint="Shows every clip from today and which shot each is" style={s.hit}>
            <SymbolView name="square.grid.2x2.fill" size={24} weight="semibold" tintColor={colors.text} />
          </Press>
        </View>
      </View>
      {making ? <MakingNote height={cast} /> : <FriendRings height={cast} bits={bits} />}
      <View ref={action} style={s.action}>
        {/* navigate, not push: a second tap before the next screen is up finds it there instead of opening another. */}
        {making ? (
          <Button
            title="See how it's going"
            onPress={() => router.navigate('/making')}
            accessibilityHint="Shows how far your reel has got"
            style={s.grow}
          />
        ) : !seeing && roll.access === 'none' ? (
          <Button title="Open Settings" onPress={() => Linking.openSettings()} accessibilityHint="Lets RUSHES see your photos" style={s.grow} />
        ) : !seeing && roll.access === 'undetermined' ? (
          <Button title="Continue" onPress={roll.askAccess} accessibilityHint="Lets RUSHES see today's photos and videos" style={s.grow} />
        ) : spent ? (
          <Button title="New reel tomorrow" onPress={() => {}} disabled style={s.grow} />
        ) : filming ? (
          <View ref={spot('film')} collapsable={false} style={s.grow}>
          <Button
            // Beside "Make now" the button is half as wide: longer words would wrap and be cut, so they give way to the number.
            title={words.length > (seeing && !onSeeReel ? 12 : 24) ? `Film shot ${next + 1}` : `Film ${words}`}
            onPress={() => film(next)}
            accessibilityHint="Opens the camera; what you take next comes back here to enter for this shot"
          />
          </View>
        ) : onSeeReel ? (
          <Button title="See your reel" onPress={onSeeReel} accessibilityHint="Your reel of today is the next page down" style={s.grow} />
        ) : !roll.items.length ? (
          // With limited access nothing new shows up until it is picked, so an empty day needs the picker, not the camera.
          roll.access === 'limited'
            ? <Button title="Pick today's photos" onPress={roll.pickMore} style={s.grow} />
            : <Button title="Film something" onPress={() => router.navigate('/camera')} accessibilityHint="Opens the camera" style={s.grow} />
        ) : (
          <View style={s.grow}>
            {ready && <Halo lit={lit} awake={awake} />}
            <Button title={early ? 'Make it early' : 'Make my reel'} onPress={pick} disabled={waiting} accessibilityHint="Pick a style first" />
          </View>
        )}
        {filming && !making && !spent && !onSeeReel && seeing ? (
          // The reel is never locked, even with nothing in the roll yet: this makes it now, after asking once. In words,
          // not an icon: it is the way to the app's reel before 9 pm, so it must read as one (App Review, 2026-12-10).
          <Button variant="grey" title="Make now" onPress={makeEarly} disabled={waiting} accessibilityHint={`Makes your reel now. ${left} of today's three shots to go`} style={s.makeNow} />
        ) : !making && seeing && !spent && !filming && roll.items.length > 0 ? (
          <Press onPress={() => router.navigate('/camera')} accessibilityLabel="Open camera" accessibilityHint="Film something for today's reel" style={[s.add, { backgroundColor: colors.fill }]}>
            <SymbolView name="plus" size={24} weight="semibold" tintColor={colors.text} />
          </Press>
        ) : null}
      </View>
      <RollPanel mode={mode} today={shots.today} words={contest.words} top={panelTop} height={height} bottom={insets.bottom} />
      <EnterPanel
        entering={mode.entering} words={contest.words} now={cards.map((c) => c.entry)} top={gold.enabled && mode.entering?.item.kind === 'video' ? insets.top + space.s : panelTop} height={height} bottom={insets.bottom}
        onBack={mode.back} onEnter={enter}
      />
      <Ghost held={mode.held} drag={mode.drag} />
      {ticket.sheet}
    </View>
  );
}

/** Under the deck when RUSHES cannot see the camera roll: why it matters. The shots can still be filmed in the app. */
function AccessNote() {
  const { roll } = useStore();
  return (
    <Text variant="subhead" color="textMuted" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
      {roll.access === 'none' ? "RUSHES can't see your photos. Turn it on in Settings." : "Your reel is made from today's photos and videos."}
    </Text>
  );
}

// ---------- 9 pm: the day is ready ----------

// The turn to 9 takes READY_MS: the countdown gives way to "ready." and Make my reel starts to pulse. Opened after 9,
// all of it is simply there.
const READY_MS = 1800;

/**
 * 0 before 9, 1 after. Turning to 9 on screen it runs up over READY_MS with the success haptic, and VoiceOver says it;
 * opened after 9 it is 1 from the start. Under Reduce Motion it jumps.
 */
function useLit(ready: boolean, awake: boolean) {
  const reduced = useReducedMotion();
  const lit = useSharedValue(ready ? 1 : 0);
  const was = useRef(ready);
  useEffect(() => {
    const turned = ready && !was.current;
    was.current = ready;
    lit.set(reduced || !ready ? +ready : withTiming(1, { duration: READY_MS, easing: Easing.inOut(Easing.quad) }));
    if (turned && awake) {
      success();
      AccessibilityInfo.announceForAccessibility("It's 9. Your day is ready to make.");
    }
  }, [ready]);
  return lit;
}

// A ring leaving Make my reel every 2.2 s, wider and fainter as it goes, so the one thing to do tonight is plain.
const pulse = {
  animationName: {
    from: { opacity: 0.75, transform: [{ scaleX: 1 }, { scaleY: 1 }] },
    to: { opacity: 0, transform: [{ scaleX: 1.06 }, { scaleY: 1.45 }] },
  },
  animationDuration: 2200,
  animationTimingFunction: 'ease-out',
  animationIterationCount: 'infinite',
} as const;

/** After 9: Make my reel's pulsing ring. Comes in last on the turn to 9; still under Reduce Motion (then a plain outline). */
function Halo({ lit, awake }: { lit: SharedValue<number>; awake: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const show = useAnimatedStyle(() => ({ opacity: interpolate(lit.get(), [0.7, 1], [0, 1], Extrapolation.CLAMP) }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, show]}>
      <Animated.View style={[s.halo, { borderColor: colors.accent }, reduced ? s.haloStill : pulse, !awake && paused]} />
    </Animated.View>
  );
}

// Out of sight (another tab, a screen over Home, friends' reels below) a loop holds where it is instead of running unseen.
const paused = { animationPlayState: 'paused' } as const;

/** Over your reel: what it is, the streak, and your picture. */
function TopBar({ words }: { words: string[] }) {
  const { me, user } = useStore();
  const streak = user(me.id)?.streak ?? 0;
  const days = `${streak} ${streak === 1 ? 'day' : 'days'}`;
  return (
    <View style={s.top}>
      <BigWords words={words} variant="displaySmall" />
      <View style={s.topRight}>
        {streak > 0 && <Flame size={18} />}
        {streak > 0 && <Text variant="subhead" maxFontSizeMultiplier={FIXED_MAX_SCALE} accessibilityLabel={`${days} in a row`}>{days}</Text>}
        <ProfileShortcut pictureOnly />
      </View>
    </View>
  );
}

/**
 * The small line and the countdown to 9 pm; after 9, that the day is ready (tonight's reel is there to make, so no
 * countdown to tomorrow's). `spent`: you deleted this day's reel, so neither. The one part of the page that follows the clock.
 */
function Hero({ spent, empty, primed, onClock }: { spent: boolean; empty: boolean; primed: boolean; onClock: (to: number) => void }) {
  const { colors } = useTheme();
  const now = useNow();
  const to = reelTime(now);
  useEffect(() => onClock(to), [to]);
  const after = to !== closesAt(contestDay(now));
  // From its own clock, not the page's `ready`, which hears of 9 pm a render later: no other line flashes between.
  const mode = primed && after ? 'ready' : spent || after ? 'note' : 'count';
  return (
    // Opened after 9 it is just there; on the turn to 9 the countdown lifts away and "ready." lands in its place.
    <LayoutAnimationConfig skipEntering>
      <Animated.View key={mode} entering={mode === 'ready' ? readyIn : FadeIn.duration(motion.screenMs)} exiting={FadeOutUp.duration(motion.screenMs)} style={s.hero}>
        {mode === 'ready' ? (
          <>
            <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
              Tonight's reel is
            </Text>
            <Ready />
          </>
        ) : mode === 'note' ? (
          <Text variant="subhead" color="textMuted" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {spent ? "You deleted today's reel. A new one tomorrow." : empty ? 'Nothing filmed today.' : 'Your day is ready.'}
          </Text>
        ) : (
          <>
            <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
              Your reel in
            </Text>
            <Countdown to={to} width={COLUMN} size={DIGITS} color={colors.text} />
          </>
        )}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

/** "ready." as big as the column allows, whatever the text size (BigWords grows with Dynamic Type, so it is set that much smaller). */
function Ready() {
  const { fontScale } = useWindowDimensions();
  return <BigWords words={['ready.']} size={COLUMN / 3.3 / Math.min(fontScale, DISPLAY_MAX_SCALE)} />;
}

// "ready." lands as an object does: up from small with one overshoot, a beat after the countdown has lifted away.
function readyIn(v: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ scale: 0.4 }, { translateY: 0.3 * v.targetHeight }] },
    animations: {
      opacity: withDelay(260, withTiming(1, { duration: 200 })),
      transform: [
        { scale: withDelay(260, withSpring(1, { stiffness: 260, damping: 14, mass: 1 })) },
        { translateY: withDelay(260, withSpring(0, { stiffness: 260, damping: 20, mass: 1 })) },
      ],
    },
  };
}

/** In the countdown's place while a reel is being made: the step it is on, paced as the making screen paces it. */
function Progress({ awake }: { awake: boolean }) {
  const { words } = useMaking();
  // Said only while this page is on screen: under the making screen that screen says each step itself, and nobody
  // wants it said over a friend's reel.
  useEffect(() => {
    if (awake) AccessibilityInfo.announceForAccessibility(`Making your reel: ${words}`);
  }, [words]);
  return (
    <>
      <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        Making your reel
      </Text>
      <Text variant="subhead" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {words}
      </Text>
    </>
  );
}

/** Under the strip while a reel is being made: whether you can leave, and what was left out and why. */
function MakingNote({ height }: { height: number }) {
  // The making screen's own words: keep the app open while sending, then you can leave; and what was left out.
  const { note, leftOut } = useMaking();
  return (
    <View style={[s.cast, { height }]}>
      <View style={s.grow}>
        <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {note}
        </Text>
        {!!leftOut && (
          <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {leftOut}
          </Text>
        )}
      </View>
    </View>
  );
}

// ---------- your reel ----------

/**
 * Your reel of today, full screen, with Remake, Share, the "…" sheet (Unpost, Edit caption, Save to Photos, Delete:
 * ReelPage useOwnReel) and Post (Post.tsx: the dot flies up into the stamp). Once posted, what friends made of it, as on
 * every reel (ReelPage Reactions, FirstComment) and who saw it (SeenBy).
 */
function MyReel({ reel, height, insets, near, active, muted, onToggleMute, friendsBelow }: Props & { reel: Reel }) {
  const { genre } = useStore();
  const p = usePost(reel);
  const [ended, setEnded] = useState(false); // played through once: Post's ring pulses
  const { video, note } = useNote(reel, true);
  const own = useOwnReel(reel, p.post, note);
  const load = useLoad(reel);

  return (
    <OnVideo>
      <View style={[s.page, { height, backgroundColor: videoChrome.bg }]}>
        {!!reel.posterUrl && <Image source={reel.posterUrl} style={StyleSheet.absoluteFill} contentFit="cover" />}
        {near && !!reel.videoUrl && (
          <ReelVideo
            ref={video} source={reel.videoUrl} poster={reel.posterUrl} active={active} muted={muted} failed={null}
            onError={load.onError} onEnd={() => setEnded(true)}
          />
        )}
        {!reel.videoUrl && !load.failed && <View style={[s.loading, { marginHorizontal: space.side }]}><LoadingGhost label="Loading your reel"><Bone w="100%" h={6} /></LoadingGhost></View>}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            tap();
            onToggleMute();
          }}
          accessibilityRole="button"
          accessibilityLabel={`Your reel, sound ${muted ? 'off' : 'on'}`}
          accessibilityHint={`Turns sound ${muted ? 'on' : 'off'}`}
        />
        {/* Down past the style tag row, so the lines under it read over a bright sky. */}
        <Shade from="top" height={insets.top + TOP + 120} />
        <Shade height="42%" />
        {load.failed && <Pill text={NOT_LOADED} onPress={load.retry} />}
        {own.saved && <Pill text="saved to Photos." />}
        <View pointerEvents="box-none" style={[s.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom + space.l }]}>
          {/* Everything but the buttons rides at the top, so the bottom stays under the band where reels burn in
              their captions (down to about 76% of the frame), on an iPhone SE too. */}
          <TopBar words={['your', 'reel.']} />
          <View style={s.mineTop}>
            <View style={s.mineWords}>
              <Text variant="subhead" style={s.onVideo} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{`${genre(reel.style).name} · today`}</Text>
              {!!reel.title && <Text variant="subhead" style={s.onVideo} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{reel.title}</Text>}
              {!!reel.musicCredit && <MusicCredit credit={reel.musicCredit} />}
            </View>
            <View style={s.side}>
              <Action icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggleMute} />
              <Action icon="square.and.arrow.up" label="Share" busy={own.busy === 'share'} onPress={own.share} />
              <Action icon="ellipsis" label="More for your reel" busy={own.busy === 'save' || own.busy === 'delete'} onPress={own.open} />
            </View>
          </View>
          {/* The stamp stands at a fixed height in here, and the reactions at its foot don't move it. On an iPhone SE at
              the largest text there is still about 30 pt between them. */}
          <View pointerEvents="box-none" style={s.lower}>
            <PostStamp p={p} style={s.stampAt} />
            {p.done && (
              // As on every reel: the first comment (and who saw it) on the left, the heart and comments on the right.
              <Animated.View entering={p.fresh ? FadeIn.duration(motion.screenMs) : undefined} pointerEvents="box-none" style={s.social}>
                <View pointerEvents="box-none" style={s.grow}>
                  <FirstComment reel={reel} />
                  <SeenBy reel={reel} />
                </View>
                <View style={s.side}>
                  <Reactions reel={reel} />
                </View>
              </Animated.View>
            )}
          </View>
          <View style={s.mine}>
            <Button
              variant="quiet"
              title="Remake"
              onPress={() => router.navigate({ pathname: '/style', params: { kind: 'remake' } })}
              accessibilityHint="Makes it again in another style"
              style={s.remake}
            />
            <PostButton
              p={p}
              ended={ended}
              line={friendsBelow ? "Posted. Friends' reels are below" : undefined}
              lineStyle={s.right}
              style={[s.grow, p.done && s.posted]}
            >
              {friendsBelow ? <SymbolView name="chevron.down" size={13} weight="semibold" tintColor={videoChrome.text} /> : p.alone && <AddFriends />}
            </PostButton>
          </View>
        </View>
      </View>
    </OnVideo>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: space.side, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill, paddingHorizontal: space.side },
  grow: { flex: 1 },
  head: { marginHorizontal: -space.side }, // the header brings its own margins
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: TOP },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, // a card's shadow falls below the row
  hero: { gap: space.xs, transformOrigin: 'left bottom' },
  end: { alignItems: 'flex-end' },
  halo: { ...StyleSheet.absoluteFill, borderRadius: radius.pill, borderWidth: 2 },
  haloStill: { opacity: 0.6, transform: [{ scaleX: 1.03 }, { scaleY: 1.2 }] },
  // The second thing to do beside the main button: a grey circle.
  makeNow: { paddingHorizontal: space.l },
  add: { width: BUTTON, height: BUTTON, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  cast: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l },
  // Under the deck: the countdown, the pager's dots in the middle and the way into today's camera roll.
  under: { marginTop: space.l, flexDirection: 'row', alignItems: 'center', gap: space.m },
  action: { marginTop: space.l, height: BUTTON, flexDirection: 'row', alignItems: 'center', gap: space.m },
  loading: { position: 'absolute', top: '48%', left: 0, right: 0, textAlign: 'center' },
  side: { marginRight: -space.m },
  mineTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.s },
  mineWords: { flexShrink: 1, gap: space.xs, marginTop: space.m },
  lower: { flex: 1, justifyContent: 'flex-end' },
  social: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m, marginBottom: space.s },
  stampAt: { position: 'absolute', right: space.xs, top: '26%' },
  mine: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  // On video a second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
  onVideo: { color: `${videoChrome.text}CC` },
  // The label, not its 44 pt tap area, sits on the left margin.
  remake: { marginLeft: -space.m },
  right: { textAlign: 'right' },
  posted: { justifyContent: 'flex-end' },
});
