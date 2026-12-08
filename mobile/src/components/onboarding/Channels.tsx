import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { createVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Animated, {
  FadeOut, ReduceMotion, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle,
  useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Poster, Shade } from '@/components/film';
import { BigWords, Press, Text } from '@/components/ui';
import type { Genre, Style } from '@/data/types';
import { holdAudio, land, pop, select, tap } from '@/lib/feedback';
import { motion, space, useTheme, videoChrome } from '@/theme';

const GAP = space.m; // between posters
const FADE_MS = 200;
const DOTS = 28; // height of the position indicator
const DOT = 6;
const DOT_PITCH = DOT + space.s;
const PILL = 16; // clear of the next dot
const STAMP = 28;
const OBJECT = motion.object;

// ---------- sound ----------

type Voice = { player: VideoPlayer; gain: number };

/**
 * The picker's players and their volumes. At rest there are three players: the style in focus, playing, and its two
 * neighbours, loaded and paused, so a flip starts at once. A flip crossfades: every frame the new style's gain goes up
 * and the old one's down, on an equal-power curve, over 200 ms; a player that reaches silence is paused. `muted` is never
 * touched (it would change the audio session mid-fade). A style that is still fading out keeps its player until it
 * is silent, so for a moment there can be a fourth. `videos` are the styles' bundled previews in order (a style without
 * one gets no player and is silent); `show` gets the players the posters should display.
 */
function mixer(videos: (number | undefined)[], show: (players: Map<number, VideoPlayer>) => void) {
  const voices = new Map<number, Voice>();
  const retired: VideoPlayer[] = [];
  let on = -1; // the style in focus; -1 once the page is left, and then everything fades out
  let frame = 0;
  let last = 0;
  let done = () => {};

  /** Give the focus and its neighbours a player each, and retire the silent ones further away. */
  const cast = () => {
    for (const [i, v] of voices) {
      if (Math.abs(i - on) <= 1 || v.gain > 0) continue;
      voices.delete(i);
      retired.push(v.player);
    }
    for (const i of [on - 1, on, on + 1]) {
      const video = videos[i];
      if (video == null || voices.has(i)) continue;
      const player = createVideoPlayer(video);
      player.loop = true;
      player.volume = 0;
      voices.set(i, { player, gain: 0 });
    }
    show(new Map([...voices].map(([i, v]) => [i, v.player])));
  };

  /** After the page is left: let go of every player that has reached silence, and report when none is left. */
  const drain = () => {
    for (const [i, v] of voices) {
      if (v.gain > 0) continue;
      voices.delete(i);
      v.player.release();
    }
    if (!voices.size) done();
  };

  const tick = (now: number) => {
    const step = Math.max(0, now - last) / FADE_MS;
    last = now;
    let busy = false;
    let ended = false;
    for (const [i, v] of voices) {
      const to = i === on ? 1 : 0;
      if (v.gain === to) continue;
      v.gain = to ? Math.min(1, v.gain + step) : Math.max(0, v.gain - step);
      v.player.volume = Math.sin((v.gain * Math.PI) / 2); // equal power: the two sides of a fade add up to a steady level
      if (v.gain !== to) busy = true;
      else if (!to) {
        v.player.pause();
        ended = true;
      }
    }
    frame = busy ? requestAnimationFrame(tick) : 0;
    if (ended) (on < 0 ? drain : cast)();
  };
  const run = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  return {
    /** Bring a style into focus: it plays and fades up while whatever was playing fades out. */
    tune(i: number) {
      on = i;
      cast();
      voices.get(i)?.player.play();
      run();
    },
    /** Call once React has committed a new set of players: the retired ones are on no poster any more and are let go. */
    sweep() {
      for (const p of retired.splice(0)) p.release();
    },
    /** The app went to the background (false) or came back (true). */
    wake(active: boolean) {
      if (active) voices.get(on)?.player.play();
      else for (const v of voices.values()) v.player.pause();
    },
    /** The page is gone: fade out what can be heard, then let every player go. `then` runs when the last has stopped. */
    close(then: () => void) {
      on = -1;
      done = then;
      for (const p of retired.splice(0)) p.release();
      drain();
      run();
    },
  };
}

// ---------- the picker ----------

type Props = {
  w: number;
  h: number;
  genres: Genre[]; // not empty; read once (key the picker by the ids so a new list mounts a new one)
  liked: Style[];
  onToggle: (id: Style) => void;
};

/**
 * Page 6: the style picker. One poster in focus, playing with its sound (a style without a bundled preview is a colour
 * card); the neighbours peek in from the sides, dimmed and tilted. Swiping flips the style: the sound crossfades, the
 * room takes the new style's colour and there is a selection haptic. Tapping the poster in focus picks it (the dot
 * stamps onto its corner) or unpicks it.
 */
export function Channels({ w, h, genres, liked, onToggle }: Props) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const count = genres.length;
  const [first] = useState(() => Math.max(0, genres.findIndex((g) => liked.includes(g.id))));
  const [focus, setFocus] = useState(first);
  const [players, setPlayers] = useState(() => new Map<number, VideoPlayer>());
  const [mix] = useState(() => mixer(genres.map((g) => g.video), setPlayers));
  const list = useAnimatedRef<Animated.ScrollView>();
  const pos = useSharedValue(first); // the scroll position in posters: 2.5 is halfway between the third and the fourth

  useEffect(() => {
    holdAudio(mix, true); // the previews have sound: UI sounds leave the audio session alone
    mix.tune(first);
    const sub = AppState.addEventListener('change', (state) => mix.wake(state === 'active'));
    return () => {
      sub.remove();
      mix.close(() => holdAudio(mix, false));
    };
  }, []);
  useEffect(() => {
    mix.sweep();
  }, [players]);

  const posterW = Math.round(Math.min(w * 0.64, ((h - DOTS - space.xl) * 9) / 16));
  const pitch = posterW + GAP;

  const onScroll = useAnimatedScrollHandler((e) => {
    pos.set(e.contentOffset.x / pitch);
  });
  const flip = (i: number) => {
    select();
    setFocus(i);
    mix.tune(i);
  };
  useAnimatedReaction(
    () => Math.min(count - 1, Math.max(0, Math.round(pos.get()))),
    (i, was) => {
      if (was !== null && i !== was) scheduleOnRN(flip, i);
    },
  );

  const press = (i: number) => {
    if (i !== focus) return list.current?.scrollTo({ x: i * pitch, animated: !reduced });
    const id = genres[i].id;
    if (liked.includes(id)) tap();
    else {
      land(); // the stamp has weight
      pop();
    }
    onToggle(id);
  };

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: pos.get() * DOT_PITCH }] }));

  return (
    <View style={s.fill}>
      {genres.map((g, i) => (
        <Tint key={g.id} index={i} pos={pos} color={g.color} size={w * 2} left={-w * 0.5} top={(h - DOTS) / 2 - w} />
      ))}
      <Animated.ScrollView
        ref={list}
        horizontal
        onScroll={onScroll}
        scrollEventThrottle={16}
        snapToInterval={pitch}
        decelerationRate="fast"
        disableIntervalMomentum
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: first * pitch, y: 0 }}
        contentContainerStyle={{ paddingHorizontal: (w - pitch) / 2, alignItems: 'center' }}
        style={s.fill}
      >
        {genres.map((g, i) => (
          <Channel
            key={g.id}
            g={g}
            index={i}
            pos={pos}
            width={posterW}
            still={reduced}
            focused={i === focus}
            picked={liked.includes(g.id)}
            player={players.get(i)}
            onPress={() => press(i)}
          />
        ))}
      </Animated.ScrollView>
      <View style={s.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={s.dotRow}>
          {genres.map((g) => <View key={g.id} style={[s.dot, { backgroundColor: colors.textMuted }]} />)}
          <Animated.View style={[s.pill, { backgroundColor: genres[focus].color }, pill]} />
        </View>
      </View>
    </View>
  );
}

