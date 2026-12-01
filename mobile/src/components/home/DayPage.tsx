import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActionSheetIOS, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  interpolate, LayoutAnimationConfig, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';

import { Billing, GenreTag, Glow, Grain, Laurels, Poster, Shade } from '@/components/film';
import { Action, reelIsOut, type Insets } from '@/components/home/ReelPage';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, Countdown, Press, Text, useNow } from '@/components/ui';
import { genre, genres, ME_ID } from '@/data/mock';
import { premiereTime, useReels, useStore } from '@/data/store';
import type { Clip, Demo, Reel, Style } from '@/data/types';
import { land, pop, stamp, tap } from '@/lib/feedback';
import { DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, space, type, useTheme, videoChrome } from '@/theme';

/** Your reel tonight: the genre it was remade in (null: as it was cut) and whether you posted it. */
export type Cut = { style: Style | null; posted: boolean };

type Props = {
  height: number;
  insets: Insets;
  near: boolean;
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  friendsBelow: boolean;
  cut: Cut;
  onCut: (cut: Cut) => void;
};

/** Page 1 of Home: tonight's poster under the countdown, or your reel once it has premiered. */
export function DayPage(props: Props) {
  const { demo } = useStore();
  const reels = useReels();
  const myReel = reelIsOut(demo) ? reels.find((r) => r.userId === ME_ID && r.premiere === 'tonight') : undefined;
  return myReel ? <MyReel reel={myReel} {...props} /> : <Tonight {...props} />;
}

// ---------- before the premiere ----------

const TOP = 56;
type Clock = { to: number; hour: boolean }; // the premiere being counted to, and whether it is under an hour away
const clockOf = (now: number, demo: Demo): Clock => {
  const to = premiereTime(now, demo);
  // Rounded the way formatCountdown rounds, so the page changes mode on the tick the hours group leaves the text.
  return { to, hour: Math.ceil((to - now) / 1000) < 3600 };
};

/**
 * The countdown, glowing, over tonight's poster: today's clips as a fanned stack with the newest in front. Every
 * height here is worked out from the window, so the page fits an iPhone SE and the stack grows with a taller phone.
 */
function Tonight({ height, insets, friendsBelow }: Props) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { demo } = useStore();
  const reduced = useReducedMotion();
  // Told by the Hero, which ticks; this page re-renders only when one of the two changes.
  const [clock, setClock] = useState(() => clockOf(Date.now(), demo));

  const scale = Math.min(fontScale, FIXED_MAX_SCALE);
  const inner = width - 2 * space.side;
  const label = type.subhead.lineHeight * scale + space.xs;
  // The digits fill the width, so they are taller once the hours are gone. The page is laid out for the day; in the
  // last hour the digits grow down over the top of the stack's box and the stack gives way (see Stack).
  const digits = Countdown.height(inner / Countdown.width('00:00:00', 1));
  const squeeze = clock.hour ? Countdown.height(inner / Countdown.width('00:00', 1)) - digits : 0;
  const cast = Math.max(44, 2 * type.subhead.lineHeight * scale);
  const stack = height - insets.top - TOP - label - digits - cast - insets.bottom - 4 * space.l;
  const glow = width * 1.5;

  return (
    <View style={[s.page, { height, backgroundColor: colors.bg, paddingTop: insets.top }]}>
      {/* Behind everything, centred on the digits. In the last hour it breathes. */}
      <Animated.View
        pointerEvents="none"
        style={[s.glow, { left: (width - glow) / 2, top: insets.top + TOP + space.l + label + digits / 2 - glow / 2 }, clock.hour && !reduced && breathe]}
      >
        <Glow size={glow} />
      </Animated.View>
      <TopBar />
      <Hero width={inner} height={label + digits} onClock={setClock} />
      <Stack box={stack} squeeze={squeeze} to={clock.to} />
      <Cast height={cast} friendsBelow={friendsBelow} />
      <Grain />
    </View>
  );
}

// CSS, because nothing drives it: four seconds out, four back, for as long as the last hour lasts.
const breathe = {
  animationName: { from: { opacity: 0.7, transform: [{ scale: 0.94 }] }, to: { opacity: 1, transform: [{ scale: 1.1 }] } },
  animationDuration: 4000,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
} as const;

