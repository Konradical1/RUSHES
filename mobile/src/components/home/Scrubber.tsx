import { File } from 'expo-file-system';
import Photos from '../../../modules/photos';
import { useGold } from '@/data/gold';
import { Switcher, ui } from '@/components/gold/Shared';
import { Loop } from '@/components/gold/Motion';
// The step between picking a clip for a shot and its photo going in, in place over today's camera roll in Home
// (Roll.tsx): the clip comes up large. A video gets a strip of its frames under it; the handle scrubs the video to the
// moment to enter, ticking at each frame it crosses. "Enter it" makes the photo (still.ts) and hands it to Home
// to send. The first time, it says that entries are public (one with a face, to friends only); without the AI judge's
// yes, it asks for that first.
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ClipImage } from '@/components/ClipImage';
import { useFilmstrip } from '@/components/ReelVideo';
import { Button, Press, Text } from '@/components/ui';
import { kindOf, OPEN, type Entering } from './Roll';
import { stillOf, useToldPublic, type Still } from './still';
import { codeWords, type Entry } from '@/data/contest';
import { CONSENT, consentCurrent, useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { MAX_SWAPS } from '@/lib/contest';
import { fail, select } from '@/lib/feedback';
import { timeAt } from '@/lib/frames';
import { FIXED_MAX_SCALE, radius, space, useTheme, videoChrome } from '@/theme';

const FRAMES = 8; // frames along the strip; the handle ticks at each
const STRIP = 56;
const HANDLE = 40;
const START = 0.5; // the handle starts on a clip's middle, where the reel's judge looks too: the first frame is rarely the moment

type Props = {
  entering: Entering | null;
  words: readonly string[];
  /** What is in each shot now: a swap starts its votes over, and says how many swaps are left. */
  now: readonly (Entry | null)[];
  /** Where the panel sits: from `top` to the bottom of the page (`height`), clear of the tab bar (`bottom`). */
  top: number;
  height: number;
  bottom: number;
  onBack: () => void;
  onEnter: (entering: Entering, still: Still) => void;
};

/** The clip up large over the grid: it rises in, and goes back down to the grid with the close button. */
export function EnterPanel({ entering, words, now, top, height, bottom, onBack, onEnter }: Props) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const h = height - top;
  const e = useSharedValue(0);
  const [kept, setKept] = useState(entering); // still drawn while it goes back down
  useEffect(() => {
    if (entering) setKept(entering);
    else if (reduced) setKept(null);
    const to = entering ? 1 : 0;
    e.set(reduced ? to : withTiming(to, { duration: entering ? 380 : 300, easing: OPEN }, (done) => {
      if (done && !to) scheduleOnRN(setKept, null);
    }));
  }, [entering]);
  const rise = useAnimatedStyle(() => ({ opacity: Math.min(1, e.get() * 1.8), transform: [{ translateY: (1 - e.get()) * h * 0.4 }] }));
  const at = entering ?? kept;
  return (
    <Animated.View
      pointerEvents={entering ? 'auto' : 'none'}
      accessibilityElementsHidden={!entering}
      importantForAccessibility={entering ? 'auto' : 'no-hide-descendants'}
      style={[s.panel, { top, height: h, paddingBottom: bottom + space.l, backgroundColor: colors.bg }, rise]}
    >
      {at && <Body key={at.item.id} at={at} words={words[at.slot]} now={now[at.slot] ?? null} onBack={onBack} onEnter={onEnter} />}
    </Animated.View>
  );
}

type BodyProps = { at: Entering; words: string; now: Entry | null; onBack: () => void; onEnter: (entering: Entering, still: Still) => void };