type ChannelProps = {
  g: Genre; index: number; pos: SharedValue<number>; width: number; still: boolean;
  focused: boolean; picked: boolean; player: VideoPlayer | undefined; onPress: () => void;
};

function Channel({ g, index, pos, width, still, focused, picked, player, onPress }: ChannelProps) {
  // Out of focus a poster is dimmed, a little smaller and leans away, all read from the scroll position on the UI thread.
  const style = useAnimatedStyle(() => {
    const d = Math.max(-1, Math.min(1, index - pos.get()));
    const away = Math.abs(d);
    return {
      opacity: 1 - 0.5 * away,
      transform: still ? [] : [{ scale: 1 - 0.08 * away }, { rotate: `${d * 3}deg` }],
    };
  });
  return (
    <Animated.View style={[{ width, marginHorizontal: GAP / 2 }, style]}>
      <Press
        haptic={false}
        onPress={onPress}
        accessibilityLabel={g.line ? `${g.name}. ${g.line}` : g.name}
        accessibilityState={{ selected: picked }}
        accessibilityHint={!focused ? 'Shows this style.' : picked ? 'Unpicks this style.' : 'Picks this style for your reels.'}
      >
        {/* No bundled preview: a card in the style's colour. */}
        <Poster source={g.poster} style={[{ width }, g.poster == null && { backgroundColor: g.color }]}>
          {player && (
            <VideoView
              player={player}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              nativeControls={false}
              allowsVideoFrameAnalysis={false}
            />
          )}
          {/* Name and line at the foot, under the reel's own captions, which run through the middle. */}
          <Shade height="45%" />
          <View style={s.foot}>
            <BigWords words={`${g.name}.`.split(' ')} size={width >= 230 ? 34 : 28} dot={g.color} />
            {/* Only the style in focus shows its line (on the neighbours it is cut off by the screen edge); it keeps its room so the name never jumps. */}
            {/* Printed on the poster, so a narrow one keeps it at print size: larger, it covers the reel's captions. */}
            <Text variant={width >= 230 ? 'body' : 'subhead'} maxFontSizeMultiplier={width >= 230 ? 1.15 : 1} style={!focused && s.hidden}>{g.line}</Text>
          </View>
          {/* A tick in the dot, so picked reads without telling orange from the poster. */}
          {picked && (
            <Animated.View entering={stampIn} exiting={FadeOut.duration(motion.swapMs)} style={s.stamp}>
              <SymbolView name="checkmark" size={14} weight="bold" tintColor={videoChrome.onAccent} />
            </Animated.View>
          )}
        </Poster>
      </Press>
    </Animated.View>
  );
}