/** The wordmark (or, over your reel, what it is), the streak, and your avatar, which opens Profile. */
function TopBar({ words = ['rushes.'] }: { words?: string[] }) {
  const { user } = useStore();
  const me = user(ME_ID)!; // always defined for ME_ID
  return (
    <View style={s.top}>
      <BigWords words={words} variant="displaySmall" />
      <View style={s.topRight}>
        <Laurels accessibilityLabel={`${me.streak} ${me.streak === 1 ? 'night' : 'nights'} in a row`}>{`${me.streak} ${me.streak === 1 ? 'night' : 'nights'}`}</Laurels>
        <Press onPress={() => router.push('/profile')} accessibilityLabel="Profile" style={s.hit}>
          <Avatar user={me} size={36} />
        </Press>
      </View>
    </View>
  );
}

// When the hours group goes (or comes back) the digits change size. The new ones start at the old size and grow.
const RESIZE = { duration: motion.screenMs, easing: motion.ease };
const HOUR_TO_DAY = Countdown.width('00:00', 1) / Countdown.width('00:00:00', 1);
function grow() {
  'worklet';
  return { initialValues: { transform: [{ scale: HOUR_TO_DAY }] }, animations: { transform: [{ scale: withTiming(1, RESIZE) }] } };
}
function shrink() {
  'worklet';
  return { initialValues: { transform: [{ scale: 1 / HOUR_TO_DAY }] }, animations: { transform: [{ scale: withTiming(1, RESIZE) }] } };
}

