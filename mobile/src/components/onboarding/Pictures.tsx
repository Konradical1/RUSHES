// The live pictures of onboarding: Opening (page 1, the whole screen: today's three), Rating (the under-13 lock), Credit (pages 6
// and 7) and Buzz (page 9, notifications), and Photo, the card they are all made of. Contest.tsx has the contest's
// pictures (pages 2 to 4), Way.tsx where it's made (page 8) and Roll.tsx the camera roll's (page 9).
import { Image, type ImageProps } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { Text as RNText, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo, useLaunching, Wordmark } from '@/components/brand';
import { Card } from '@/components/chrome';
import { Shade } from '@/components/film';
import { SymbolView } from '@/components/Symbol';
import { Button, Text } from '@/components/ui';
import { previews } from '@/data/previews';
import { RESULTS_NOTIFICATION } from '@/lib/contest';
import { land } from '@/lib/feedback';
import { displayType, FIXED_MAX_SCALE, light, motion, OnVideo, radius, shadow, space, type, useTheme, videoChrome } from '@/theme';

// An ordinary day: a dog asleep, pancakes, feet on a desk, laundry. The nature-doc preview is cut from the same scenes.
export const CLIPS = [
  require('../../../assets/clips/clip1.jpg'),
  require('../../../assets/clips/clip2.jpg'),
  require('../../../assets/clips/clip3.jpg'),
  require('../../../assets/clips/clip4.jpg'),
];

const OBJECT = motion.object;

/**
 * `entering` for an object that arrives: it drops a little and settles with one small overshoot. With Reduce Motion
 * the springs do nothing and it only fades in.
 */
export const landing = (delay = 0) => () => {
  'worklet';
  const spring = (to: number) => withDelay(delay, withSpring(to, OBJECT));
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -28 }, { scale: 1.12 }] },
    animations: {
      opacity: withDelay(delay, withTiming(1, { duration: 80, reduceMotion: ReduceMotion.Never }), ReduceMotion.Never),
      transform: [{ translateY: spring(0) }, { scale: spring(1) }],
    },
  };
};

/** The room a page's picture has: it fills what the words and the button leave, and hands its size down once known. */
export function Stage({ children }: { children: (w: number, h: number) => ReactNode }) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  return (
    <View style={s.stage} onLayout={(e) => setBox(e.nativeEvent.layout)}>
      {box && children(box.width, box.height)}
    </View>
  );
}

type Box = { w: number; h: number };

type PhotoProps = {
  source?: ImageProps['source'];
  shade?: boolean; // darkens the bottom half, so words at its foot read on any photo
  tilt?: number; // degrees; dropped with Reduce Motion
  style?: StyleProp<ViewStyle>; // give it a width or a height: it keeps 9:16 unless given an aspectRatio
  children?: ReactNode; // drawn over the photo, on the dark set
};

/**
 * A photo as a card: radius.card, the one shadow by day, a quiet dark frame while it loads. film.tsx's Poster in the
 * new look (Poster is still radius 8 with a shadow of its own).
 */
export function Photo({ source, shade, tilt = 0, style, children }: PhotoProps) {
  const { isDark } = useTheme(); // the page's, outside the OnVideo below: the shadow is by day only
  const reduced = useReducedMotion();
  return (
    <View style={[s.photo, !isDark && shadow, tilt !== 0 && !reduced && { transform: [{ rotate: `${tilt}deg` }] }, style]}>
      <View style={s.photoFrame}>
        {source != null && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={motion.swapMs} />}
        {shade && <Shade />}
        <OnVideo>{children}</OnVideo>
      </View>
    </View>
  );
}

// ---------- page 1: today's three ----------

const MARK = 200; // the wordmark's width; a logo, so not scaled with Dynamic Type
const KINDS = ['A thing', 'A place', 'A moment']; // data/contest.ts KINDS, said here so this file stays free of the store
// Three prints dealt on a table, each a little turned.
const DEAL = [-5, 3, -4];

/**
 * Page 1, the whole screen: the premise before anything else. The wordmark (where the launch animation lands RUSHES),
 * "Three Shots a Day", today's real three as prints still to be taken, and I'm in. The prints land one after another
 * once the launch clears. `words`: today's three shots.
 */
