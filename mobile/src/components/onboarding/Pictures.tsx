// The live pictures of onboarding: Opening (page 1, the whole screen), Rating (the under-13 lock), Credit (pages 6
// and 7) and Buzz (page 8, notifications). Contest.tsx has the contest's pictures (pages 2 to 4) and Roll.tsx the camera
// roll's (page 8). Channels, FirstReel and Roll's Picks and Making were the first reel's pages, gone from onboarding.
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Text as RNText, StyleSheet, View } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo, useLaunching, Wordmark } from '@/components/brand';
import { Caps, Poster, Shade } from '@/components/film';
import { Button, Press, Text } from '@/components/ui';
import { previews } from '@/data/previews';
import { holdAudio, land } from '@/lib/feedback';
import { displayType, FIXED_MAX_SCALE, light, motion, OnVideo, radius, space, useTheme, videoChrome } from '@/theme';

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

// ---------- page 1: the dot becomes the name ----------

const MARK = 240; // the wordmark's width over the reel; a logo, so not scaled with Dynamic Type

/**
 * Page 1, the whole screen: the nature-doc preview, full bleed, with the wordmark, the line (why you would shoot at
 * all) and Get started at its foot. The launch animation (Launch) covers it at first and lands RUSHES on the wordmark here as it clears; the reel
 * starts then, and the line and the button fade in. Muted until the speaker is tapped (video sound ignores the silent
 * switch, so a first launch must not make any).
 */
export function Opening({ onStart }: { onStart: () => void }) {
  const insets = useSafeAreaInsets();
  const open = !useLaunching();
  const [sound, setSound] = useState(false);
  const player = useVideoPlayer(previews.nature.video, (p) => {
    p.muted = true;
    p.loop = true;
  });

  useEffect(() => {
    if (!open) return;
    player.play();
    // expo-video pauses in the background; pick the reel up again on return.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && player.play());
    return () => sub.remove();
  }, [open]);

  useEffect(() => {
    holdAudio(player, sound);
    return () => holdAudio(player, false);
  }, [sound]);

  // Laid out from the start, so the wordmark is already where the launch lands it.
  const late = [lateFade, { opacity: open ? 1 : 0 }];

  return (
    <OnVideo>
      <View style={[StyleSheet.absoluteFill, s.ink]}>
        {/* Paused on its first frame until the launch clears, so the cut lands on a picture. */}
        <Image source={previews.nature.poster} style={StyleSheet.absoluteFill} contentFit="cover" />
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          allowsVideoFrameAnalysis={false}
          accessibilityLabel="A day as a short reel."
        />
        <Shade />
        <View style={[s.room, { paddingTop: insets.top, paddingBottom: insets.bottom + space.s }]}>
          <View style={s.foot}>
            <Wordmark width={MARK} launch />
            <Animated.View style={late}>
              <Text maxFontSizeMultiplier={FIXED_MAX_SCALE} style={s.line}>a quiet camera roll? here's a reason to shoot.</Text>
            </Animated.View>
          </View>
          <Animated.View pointerEvents={open ? 'auto' : 'none'} style={late}>
            <Button title="Get started" onPress={onStart} />
          </Animated.View>
        </View>
        {open && (
          <Press
            onPress={() => {
              player.muted = sound;
              setSound(!sound);
            }}
            accessibilityLabel={sound ? 'Turn sound off' : 'Turn sound on'}
            style={[s.speaker, { top: insets.top, right: space.s }]}
          >
            <View style={s.speakerDisc}>
              <SymbolView name={sound ? 'speaker.wave.2.fill' : 'speaker.slash.fill'} size={15} tintColor={videoChrome.text} />
            </View>
          </Press>
        )}
      </View>
    </OnVideo>
  );
}

// ---------- the under-13 lock: the 13+ card ----------

/**
 * A plain 13+ card for the age question, centred in the room it is given and printed as large as that room allows
 * (about 130 pt tall at k = 1; the width caps it so the strip stays on one line). `strip` is its second row, a label
 * and a value: the age the wheels say.
 */
export function Rating({ w, h, strip }: Box & { strip: [label: string, value: string] }) {
  const { colors } = useTheme();
  const k = Math.max(1, Math.min(h / 190, (w - space.side * 2) / 220));
  const edge = { borderColor: colors.text };
  return (
    <View style={s.ratingRoom}>
      <Animated.View
        entering={landing()}
        accessible
        accessibilityLabel={`RUSHES is for 13 and up. ${strip[0]}: ${strip[1] === '?' ? 'not answered yet' : strip[1]}.`}
        style={[s.rating, edge]}
      >
        <View style={s.ratingRow}>
          <View style={[s.ratingMark, edge]}>
            <Caps size={46 * k}>13+</Caps>
          </View>
          <View style={s.ratingText}>
            <Caps size={20 * k}>RUSHES is for people 13 and older</Caps>
          </View>
        </View>
        <View style={[s.ratingStrip, edge]}>
          <Caps size={17 * k}>{strip[0]}</Caps>
          <Caps size={17 * k} color="bulb">{strip[1]}</Caps>
        </View>
      </Animated.View>
    </View>
  );
}