/** The small line and the countdown. The one part of the page that follows the clock. */
function Hero({ width, height, onClock }: { width: number; height: number; onClock: (clock: Clock) => void }) {
  const { demo } = useStore();
  const now = useNow();
  const { to, hour } = clockOf(now, demo);
  useEffect(() => onClock({ to, hour }), [to, hour]);

  return (
    // As tall as the day's digits: the last hour's bigger ones hang out of the bottom of it, over the stack's box.
    <View style={[s.hero, { height }]}>
      <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {new Date(to).getDate() === new Date(now).getDate() ? "tonight's premiere in" : "tomorrow's premiere in"}
      </Text>
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={hour ? 'hour' : 'day'} entering={hour ? grow : shrink} style={s.digits}>
          {/* The old digits leave with their view, at once: the seconds digit must not roll out on its own. */}
          <LayoutAnimationConfig skipExiting>
            <Countdown to={to} width={width} />
          </LayoutAnimationConfig>
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}

// Where a poster sits by depth in the stack: 0 is the front, -1 is a new clip on its way in. x is in poster widths.
const DEPTH = [-1, 0, 1, 2, 3];
const FAN_X = [0, 0, -0.3, 0.33, -0.54];
const FAN_TILT = [-6, 1.5, -5, 6, -7];
const FAN_SCALE = [1.14, 1, 0.94, 0.9, 0.86];
const LAND = motion.object;
// In the last hour the stack moves down and shrinks by what the bigger digits take, with its bottom edge staying put.
const giveWay = { transitionProperty: 'transform', transitionTimingFunction: motion.easeCss } as const;

/** Tonight's poster: the four newest clips fanned out, the newest in front with the title and the credits, and the add button. */
function Stack({ box, squeeze, to }: { box: number; squeeze: number; to: number }) {
  const { width } = useWindowDimensions();
  const { clips } = useStore();
  const reels = useReels();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  // What is shown trails the store while Home is out of sight, so a clip shot in the camera lands when you are back to see it.
  const [shown, setShown] = useState(clips);
  const [old] = useState(() => new Set(clips.map((c) => c.id))); // here from the start: these make no entrance
  useEffect(() => {
    if (!focused || clips === shown) return;
    if (clips.length > shown.length) land();
    setShown(clips);
  }, [focused, clips]);

  const h = Math.min(box - 2 * space.m, (width * 0.7 * 16) / 9);
  const w = (h * 9) / 16;
  const left = (width - w) / 2;
  const top = (box - h) / 2;
  const front = shown.slice(-4).reverse();
  const past = reels.filter((r) => r.userId === ME_ID && r.premiere !== 'tonight').slice(0, 2);

  return (
    <Animated.View
      style={[
        s.stack,
        giveWay,
        { height: box, transform: [{ translateY: squeeze / 2 }, { scale: 1 - squeeze / box }], transitionDuration: reduced ? 0 : motion.screenMs },
      ]}
    >
      {front.map((clip, depth) => (
        <Card key={clip.id} clip={clip} depth={depth} enter={!old.has(clip.id)} w={w} style={{ left, top }}>
          {depth === 0 && <Printed w={w} to={to} count={shown.length} />}
        </Card>
      ))}
      {/* No clips yet: tonight's poster is printed and waiting for its picture, on top of your last two premieres. */}
      {front.length === 0 &&
        past.map((r, i) => (
          <Poster
            key={r.id}
            source={r.poster}
            style={[s.card, s.past, { left, top, width: w, transform: [{ translateX: FAN_X[i + 2] * w }, { rotate: `${reduced ? 0 : FAN_TILT[i + 2]}deg` }, { scale: FAN_SCALE[i + 2] }] }]}
          />
        ))}
      {front.length === 0 && (
        <Poster tilt={1.5} style={[s.card, { left, top, width: w }]}>
          <Glow size={w * 2.2} style={s.art} />
          <Text variant="subhead" style={s.waiting} maxFontSizeMultiplier={1}>this poster needs a picture.{'\n'}film something. anything.</Text>
          <Printed w={w} to={to} count={0} />
        </Poster>
      )}
      <Press
        onPress={() => router.navigate('/camera')}
        accessibilityLabel="Open camera"
        accessibilityHint="Adds a clip to tonight's reel"
        style={[s.add, { left: left + w - 38, top: top + h - 56 - h * 0.06 }]}
      >
        <SymbolView name="plus" size={26} weight="bold" tintColor={videoChrome.onAccent} />
      </Press>
    </Animated.View>
  );
}

/** One clip in the stack. It springs to wherever its depth puts it, so a new clip pushes the others back. */
function Card({ clip, depth, enter, w, style, children }: { clip: Clip; depth: number; enter: boolean; w: number; style: { left: number; top: number }; children: ReactNode }) {
  const reduced = useReducedMotion();
  const video = clip.kind === 'video';
  const frame = useFirstFrame(video ? clip.uri : null);
  const at = useSharedValue(enter ? -1 : depth);
  useEffect(() => {
    at.set(withSpring(depth, LAND));
  }, [at, depth]);
  const placed = useAnimatedStyle(() => ({
    opacity: interpolate(at.get(), [-1, -0.7], [0, 1], 'clamp'),
    transform: [
      { translateX: interpolate(at.get(), DEPTH, FAN_X) * w },
      { translateY: interpolate(at.get(), [-1, 0], [w * 0.4, 0], 'clamp') },
      { rotate: `${reduced ? 0 : interpolate(at.get(), DEPTH, FAN_TILT)}deg` },
      { scale: interpolate(at.get(), DEPTH, FAN_SCALE) },
    ],
  }));
  const time = new Date(clip.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    // Drawn once into a bitmap with a clear margin, so the tilted edges come out smooth and a moving card costs nothing.
    <Animated.View shouldRasterizeIOS style={[s.card, s.margin, style, { zIndex: 4 - depth }, placed]}>
      <Poster style={{ width: w }} accessibilityLabel={`${depth === 0 ? "Tonight's poster, newest clip: " : ''}${video ? 'video' : 'photo'}, ${time}`}>
        <Image source={video ? (frame ?? null) : clip.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
        {children}
      </Poster>
    </Animated.View>
  );
}

/** What is printed on the front poster: the line across the top, the day as the title, and the credits, all from real data. */
function Printed({ w, to, count }: { w: number; to: number; count: number }) {
  const { friends, user } = useStore();
  const day = new Date(to).toLocaleDateString(undefined, { weekday: 'long' }).toLowerCase();
  const names = castNames(friends.filter((f) => f.clipsToday > 0).map((f) => f.username));
  const starring = count === 0 ? 'nobody yet' : `${count} ${count === 1 ? 'clip' : 'clips'} of nothing`;
  const { fontScale } = useWindowDimensions();
  const pad = Math.round(w * 0.07);
  // As big as the poster allows, and a long day ("wednesday.") still fits on one line at any text size: the
  // title grows with Dynamic Type up to DISPLAY_MAX_SCALE, so it is set that much smaller to start with.
  const title = Math.min(w * 0.21, (w - 2 * pad) / (0.57 * (day.length + 0.6))) / Math.min(fontScale, DISPLAY_MAX_SCALE);
  return (
    <>
      <Shade from="top" height="20%" />
      <Shade />
      <View style={[s.topLine, { top: pad }]}>
        <Laurels size={15}>world premiere 9 pm</Laurels>
      </View>
      <View style={[s.printed, { left: pad, right: pad, bottom: pad }]}>
        <BigWords words={[`${day}.`]} size={title} />
        {/* Clear of the add button, which sits on the poster's bottom right corner. Printed at the poster's size:
            the cast line under the stack and the poster's label carry the same names at the reader's text size. */}
        <Billing size={15} numberOfLines={6} maxFontSizeMultiplier={1} style={s.credits}>
          A {user(ME_ID)!.username} production starring {starring}{names ? ` with ${names}` : ''}
        </Billing>
      </View>
    </>
  );
}

/** "maya", "maya and jun", "maya, jun and 3 more": the names the cast line and the poster's credits both print. */
const castNames = (names: string[]) => (names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(' and '));

/** Who else is in tonight, and where last night's reels are. */
function Cast({ height, friendsBelow }: { height: number; friendsBelow: boolean }) {
  const { colors } = useTheme();
  const { friends, demo } = useStore();
  const cast = friends.filter((f) => f.clipsToday > 0);
  const line =
    cast.length === 0 ? "nobody's filmed yet. you could be first."
    : `${castNames(cast.map((f) => f.username))} ${cast.length === 1 ? 'is' : 'are'} in tonight.`;
  const below = demo.afterPremiere ? "tonight's reels below" : "last night's reels below";
  // The first line shrinks to fit a small phone at large text sizes. The second is shrunk as far (cap height against
  // cap height), so it never outweighs the first. iOS can't shrink two lines of one text together: it never counts
  // a line after a line break as cut off.
  const [firstCap, setFirstCap] = useState(1);
  const [secondCap, setSecondCap] = useState(1);
  return (
    <View style={[s.cast, { height }]} accessible accessibilityLabel={friendsBelow ? `${line} Swipe up for ${below.replace(' below', '')}.` : line}>
      <View style={s.faces}>
        {cast.slice(0, 3).map((f, i) => (
          <View key={f.id} style={[s.face, i > 0 && s.overlap, { borderColor: colors.bg }]}>
            <Avatar user={f} size={28} />
          </View>
        ))}
      </View>
      <View style={s.grow}>
        <Text
          variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}
          onTextLayout={(e) => setFirstCap(e.nativeEvent.lines[0]?.capHeight || 1)}
        >
          {line}
        </Text>
        {friendsBelow && (
          <Text
            variant="subhead" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}
            onTextLayout={(e) => setSecondCap(e.nativeEvent.lines[0]?.capHeight || 1)}
            style={[s.follow, { transform: [{ scale: Math.min(1, firstCap / secondCap) }] }]}
          >
            {below}
          </Text>
        )}
      </View>
    </View>
  );
}