export function Opening({ words, onStart, onReturning }: { words: string[]; onStart: () => void; onReturning: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const open = !useLaunching();
  // Laid out from the start, so the wordmark is already where the launch lands it.
  const late = [lateFade, { opacity: open ? 1 : 0 }];
  return (
    <View style={[StyleSheet.absoluteFill, s.room, { backgroundColor: colors.bg, paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.s }]}>
      <View style={s.openTop}>
        <Wordmark width={MARK} launch />
        <Animated.View style={[s.openWords, late]}>
          <Text variant="hero" accessibilityRole="header" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.middle}>Three Shots a Day</Text>
          <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.middle}>Everyone gets the same three. What will you see?</Text>
        </Animated.View>
      </View>
      <Stage>{(w, h) => open && <Prints w={w} h={h} words={words} />}</Stage>
      <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[s.openFoot, late]}>
        <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.middle}>Shoot them. Enter them. See how you rank.</Text>
        <Button title="I'm in" onPress={onStart} />
        <Button variant="quiet" title="Already playing?" onPress={onReturning} />
      </Animated.View>
    </View>
  );
}

/**
 * Today's three as prints not taken yet, dealt down the page corner over corner: what each is and its words at the
 * top, a camera at the foot. No photo on them: the photo is yours to take.
 */
