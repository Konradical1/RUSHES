// The live pictures beside onboarding's words, for pages 1, 2, 3, 6 and 8. (Page 4 is Roll, 5 is Channels, 7 is Premiere.)
import { useEventListener } from 'expo';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Text as RNText, StyleSheet, View } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';

import { Billing, GenreTag, Poster } from '@/components/film';
import { ReelVideo } from '@/components/ReelVideo';
import { BigWords, Countdown, Press, Text } from '@/components/ui';
import { genre } from '@/data/mock';
import { holdAudio, land } from '@/lib/feedback';
import { displayType, FIXED_MAX_SCALE, motion, radius, space, useTheme, videoChrome } from '@/theme';

// The boring day: a dog asleep, pancakes, feet on a desk, laundry. The nature-doc preview is cut from the same scenes.
const CLIPS = [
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

// ---------- page 1: a boring camera roll is cut into a reel ----------

// Where each photo lands, in poster widths from the centre, back to front. The dog is in front: it is the reel's first shot.
const ROLL = [
  { clip: CLIPS[3], x: -0.56, y: -0.2, tilt: -7 },
  { clip: CLIPS[1], x: 0.54, y: -0.26, tilt: 6 },
  { clip: CLIPS[2], x: -0.24, y: 0.24, tilt: -4 },
  { clip: CLIPS[0], x: 0.26, y: 0.12, tilt: 2 },
];
/** How long the photos have the screen before the cut: the four have landed by about 600 ms, then a beat. */
const ROLL_MS = 1400;

/**
 * Four photos of nothing land as a loose stack, then one hard cut turns them into the nature-doc reel playing in a
 * poster: the same scenes, now narrated. It loops. Muted until the speaker is tapped (video sound ignores the silent
 * switch, so a first launch must not make any).
 */
export function Cover({ w, h }: Box) {
  const [phase, setPhase] = useState<'roll' | 'reel'>('roll');
  const [sound, setSound] = useState(false);
  const player = useVideoPlayer(genre.nature.video, (p) => {
    p.muted = true;
  });
  useEventListener(player, 'playToEnd', () => setPhase('roll'));

  useEffect(() => {
    if (phase === 'roll') {
      player.currentTime = 0; // rewound behind the photos, so the cut lands on a frame, not on an empty poster
      // An edit point, not an animation: the photos get a beat on screen, then the cut.
      const cut = setTimeout(() => setPhase('reel'), ROLL_MS);
      return () => clearTimeout(cut);
    }
    player.play();
    // expo-video pauses in the background; pick the reel up again on return.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && player.play());
    return () => sub.remove();
  }, [phase]);

  useEffect(() => {
    holdAudio(player, sound);
    return () => holdAudio(player, false);
  }, [sound]);

  const reelW = Math.min(w * 0.7, ((h - space.xl) * 9) / 16);
  const photoW = reelW * 0.58;
  const photoH = (photoW * 16) / 9;

  const reel = phase === 'reel';
  return (
    <View style={s.fill}>
      {/* The reel stays mounted, hidden and paused on its first frame while the photos have the screen. */}
      <View pointerEvents={reel ? 'box-none' : 'none'} accessibilityElementsHidden={!reel} style={[s.centre, !reel && s.hidden]}>
        <Poster source={genre.nature.poster} tilt={-1.5} style={{ width: reelW }}>
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            nativeControls={false}
            allowsVideoFrameAnalysis={false}
            accessibilityLabel="The same day as a nature documentary."
          />
          <GenreTag id="nature" style={s.tag} />
          <Press
            onPress={() => {
              player.muted = sound;
              setSound(!sound);
            }}
            accessibilityLabel={sound ? 'Turn sound off' : 'Turn sound on'}
            style={s.speaker}
          >
            <View style={s.speakerDisc}>
              <SymbolView name={sound ? 'speaker.wave.2.fill' : 'speaker.slash.fill'} size={15} tintColor={videoChrome.text} />
            </View>
          </Press>
        </Poster>
      </View>
      {!reel && (
        <View style={StyleSheet.absoluteFill} accessible accessibilityRole="image" accessibilityLabel="Four photos of a boring day: a dog asleep, pancakes, feet on a desk, laundry.">
          {ROLL.map((p, i) => (
            <Animated.View
              key={i}
              entering={landing(i * 110)}
              style={{ position: 'absolute', left: (w - photoW) / 2 + p.x * photoW, top: (h - photoH) / 2 + p.y * photoW }}
            >
              <Poster source={p.clip} tilt={p.tilt} style={{ width: photoW }} />
            </Animated.View>
          ))}
        </View>
      )}
    </View>
  );
}

// ---------- page 2: film. cut. premiere. ----------

/**
 * The three steps, each a small moving picture beside its word: the day's photos one after another, a finished reel
 * playing, and tonight's countdown running on a poster.
 */
export function Steps({ w, h }: Box) {
  const [clip, setClip] = useState(0);
  // Content on a beat (a new photo every 0.7 s), not an animation.
  useEffect(() => {
    const beat = setInterval(() => setClip((n) => (n + 1) % CLIPS.length), 700);
    return () => clearInterval(beat);
  }, []);

  const posterH = Math.min((h - space.l * 2 - space.s) / 3, 240);
  const posterW = (posterH * 9) / 16;
  const size = w < 400 ? 40 : 48;
  const rows = [
    { word: 'film.', line: 'dumb stuff, all day', picture: <Poster source={CLIPS[clip]} tilt={-2} style={{ height: posterH }} /> },
    {
      word: 'cut.', line: 'we do that part',
      picture: (
        // Not the nature doc: its shots are the photos above, and the two posters would keep showing the same picture.
        <Poster source={genre.recap.poster} tilt={1.5} style={{ height: posterH }}>
          <ReelVideo source={genre.recap.video} active />
        </Poster>
      ),
    },
    {
      word: 'premiere.', line: "9 pm. everyone's at once.",
      picture: (
        <Poster source={genre.story.poster} shade tilt={-1} style={{ height: posterH }}>
          <View style={s.tonight}>
            <Countdown width={posterW - space.m * 2} />
          </View>
        </Poster>
      ),
    },
  ];

  return (
    <View style={s.steps}>
      {rows.map((row, i) => (
        <Animated.View key={row.word} entering={landing(i * 70)} style={s.step}>
          {row.picture}
          <View style={s.stepWords}>
            <BigWords words={[row.word]} size={size} />
            <Text color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>{row.line}</Text>
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

// ---------- page 3: the rating card ----------

/**
 * A film-rating card for the age question, centred in the room it is given and printed as large as that room allows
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
        accessibilityLabel={`Rated 13 and up. ${strip[0]}: ${strip[1] === '?' ? 'not answered yet' : strip[1]}.`}
        style={[s.rating, edge]}
      >
        <View style={s.ratingRow}>
          <View style={[s.ratingMark, edge]}>
            <Billing size={46 * k}>13+</Billing>
          </View>
          <View style={s.ratingText}>
            <Billing size={20 * k}>Contains laundry, pancakes and mild napping</Billing>
          </View>
        </View>
        <View style={[s.ratingStrip, edge]}>
          <Billing size={17 * k}>{strip[0]}</Billing>
          <Billing size={17 * k} color="bulb">{strip[1]}</Billing>
        </View>
      </Animated.View>
    </View>
  );
}

// ---------- page 6: one buzz a day ----------

// A fan, back to front: the two at the back sit 0.6 of a phone to each side, a little lower, tilted away. On a wide
// phone their outer edges may run off the screen, like the stacks on Home.
const PHONES = [
  { wallpaper: CLIPS[1], x: -0.6, y: 0.05, tilt: -6 },
  { wallpaper: genre.oneline.poster, x: 0.6, y: 0.05, tilt: 6 },
  { wallpaper: genre.roast.poster, x: 0, y: 0, tilt: 1 },
];

/**
 * Three lock screens at the same minute, fanned, and one notification across all of them. It lands with a haptic as
 * the page does, and the phones shake once (not with Reduce Motion). Sized by the room's height, so a tall phone gets
 * tall lock screens.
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
    <View style={s.centre} accessible accessibilityLabel="A notification from rushes on three phones at once: film now. two minutes.">
      <Animated.View style={[{ width: phoneW, height: phoneH }, shaking]}>
        {PHONES.map((p, i) => (
          <Poster key={i} source={p.wallpaper} tilt={p.tilt} style={[s.phone, { width: phoneW, left: p.x * phoneW, top: p.y * phoneH }]}>
            <View pointerEvents="none" style={s.dim} />
            <RNText allowFontScaling={false} style={[displayType(phoneW * 0.24), s.clock, { marginTop: phoneH * 0.08 }]}>4:17</RNText>
          </Poster>
        ))}
      </Animated.View>
      {/* Across the fan's lower third. */}
      <Animated.View
        entering={landing()}
        style={[s.banner, { marginTop: -phoneH * 0.36, backgroundColor: colors.surface, borderColor: colors.line, shadowOpacity: isDark ? 0.5 : 0.2 }]}
      >
        <View style={s.icon}>
          <View style={[s.iconDot, { backgroundColor: colors.accent }]} />
        </View>
        <View style={s.bannerText}>
          <View style={s.bannerTop}>
            <Text variant="subhead" maxFontSizeMultiplier={1.3} style={s.strong}>rushes</Text>
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3}>now</Text>
          </View>
          <Text variant="subhead" maxFontSizeMultiplier={1.3}>film now. two minutes.</Text>
        </View>
      </Animated.View>
    </View>
  );
}

// ---------- page 8: the credit ----------

/** A poster whose billing block carries the name being typed. */
export function Credit({ name, height, source }: { name: string; height: number; source: number }) {
  const shown = name.slice(0, 20) || 'nobody';
  return (
    <Animated.View entering={landing()}>
      <Poster source={source} shade tilt={-2} style={{ height }} accessibilityLabel={`A poster. It reads: a ${shown} production.`}>
        <View style={s.credit}>
          <Billing size={Math.max(15, Math.round(height * 0.085))} numberOfLines={4} allowFontScaling={false}>
            A <RNText style={{ color: videoChrome.bulb }}>{shown}</RNText> production
          </Billing>
        </View>
      </Poster>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  stage: { flex: 1 },
  fill: { flex: 1 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },

  tag: { position: 'absolute', left: space.s, top: space.s },
  speaker: { position: 'absolute', right: 0, top: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  speakerDisc: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,17,15,0.6)' },

  steps: { flex: 1, justifyContent: 'center', gap: space.l, paddingHorizontal: space.side },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  stepWords: { flex: 1, gap: space.xs },
  tonight: { position: 'absolute', left: space.m, right: space.m, bottom: space.m, gap: space.s },

  ratingRoom: { flex: 1, justifyContent: 'center', paddingHorizontal: space.side },
  rating: { borderWidth: 2, borderRadius: radius.poster },
  ratingRow: { flexDirection: 'row' },
  ratingMark: { borderRightWidth: 2, paddingHorizontal: space.m, paddingVertical: space.s, justifyContent: 'center' },
  ratingText: { flex: 1, padding: space.m, gap: space.s, justifyContent: 'center' },
  ratingStrip: { borderTopWidth: 2, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.m, paddingVertical: space.s },

  phone: { position: 'absolute' },
  // So the clock reads on any wallpaper.
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,17,15,0.35)' },
  clock: { textAlign: 'center', color: videoChrome.text },
  banner: {
    alignSelf: 'stretch', marginHorizontal: space.side, flexDirection: 'row', alignItems: 'center', gap: space.m,
    padding: space.m, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000', shadowRadius: 16, shadowOffset: { width: 0, height: 8 },
  },
  icon: { width: 38, height: 38, borderRadius: 9, backgroundColor: videoChrome.bg, alignItems: 'center', justifyContent: 'center' },
  iconDot: { width: 14, height: 14, borderRadius: 7 },
  bannerText: { flex: 1, gap: 2 },
  bannerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  strong: { fontWeight: '600' },

  credit: { position: 'absolute', left: space.s, right: space.s, bottom: space.m },
});