function Body({ at, words, now, onBack, onEnter }: BodyProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { me, setMe } = useStore();
  const [told, tell] = useToldPublic();
  const [problem, setProblem] = useState<string | null>(null);
  const { item, slot } = at;
  const video = item.kind === 'video';
  const gold = useGold();
  const canMotion = gold.paid || gold.data.freeMotion;
  const [mode, setMode] = useState(at.motion && canMotion ? 1 : 0);
  const [preview, show] = useState('');
  const [encoding, setEncoding] = useState(false);
  const modeRef = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; modeRef.current++; };
  }, []);
  const clear = () => {
    modeRef.current++;
    if (preview) { try { new File(preview).delete(); } catch {} }
    setEncoding(false);
    show('');
  };
  const p = useSharedValue(START); // the handle, 0 to 1 along the strip
  const seconds = (item.duration ?? 0) / 1000;
  const [length, setLength] = useState(seconds); // the player's own length when the roll has none: the frame shown is the one entered
  const swapping = !!now && now.status !== 'refused';
  const left = now?.swapsLeft ?? MAX_SWAPS;

  const renderClip = async () => {
    if (encoding || !Photos.motionShot) return;
    const n = ++modeRef.current;
    setEncoding(true);
    setProblem(null);
    try {
      const uri = await Photos.motionShot(item.id, timeAt(p.get(),length), mode === 2);
      if (modeRef.current === n) show(uri);
      else new File(uri).delete();
    } catch {
      if (modeRef.current === n) setProblem('Couldn’t prepare this clip. Try a different moment or enter a still.');
    } finally {
      if (modeRef.current === n) setEncoding(false);
    }
  };
  // "Enter it": the photo made and looked at here, then handed over to be sent.
  const busy = useRef(false); // a second tap while the photo is being made would send it twice and use up a swap
  const go = async (consented = false): Promise<void> => {
    setProblem(null);
    if (mode && !preview) return renderClip();
    if (!consentCurrent(me.aiConsentAt) && !consented) return askConsent();
    if (busy.current) return;
    busy.current = true;
    const still = await stillOf(item, video ? timeAt(p.get(), length) : undefined).catch(() => null).finally(() => { busy.current = false; });
    if (!still) return refuse(codeWords(''));
    tell();
    if (mounted.current) onEnter(at, { ...still, motionUri: mode ? preview : undefined });
  };
  const refuse = (words: string) => {
    fail();
    setProblem(words);
  };
  // Entries go to the AI judge: the same yes onboarding and Profile ask for, asked here for anyone who said not yet.
  const askConsent = () =>
    Alert.alert('One thing first', CONSENT, [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'I agree',
        onPress: () => {
          void setMe({ aiConsentAt: new Date().toISOString() }).then((ok) => {
            if (ok) void go(true);
          });
        },
      },
    ]);

  const line = problem
    ?? (told === false ? 'Entries are public: everyone on RUSHES can see yours and vote on it. One with a face in it goes to your friends only.'
      : swapping ? `A swap starts its votes over. ${left} ${left === 1 ? 'swap' : 'swaps'} left today.`
      : video ? 'Slide along the strip to pick the moment.'
      : 'The AI judge scores it at once. Votes add up until 9 pm New York time.');
  return (
    <>
      <View style={s.bar}>
        <View style={s.grow}>
          <Text variant="body" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{kindOf(slot)}</Text>
          <Text variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {words}
          </Text>
        </View>
        <Press onPress={onBack} accessibilityLabel="Back to today's clips" style={s.hit}>
          <SymbolView name="xmark" size={20} weight="semibold" tintColor={colors.text} />
        </Press>
      </View>
      {video ? (
        <>
          <Moving item={item} p={p} seconds={seconds} width={width - 2 * space.side} onLength={setLength}
            preview={preview} onChange={clear} />
          {gold.enabled && !!Photos.motionShot && <View style={ui.row}>
            <Switcher values={['Still', 'Loop', 'Boomerang']} value={mode} choose={i => {
              if (i && !canMotion) return gold.open('motion');
              if (i !== mode) { clear(); setMode(i); setProblem(null); }
            }} />
          </View>}
        </>
      ) : (
        <View style={[s.stage, { backgroundColor: colors.surface }]}>
          <ClipImage item={item} contentFit="contain" style={StyleSheet.absoluteFill} />
        </View>
      )}
      <View style={s.foot}>
        <Text
          variant="subhead" color={problem ? 'text' : 'textMuted'} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}
          accessibilityLiveRegion="polite" style={problem ? s.problem : undefined}
        >
          {problem || (mode && !preview ? 'Pick the still to grade. Your friends can see the silent clip after voting.' : mode && !swapping && told ? 'Only the still is scored. Friends in the beta see the clip after voting.' : line)}
        </Text>
        <Button title={encoding ? 'Making your preview…' : mode && !preview ? 'Preview Motion Shot' : mode ? swapping ? 'Swap in Motion Shot' : 'Post Motion Shot' : swapping ? 'Swap it in' : 'Enter it'} onPress={() => go()} disabled={told === null || encoding} accessibilityHint={`Sends it in for ${words}`} />
      </View>
    </>
  );
}

/**
 * A video up large, held still on the handle's moment, with the strip of its frames under it. The picture is the
 * player itself, scrubbed: it shows exactly the frame that will go in.
 */