function Prints({ w, h, words }: Box & { words: string[] }) {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  useEffect(() => {
    land();
  }, []);
  // Each print starts half a print under the one before, so the three are two prints tall.
  const printH = Math.min((w * 0.54 * 4) / 3, (h - space.xl) / 2);
  const printW = (printH * 3) / 4;
  const top = (h - printH * 2) / 2;
  // A word is never broken: the longest one sets the size (Plus Jakarta's letters are about 0.6 em wide).
  const longest = Math.max(...words.flatMap((line) => line.split(' ')).map((word) => word.length));
  const fontSize = Math.min(type.title.fontSize, (printW - space.l * 2) / (longest * 0.6));
  return (
    <View style={StyleSheet.absoluteFill} accessible accessibilityLabel={`Today's three: ${KINDS.map((k, i) => `${k}, ${words[i]}`).join('; ')}.`}>
      {DEAL.map((tilt, i) => (
        <Animated.View key={i} entering={landing(i * 120)} style={[s.dealt, { left: (i * (w - printW)) / 2, top: top + (i * printH) / 2 }]}>
          <View
            style={[
              s.print, !isDark && shadow,
              { width: printW, height: printH, backgroundColor: colors.surface, borderColor: colors.line, transform: [{ rotate: `${reduced ? 0 : tilt}deg` }] },
            ]}
          >
            <View style={s.printWords}>
              <Text variant="label" color="textMuted" allowFontScaling={false}>{KINDS[i].toUpperCase()}</Text>
              <Text variant="title" allowFontScaling={false} style={{ fontSize, lineHeight: fontSize * 1.2 }}>{words[i]}</Text>
            </View>
            <SymbolView name="camera" size={20} tintColor={colors.textMuted} />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

// ---------- the under-13 lock: the 13+ card ----------

/** A plain 13+ card, centred in the room left. `strip` is its second row, a label and a value: the age the wheels say. */
export function Rating({ strip }: { strip: [label: string, value: string] }) {
  const { colors } = useTheme();
  return (
    <View style={s.ratingRoom}>
      <Animated.View
        entering={landing()}
        accessible
        accessibilityLabel={`RUSHES is for 13 and up. ${strip[0]}: ${strip[1] === '?' ? 'not answered yet' : strip[1]}.`}
      >
        <Card>
          <View style={s.ratingRow}>
            <Text variant="hero">13+</Text>
            <Text variant="title" style={s.ratingText}>RUSHES is for people 13 and older</Text>
          </View>
          <View style={[s.ratingStrip, { borderTopColor: colors.line }]}>
            <Text variant="label" color="textMuted">{strip[0].toUpperCase()}</Text>
            <Text variant="title">{strip[1]}</Text>
          </View>
        </Card>
      </Animated.View>
    </View>
  );
}

// ---------- page 9: the 9 pm results ----------

// A fan, back to front: the two at the back sit 0.6 of a phone to each side, a little lower, tilted away. On a wide
// phone their outer edges may run off the screen, like the stacks on Home.
const PHONES = [
  { wallpaper: CLIPS[1], x: -0.6, y: 0.05, tilt: -6 },
  { wallpaper: previews.oneline.poster, x: 0.6, y: 0.05, tilt: 6 },
  { wallpaper: previews.roast.poster, x: 0, y: 0, tilt: 1 },
];

/**
 * Three lock screens at 9 pm, fanned, and the nightly results across all of them: you and your friends get them
 * together. It lands with a haptic as the page does, and the phones shake once (not with Reduce Motion). Sized by the
 * room's height, so a tall phone gets tall lock screens.
 */
export function Buzz({ w, h }: Box) {
  const shake = useSharedValue(0);
  useEffect(() => {
    land();
    const to = (x: number) => withTiming(x, { duration: 45 });
    shake.set(withSequence(to(-4), to(4), to(-3), to(3), to(-1), to(0)));
  }, []);
  const shaking = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  const phoneW = Math.min(w * 0.46, ((h - space.xxl * 2) * 9) / 16);
  const phoneH = (phoneW * 16) / 9;

  return (
    <View style={s.centre} accessible accessibilityLabel={`A notification from RUSHES at 9 pm on three phones: ${RESULTS_NOTIFICATION.title} ${RESULTS_NOTIFICATION.body}`}>
      <Animated.View style={[{ width: phoneW, height: phoneH }, shaking]}>
        {PHONES.map((p, i) => (
          <Photo key={i} source={p.wallpaper} tilt={p.tilt} style={[s.phone, { width: phoneW, left: p.x * phoneW, top: p.y * phoneH }]}>
            <View pointerEvents="none" style={s.dim} />
            <RNText allowFontScaling={false} style={[displayType(phoneW * 0.24), s.clock, { marginTop: phoneH * 0.08 }]}>9:00</RNText>
          </Photo>
        ))}
      </Animated.View>
      {/* Across the fan's lower third. */}
      <Animated.View entering={landing()} style={[s.banner, { marginTop: -phoneH * 0.36 }]}>
        <Card style={s.bannerCard}>
          <View style={s.icon}>
            <Logo height={10} ink={light.text} />
          </View>
          <View style={s.bannerText}>
            <View style={s.bannerTop}>
              <Text variant="subhead" maxFontSizeMultiplier={1.3} style={s.strong}>RUSHES</Text>
              <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3}>now</Text>
            </View>
            <Text variant="subhead" maxFontSizeMultiplier={1.3}>{RESULTS_NOTIFICATION.title} {RESULTS_NOTIFICATION.body}</Text>
          </View>
        </Card>
      </Animated.View>
    </View>
  );
}

// ---------- pages 6 and 7: the name on the poster ----------

/** A photo with the username being typed printed across its foot. */
export function Credit({ name, height, source }: { name: string; height: number; source: number }) {
  const shown = name.slice(0, 20) || 'you';
  return (
    <Animated.View entering={landing()} accessible accessibilityRole="image" accessibilityLabel={`A poster with your username on it: ${shown}.`}>
      <Photo source={source} shade tilt={-2} style={{ height }}>
        <View style={s.credit}>
          {/* Shrinks to fit a small card (a short phone with the keyboard up). */}
          <Text variant="title" numberOfLines={4} adjustsFontSizeToFit allowFontScaling={false}>{shown}</Text>
        </View>
      </Photo>
    </Animated.View>
  );
}

// A CSS transition: outside StyleSheet.create, whose types do not know Reanimated's transition props.
const lateFade = { transitionProperty: 'opacity', transitionDuration: motion.screenMs } as const;

const s = StyleSheet.create({
  stage: { flex: 1 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // The outer view has an opaque fill so iOS can draw its shadow from a path; the inner one does the clipping.
  photo: { aspectRatio: 9 / 16, borderRadius: radius.card, backgroundColor: videoChrome.surface },
  photoFrame: { flex: 1, borderRadius: radius.card, overflow: 'hidden' },

  room: { flex: 1, paddingHorizontal: space.side },
  openTop: { alignItems: 'center', gap: space.xl },
  openWords: { gap: space.s },
  openFoot: { gap: space.s },
  middle: { textAlign: 'center' },
  dealt: { position: 'absolute' },
  // A print: taller than wide, what it is and its words at the top, a camera at the foot.
  print: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.l, justifyContent: 'space-between' },
  printWords: { gap: space.xs },

  ratingRoom: { flex: 1, justifyContent: 'center', paddingHorizontal: space.side },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: space.l, padding: space.l },
  ratingText: { flex: 1 },
  ratingStrip: {
    borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: space.l, paddingVertical: space.m,
  },

  phone: { position: 'absolute' },
  // So the clock reads on any wallpaper.
  dim: { ...StyleSheet.absoluteFill, backgroundColor: `${videoChrome.bg}59` },
  clock: { textAlign: 'center', color: videoChrome.text },
  banner: { alignSelf: 'stretch', marginHorizontal: space.side },
  bannerCard: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m },
  icon: { width: 38, height: 38, borderRadius: radius.tile, backgroundColor: light.bg, alignItems: 'center', justifyContent: 'center' },
  bannerText: { flex: 1, gap: space.xs },
  bannerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  strong: { fontWeight: '600' },

  credit: { position: 'absolute', left: space.m, right: space.m, bottom: space.l }, // clear of the card's corners
});