/** The dot stamping onto a poster's corner: it comes down from a little larger and settles with one small overshoot. */
function stampIn() {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ scale: 1.8 }] },
    animations: {
      opacity: withTiming(1, { duration: 80, reduceMotion: ReduceMotion.Never }),
      transform: [{ scale: withSpring(1, OBJECT) }],
    },
  };
}

type TintProps = { index: number; pos: SharedValue<number>; color: string; size: number; left: number; top: number };

/** One style's colour in the room: a glow behind the carousel, as strong as that style is close to focus. */
function Tint({ index, pos, color, size, left, top }: TintProps) {
  const { isDark } = useTheme();
  const full = isDark ? 0.55 : 0.3;
  const style = useAnimatedStyle(() => ({ opacity: full * Math.max(0, 1 - Math.abs(index - pos.get())) }));
  return (
    // The glow image on its own, not <Glow>: that one carries the velvet, which turns six colours into one maroon.
    <Animated.View pointerEvents="none" style={[s.tint, { left, top }, style]}>
      <Image source={require('../../../assets/images/glow.png')} tintColor={color} style={{ width: size, height: size }} />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  tint: { position: 'absolute' },
  foot: { position: 'absolute', left: space.m, right: space.m, bottom: space.m, gap: space.xs },
  hidden: { opacity: 0 },
  stamp: {
    position: 'absolute', right: space.m, top: space.m, width: STAMP, height: STAMP, borderRadius: STAMP / 2,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: videoChrome.accent, borderWidth: 2, borderColor: videoChrome.text,
    shadowColor: videoChrome.bg, shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 1 },
  },
  dots: { height: DOTS, alignItems: 'center', justifyContent: 'center' },
  dotRow: { flexDirection: 'row', gap: space.s },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, opacity: 0.5 },
  // Centred on the first dot; the hairline keeps the cream "one line" pill visible on the cream ground by day.
  pill: {
    position: 'absolute', left: (DOT - PILL) / 2, top: 0, width: PILL, height: DOT, borderRadius: DOT / 2,
    borderWidth: StyleSheet.hairlineWidth, borderColor: `${videoChrome.bg}4D`,
  },
});
