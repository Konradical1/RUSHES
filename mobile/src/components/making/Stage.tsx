// The making screen's stage: the dot and the wink acting out the step useMaking() says, on the mock's 320 x 380 stage
// scaled by k. One clock on the UI thread drives it, the way Launch is driven from one t: each frame it moves the
// scene's time on, hops the dot to a new scene when the step changes (about 450 ms), and sends a card off for each
// upload. Which scene shows, and for how long, is never decided here: only how it looks while it shows.
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedProps, useAnimatedStyle, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { LOGO } from '@/components/brand-data';
import { useStore } from '@/data/store';
import type { RollItem } from '@/data/types';
import { success, tap } from '@/lib/feedback';
import { MAX_ITEMS } from '@/lib/make';
import type { Scene } from '@/lib/pace';
import { pickItems } from '@/lib/rules';
import { useTheme } from '@/theme';
import {
  blend, clamp, HANDOFF_PLAY, idleAt, keyOf, LONG_AGO, NOT_YET, poseOf, sentShift, SP, type Act, type Pose, type Writing as Script,
} from './rig';
import { Cutting, Group, Handoff, Listening, Looking, Recording, Sending, Writing, type Clock } from './scenes';

/** The stage in its own units. */
export const STAGE = { w: 320, h: 380 } as const;
const HOP = 0.45; // seconds, the dot's hop from one scene to the next
const WU = 1.3; // the wink is drawn this big and scaled down to size, so it stays sharp (the largest it gets is 1.28)
const ARC = 98; // the wink's length in logo units, for drawing it in
const PLAY = 'M8 5.2v13.6a1 1 0 0 0 1.5.9l11-6.8a1 1 0 0 0 0-1.8l-11-6.8a1 1 0 0 0-1.5.9z';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** At most `n` of the day's clips, spread across it (oldest first). */
const spread = (items: RollItem[], n: number) =>
  items.length <= n ? items : Array.from({ length: n }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / n)]);

type Props = {
  k: number; // pt per stage unit
  scene: Scene; // useMaking().scene
  fresh: boolean; // play the hand-off first
  sent: number;
  total: number;
  focused: boolean; // the clock stops while the screen is covered
  onAct: (act: Act) => void; // the scene the dot has gone to (the hand-off ending, each step)
};