function Moving({ item, p, seconds, width, onLength, preview, onChange }: { preview: string; onChange: () => void; item: RollItem; p: SharedValue<number>; seconds: number; width: number; onLength: (s: number) => void }) {
  const { colors } = useTheme();
  const player = useVideoPlayer(item.uri, (pl) => {
    pl.muted = true;
    pl.scrubbingModeOptions = { scrubbingModeEnabled: true }; // smooth seeks while the handle moves
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [drawn, setDrawn] = useState(false);
  const length = () => seconds || player.duration || 0;
  const seek = (v: number) => {
    player.currentTime = timeAt(v, length());
  };
  useEffect(() => {
    if (status !== 'readyToPlay') return;
    onLength(length());
    seek(p.get());
  }, [status]);
  return (
    <>
      <View style={[s.stage, { backgroundColor: colors.surface }]}>
        {/* The clip's first frame until the player has one of its own. */}
        {!drawn && <ClipImage item={item} contentFit="contain" style={StyleSheet.absoluteFill} />}
        <VideoView
          player={player} contentFit="contain" nativeControls={false} allowsVideoFrameAnalysis={false}
          onFirstFrameRender={() => setDrawn(true)} style={[StyleSheet.absoluteFill, !drawn && s.hidden]}
        />
        {!!preview && <Loop uri={preview} stop={onChange} />}
      </View>
      <Strip uri={item.uri} p={p} width={width} seconds={length()} onSeek={v=>{onChange();seek(v);}} />
    </>
  );
}

/** Puts the handle under the finger (`x` along a strip `travel` + HANDLE wide), ticking at each frame it crosses; returns where it is, 0 to 1. */
function place(x: number, travel: number, p: SharedValue<number>, tick: SharedValue<number>) {
  'worklet';
  const v = Math.min(1, Math.max(0, (x - HANDLE / 2) / travel));
  p.set(v);
  const f = Math.min(FRAMES - 1, Math.floor(v * FRAMES));
  if (f !== tick.get()) {
    tick.set(f);
    scheduleOnRN(select);
  }
  return v;
}

/** The video's frames in a row, and the handle on the moment that goes in. Touch anywhere on it to jump there. */
function Strip({ uri, p, width, seconds, onSeek }: { uri: string; p: SharedValue<number>; width: number; seconds: number; onSeek: (v: number) => void }) {
  const frames = useFilmstrip(uri, FRAMES);
  const travel = width - HANDLE;
  const tick = useSharedValue(Math.floor(START * FRAMES));
  const [said, setSaid] = useState(START); // where VoiceOver last heard it was
  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      scheduleOnRN(onSeek, place(e.x, travel, p, tick));
    },
    onUpdate: (e) => {
      scheduleOnRN(onSeek, place(e.x, travel, p, tick));
    },
    onFinalize: () => {
      scheduleOnRN(setSaid, p.get());
    },
  });
  const handle = useAnimatedStyle(() => ({ transform: [{ translateX: p.get() * travel }] }));
  const nudge = (by: number) => {
    const v = Math.min(1, Math.max(0, p.get() + by));
    p.set(v);
    onSeek(v);
    setSaid(v);
  };
  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="The moment to enter"
        accessibilityValue={{ text: `${timeAt(said, seconds).toFixed(1)} of ${seconds.toFixed(1)} seconds` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 / FRAMES : -1 / FRAMES)}
        style={[s.strip, { width }]}
      >
        <View style={s.frames}>
          {Array.from({ length: FRAMES }, (_, i) => (
            <Image key={i} source={frames?.[i] ?? null} style={s.frame} contentFit="cover" />
          ))}
        </View>
        <Animated.View pointerEvents="none" style={[s.handle, handle]} />
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  panel: { position: 'absolute', left: 0, right: 0, paddingHorizontal: space.side, gap: space.m },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44, marginRight: -12 },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1, borderRadius: radius.card, overflow: 'hidden' },
  hidden: { opacity: 0 },
  strip: { height: STRIP, alignSelf: 'center', marginVertical: space.xs },
  frames: { ...StyleSheet.absoluteFill, flexDirection: 'row', borderRadius: radius.tile, overflow: 'hidden', backgroundColor: videoChrome.surface },
  frame: { flex: 1 },
  // Cream with a shadow: it reads over any frame, and in light mode against the cream page it still has its edge.
  handle: {
    position: 'absolute', left: 0, top: -4, width: HANDLE, height: STRIP + 8, borderRadius: radius.tile, borderWidth: 3,
    borderColor: videoChrome.text, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  foot: { gap: space.m },
  problem: { fontWeight: '600' },
});