// ---------- page 8: the 9 pm results ----------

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
  const { colors, isDark } = useTheme();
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
    <View style={s.centre} accessible accessibilityLabel="A notification from RUSHES at 9 pm on three phones: results are in.">
      <Animated.View style={[{ width: phoneW, height: phoneH }, shaking]}>
        {PHONES.map((p, i) => (
          <Poster key={i} source={p.wallpaper} tilt={p.tilt} style={[s.phone, { width: phoneW, left: p.x * phoneW, top: p.y * phoneH }]}>
            <View pointerEvents="none" style={s.dim} />
            <RNText allowFontScaling={false} style={[displayType(phoneW * 0.24), s.clock, { marginTop: phoneH * 0.08 }]}>9:00</RNText>
          </Poster>
        ))}
      </Animated.View>
      {/* Across the fan's lower third. */}
      <Animated.View
        entering={landing()}
        style={[s.banner, { marginTop: -phoneH * 0.36, backgroundColor: colors.surface, borderColor: colors.line, shadowOpacity: isDark ? 0.5 : 0.2 }]}
      >
        <View style={s.icon}>
          <Logo height={10} ink={light.text} />
        </View>
        <View style={s.bannerText}>
          <View style={s.bannerTop}>
            <Text variant="subhead" maxFontSizeMultiplier={1.3} style={s.strong}>rushes</Text>
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3}>now</Text>
          </View>
          <Text variant="subhead" maxFontSizeMultiplier={1.3}>results are in.</Text>
        </View>
      </Animated.View>
    </View>
  );
}

// ---------- pages 6 and 7: the name on the poster ----------

/** A poster with the username being typed printed across its foot. */
export function Credit({ name, height, source }: { name: string; height: number; source: number }) {
  const shown = name.slice(0, 20) || 'you';
  return (
    <Animated.View entering={landing()}>
      <Poster source={source} shade tilt={-2} style={{ height }} accessibilityLabel={`A poster with your username on it: ${shown}.`}>
        <View style={s.credit}>
          <Caps size={Math.max(15, Math.round(height * 0.085))} numberOfLines={4} allowFontScaling={false} color="bulb">
            {shown}
          </Caps>
        </View>
      </Poster>
    </Animated.View>
  );
}

// A CSS transition: outside StyleSheet.create, whose types do not know Reanimated's transition props.
const lateFade = { transitionProperty: 'opacity', transitionDuration: motion.screenMs } as const;

const s = StyleSheet.create({
  stage: { flex: 1 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },

  ink: { backgroundColor: videoChrome.bg },
  room: { flex: 1, paddingHorizontal: space.side },
  foot: { flex: 1, alignItems: 'flex-start', justifyContent: 'flex-end', paddingBottom: space.xl },
  line: { marginTop: space.m },
  speaker: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  speakerDisc: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: `${videoChrome.bg}99` },

  ratingRoom: { flex: 1, justifyContent: 'center', paddingHorizontal: space.side },
  rating: { borderWidth: 2, borderRadius: radius.poster },
  ratingRow: { flexDirection: 'row' },
  ratingMark: { borderRightWidth: 2, paddingHorizontal: space.m, paddingVertical: space.s, justifyContent: 'center' },
  ratingText: { flex: 1, padding: space.m, gap: space.s, justifyContent: 'center' },
  ratingStrip: { borderTopWidth: 2, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.m, paddingVertical: space.s },

  phone: { position: 'absolute' },
  // So the clock reads on any wallpaper.
  dim: { ...StyleSheet.absoluteFill, backgroundColor: `${videoChrome.bg}59` },
  clock: { textAlign: 'center', color: videoChrome.text },
  banner: {
    alignSelf: 'stretch', marginHorizontal: space.side, flexDirection: 'row', alignItems: 'center', gap: space.m,
    padding: space.m, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000', shadowRadius: 16, shadowOffset: { width: 0, height: 8 },
  },
  icon: { width: 38, height: 38, borderRadius: radius.poster, backgroundColor: light.bg, alignItems: 'center', justifyContent: 'center' },
  bannerText: { flex: 1, gap: space.xs },
  bannerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  strong: { fontWeight: '600' },

  credit: { position: 'absolute', left: space.s, right: space.s, bottom: space.m },
});