export function Stage({ k, scene, fresh, sent, total, focused, onAct }: Props) {
  const reduced = useReducedMotion();
  const { roll } = useStore();
  // Today's clips, the way the make picks them: the sending stack goes through them all, five at a time; the belt and
  // the strip show up to five. No clips: plain dark cards.
  const picked = useMemo(() => pickItems(roll.items, MAX_ITEMS), [roll.items]);
  const five = useMemo(() => spread(picked, 5), [picked]);
  const count = Math.min(MAX_ITEMS, total || picked.length || 5);
  const clips = five.length || 5;

  const first: Act = fresh ? 'handoff' : scene;
  const [shown, setShown] = useState<{ cur: Act; old: Act | null }>({ cur: first, old: null });

  // The clock, all on the UI thread.
  const T = useSharedValue(0); // seconds on screen, for the sending beats
  const t = useSharedValue(0); // seconds into the scene on screen
  const oldT = useSharedValue(0); // where the leaving scene stopped
  const cur = useSharedValue<Act>(first);
  const old = useSharedValue<Act | null>(null);
  const hop = useSharedValue(1); // 0 to 1 through a hop; 1 when none
  const from = useSharedValue<Pose | null>(null); // the pose a hop leaves from
  const want = useSharedValue<Act>(scene);
  const stamp = useSharedValue(0);
  // Sending: a card leaves for each upload. Those sent before the screen opened are already gone.
  // ponytail: counted once per mount; a second make started while this screen stays open would start with the first's
  // cards gone. Every way to start one (Try again, the style pick) replaces this screen, so none does today.
  const sentNow = useSharedValue(sent);
  const launched = useSharedValue(fresh ? 0 : sent);
  const last = useSharedValue(LONG_AGO);
  const idle = useSharedValue(0); // seconds into the idle when the latest card went
  const launches = useSharedValue<number[]>(Array.from({ length: MAX_ITEMS }, (_, i) => (!fresh && i < sent ? LONG_AGO : NOT_YET)));
  const wr = useSharedValue<Script | null>(null); // the script's pen path, once the words are measured

  useEffect(() => {
    want.set(scene);
  }, [scene]);
  useEffect(() => {
    sentNow.set(sent);
  }, [sent]);

  const pose = useDerivedValue(() => {
    const c = cur.get();
    const x = { T: T.get(), last: last.get(), idle: idle.get(), wr: wr.get(), clips };
    const p = poseOf(c, reduced ? keyOf(c, x) : t.get(), x);
    const f = from.get();
    return hop.get() < 1 && f ? blend(f, p, hop.get()) : p;
  });
  const shift = useDerivedValue(() => sentShift(T.get(), launches.get()));

  const switched = (to: Act, was: Act) => {
    setShown({ cur: to, old: reduced ? null : was });
    onAct(to);
    if (to === 'ready') success();
    else tap();
  };
  const landed = () => setShown((v) => (v.old ? { ...v, old: null } : v));

  const frame = useFrameCallback((info) => {
    'worklet';
    const prev = stamp.get();
    stamp.set(info.timestamp);
    const dt = prev ? Math.min(0.05, (info.timestamp - prev) / 1000) : 0;
    const c = cur.get();
    // The hand-off plays out, unless the make has already failed: then its reason (and Try again) shows at once.
    const w = want.get();
    const goal = c === 'handoff' && t.get() < HANDOFF_PLAY && w !== 'failed' ? c : w;
    if (goal !== c) {
      oldT.set(t.get());
      old.set(c);
      from.set(pose.get());
      hop.set(reduced ? 1 : 0);
      cur.set(goal);
      t.set(0);
      scheduleOnRN(switched, goal, c);
      return;
    }
    if (hop.get() < 1) {
      const p = Math.min(1, hop.get() + dt / HOP);
      hop.set(p);
      if (p === 1) scheduleOnRN(landed);
      return; // the scene's clock waits while the dot hops
    }
    // With Reduce Motion each scene holds its still moment, so only the hand-off's time runs (it ends by itself).
    if (!reduced || c === 'handoff') {
      t.set(t.get() + dt);
      T.set(T.get() + dt);
    }
    // One card off the stack per upload, a beat apart, once the stack is on screen (a burst of uploads queues up).
    const n = launched.get();
    if (c === 'sending' && n < sentNow.get() && n < MAX_ITEMS && T.get() >= last.get() + SP) {
      const at = reduced ? LONG_AGO : T.get();
      idle.set(idleAt(T.get(), last.get())); // the beat starts from the breath the dot is in, not from rest
      launches.modify((a) => {
        'worklet';
        a[n] = at;
        return a;
      });
      last.set(at);
      launched.set(n + 1);
    }
  }, false);
  useEffect(() => frame.setActive(focused), [focused, frame]);

  const clock: Clock = { t, oldT, T, cur, old, hop, reduced };
  // Mounted: the scene on screen, the one leaving during a hop, and the one the dot is about to hop to.
  const acts = [...new Set<Act>([shown.cur, ...(shown.old ? [shown.old] : []), scene])];
  const pieces = (act: Act) => {
    switch (act) {
      case 'handoff': return <Handoff k={k} clock={clock} />;
      case 'sending': return <Sending k={k} clock={clock} launches={launches} shift={shift} count={count} clips={picked} />;
      case 'listening': return <Listening k={k} clock={clock} />;
      case 'looking': return <Looking k={k} clock={clock} clips={five} />;
      case 'writing': return <Writing k={k} clock={clock} wr={wr} />;
      case 'recording': return <Recording k={k} clock={clock} />;
      case 'cutting': return <Cutting k={k} clock={clock} clips={five} />;
      default: return null; // almost, ready and failed are the dot and the wink alone
    }
  };

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: STAGE.w * k, height: STAGE.h * k }}
    >
      {acts.map((act) => {
        const own = pieces(act);
        return own && <Group key={act} act={act} clock={clock}>{own}</Group>;
      })}
      <Mascot k={k} pose={pose} />
    </View>
  );
}