// ---------- after the premiere ----------

// The stamp is on the reel in the frame Post is pressed, a little large, and settles like something with weight.
const STAMP_FROM = 1.35;
function stampIn() {
  'worklet';
  return { initialValues: { transform: [{ scale: STAMP_FROM }] }, animations: { transform: [{ scale: withSpring(1, LAND) }] } };
}

/** Your reel, full screen, with Remake and Post. Remake swaps in another genre's cut. Posting stamps it, at once. */
function MyReel({ reel, height, insets, near, active, muted, onToggleMute, friendsBelow, cut, onCut }: Props & { reel: Reel }) {
  const reduced = useReducedMotion();
  const g = genre[cut.style ?? reel.style];

  const remake = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Remake in another genre', options: [...genres.map((x) => x.name), 'Cancel'], cancelButtonIndex: genres.length },
      (i) => {
        if (i >= genres.length) return;
        pop();
        onCut({ style: genres[i].id, posted: false });
      },
    );
  const post = () => {
    stamp();
    onCut({ ...cut, posted: true });
    AccessibilityInfo.announceForAccessibility('Posted');
  };

  return (
    <OnVideo>
      <View style={[s.page, { height, backgroundColor: videoChrome.bg }]}>
        <Image source={g.poster} style={StyleSheet.absoluteFill} contentFit="cover" />
        {near && <ReelVideo key={g.id} source={g.video} poster={g.poster} active={active} muted={muted} />}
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
        {/* Down past the genre tag row, so "premiered tonight" reads over a bright sky. */}
        <Shade from="top" height={insets.top + TOP + 96} />
        <Shade height="42%" />
        <View pointerEvents="box-none" style={[s.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom + space.l }]}>
          {/* Everything but the two buttons rides at the top, so the bottom stays under the band where reels burn in
              their captions (down to about 76% of the frame), on an iPhone SE too. */}
          <TopBar words={['your', 'reel.']} />
          <View style={s.mineTop}>
            <View style={[s.tagRow, s.mineTag]}>
              <GenreTag id={g.id} />
              <Text variant="subhead" style={s.onVideo} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>premiered tonight</Text>
            </View>
            <View style={s.sound}>
              <Action icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggleMute} />
            </View>
          </View>
          <View pointerEvents="box-none" style={s.grow}>
            {/* Mounted with the page, so a stamp already there when you scroll back up does not land again. */}
            <LayoutAnimationConfig skipEntering>
              {cut.posted && (
                <View pointerEvents="none" style={[s.stampAt, !reduced && s.stampTilt]} accessible accessibilityLabel="Posted">
                  <Animated.View entering={stampIn} style={s.stamp}>
                    <Billing size={44} color="accent">Posted</Billing>
                  </Animated.View>
                </View>
              )}
            </LayoutAnimationConfig>
          </View>
          <View style={s.mine}>
            <Button variant="quiet" title="Remake" onPress={remake} accessibilityHint="Pick another genre" style={s.remake} />
            {cut.posted ? (
              <View style={s.posted}>
                <Text variant="subhead" style={[s.onVideo, s.right]} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
                  {friendsBelow ? "it's out. the rest are below" : "it's out. nobody else filmed today."}
                </Text>
                {friendsBelow && <SymbolView name="chevron.down" size={13} weight="semibold" tintColor={videoChrome.text} />}
              </View>
            ) : (
              <Button title="Post" onPress={post} style={s.grow} />
            )}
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
  glow: { position: 'absolute' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: TOP },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  hero: { marginTop: space.l, gap: space.xs },
  digits: { alignSelf: 'flex-start', transformOrigin: 'left top' },
  stack: { marginTop: space.l, marginHorizontal: -space.side },
  card: { position: 'absolute' },
  margin: { padding: 2, margin: -2 },
  art: { position: 'absolute', alignSelf: 'center', top: '-12%' },
  past: { opacity: 0.5 },
  // In the band between the line across the top and the title block, on the smallest poster too.
  waiting: { position: 'absolute', left: space.m, right: space.m, top: '20%', textAlign: 'center', color: `${videoChrome.text}CC` },
  topLine: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  printed: { position: 'absolute', gap: space.xs },
  credits: { paddingRight: 28 },
  follow: { transformOrigin: 'left' },
  add: {
    position: 'absolute', zIndex: 5, width: 56, height: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: videoChrome.accent, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 6 },
  },
  cast: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l },
  faces: { flexDirection: 'row' },
  face: { borderRadius: radius.pill, borderWidth: 2 },
  overlap: { marginLeft: -12 },
  // The speaker sits where it does on a friend's reel; the tag drops to its height (the icon is 23 pt down its step).
  sound: { marginRight: -space.m },
  mineTag: { marginTop: space.m },
  stampAt: { position: 'absolute', right: space.xs, top: '26%' },
  stampTilt: { transform: [{ rotate: '-8deg' }] },
  stamp: { borderWidth: 3, borderColor: videoChrome.accent, borderRadius: radius.poster, paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.m },
  mineTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  mine: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1 },
  // On video a second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
  onVideo: { color: `${videoChrome.text}CC` },
  // The label, not its 44 pt tap area, sits on the left margin.
  remake: { marginLeft: -space.m },
  right: { textAlign: 'right', flexShrink: 1 },
  posted: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.s },
});