/** The dot (a view, so it squashes cleanly) and the wink (the logo's own stroke), each placed from the pose. */
function Mascot({ k, pose }: { k: number; pose: SharedValue<Pose> }) {
  const { colors } = useTheme();
  const ws = WU * k; // pt per logo unit at the wink's drawn size
  const dot = useAnimatedStyle(() => {
    const d = pose.get().dot;
    const size = d.d / 128;
    return {
      opacity: d.o,
      transform: [
        { translateX: (d.x - 64) * k }, { translateY: (d.y - 64) * k }, { rotate: `${d.r}deg` },
        { scaleX: size * d.sx }, { scaleY: size * d.sy },
      ],
    };
  });
  const play = useAnimatedStyle(() => ({ opacity: pose.get().dot.play }));
  const wink = useAnimatedStyle(() => {
    const w = pose.get().wink;
    return {
      opacity: w.o * clamp(w.sweep * 5), // drawing in from nothing, not from a round cap
      transform: [{ translateX: w.x * k - 55 * ws }, { translateY: w.y * k - 24 * ws }, { rotate: `${w.r}deg` }, { scale: w.u / WU }],
    };
  });
  // Opening: the arc flattens and fades as a round eye opens under it.
  const arc = useAnimatedStyle(() => {
    const open = pose.get().wink.open;
    return { opacity: 1 - clamp(2 * open), transform: [{ scaleY: 1 - 0.85 * open }] };
  });
  // Flat: the same ends on a wider circle, so the stroke keeps its weight. Sweep: drawn in from the left end.
  const arcPath = useAnimatedProps(() => {
    const w = pose.get().wink;
    const r = (54.2 / (1 - 0.9 * w.flat)).toFixed(1);
    return { d: `M133.3 55.9A${r} ${r} 0 0 1 218.4 53.7`, strokeDashoffset: ARC * (1 - w.sweep) };
  });
  const eye = useAnimatedStyle(() => {
    const open = pose.get().wink.open;
    return { opacity: open > 0.01 ? 1 : 0, transform: [{ scale: Math.max(open, 0.01) }] };
  });
  return (
    <>
      <Animated.View style={[s.abs, { width: 110 * ws, height: 48 * ws }, wink]}>
        <Animated.View style={[StyleSheet.absoluteFill, arc]}>
          <Svg width={110 * ws} height={48 * ws} viewBox="121 21 110 48">
            <AnimatedPath
              animatedProps={arcPath}
              d={LOGO.wink}
              fill="none"
              stroke={colors.text}
              strokeWidth={LOGO.winkWidth}
              strokeLinecap="round"
              strokeDasharray={[ARC, ARC]}
            />
          </Svg>
        </Animated.View>
        <Animated.View style={[s.abs, { left: 25 * ws, top: -4 * ws, width: 60 * ws, height: 60 * ws, borderRadius: 30 * ws, backgroundColor: colors.text }, eye]} />
      </Animated.View>
      <Animated.View style={[s.abs, s.centre, { width: 128 * k, height: 128 * k, borderRadius: 64 * k, backgroundColor: colors.accent }, dot]}>
        <Animated.View style={play}>
          <Svg width={54 * k} height={54 * k} viewBox="0 0 24 24">
            <Path d={PLAY} fill={colors.text} />
          </Svg>
        </Animated.View>
      </Animated.View>
    </>
  );
}

const s = StyleSheet.create({
  abs: { position: 'absolute', left: 0, top: 0 },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
