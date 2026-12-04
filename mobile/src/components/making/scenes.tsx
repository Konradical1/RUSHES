// Each scene's own pieces on the making stage (the cards, the meter, the page, the strip), placed every frame from
// the stage's clock. Positions are the mock's stage units times k, the stage's pt per unit. The dot and the wink are
// drawn by the stage over all of this.
import { useRef, useState, type ReactNode } from 'react';
import { Text as RNText, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { ClipImage } from '@/components/ClipImage';
import { Caps, Poster } from '@/components/film';
import type { RollItem } from '@/data/types';
import { displayLine, fonts, useTheme } from '@/theme';
import {
  barLevel, buildWriting, BX, clamp, CW, cutPiece, cutStrip, EASE, headX, HX, HY, IN, INOUT, keyOf, lerp, lookCard,
  NOT_YET, pageAt, PX, PY, recCentre, seg, sendCard, SPRING, stackLevel, TRIM, voice, wrap, type Act, type Writing as Script,
} from './rig';

/** The stage's clock: seconds into the scene on screen, where the leaving one stopped, seconds on screen in all, and the hop. */
export type Clock = {
  t: SharedValue<number>;
  oldT: SharedValue<number>;
  T: SharedValue<number>;
  cur: SharedValue<Act>;
  old: SharedValue<Act | null>;
  hop: SharedValue<number>;
  reduced: boolean;
};

/** A scene's own time: running while it is on screen, frozen where it was while it leaves, its still moment with Reduce Motion. */
function useSceneTime(c: Clock, act: Act, key: number) {
  return useDerivedValue(() => (c.reduced ? key : c.cur.get() === act ? c.t.get() : c.oldT.get()));
}

/** A scene's pieces: they fade in as the dot lands in it and out as it hops away. */
export function Group({ act, clock, children }: { act: Act; clock: Clock; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    const h = clock.hop.get();
    const on = act === clock.cur.get();
    return { opacity: on ? (h < 1 ? EASE(seg(h, 0.3, 1)) : 1) : act === clock.old.get() && h < 1 ? 1 - EASE(seg(h, 0, 0.4)) : 0 };
  });
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

// ---------- hand-off: Home's countdown, its colons drawn as dots so they can fold into the one dot ----------

const FS = 62;
const DW = 0.58 * FS; // a digit's box (Nunito Black's digits, tracked -0.02 em)
const COLON = 18;
const BASELINE = 187.4;
const COUNT = (() => {
  let x = (320 - (6 * DW + 2 * COLON)) / 2;
  return [...'00:00:03'].map((ch) => {
    const box = { ch, x, w: ch === ':' ? COLON : DW };
    x += box.w;
    return box;
  });
})();
const DIGITS = COUNT.filter((b) => b.ch !== ':');
const DOTS = COUNT.filter((b) => b.ch === ':').flatMap((b) => [[b.x + 9, 163], [b.x + 9, 182]]);

export function Handoff({ k, clock }: { k: number; clock: Clock }) {
  const { colors } = useTheme();
  const st = useSceneTime(clock, 'handoff', 2.6);
  const fs = FS * k;
  const line = Math.ceil(fs * 1.37);
  const top = BASELINE * k - ((line - displayLine.height * fs) / 2 + displayLine.above * fs);
  const glyph = { fontFamily: fonts.display, fontSize: fs, lineHeight: line, letterSpacing: 0, color: colors.accent, textAlign: 'center' } as const;
  return (
    <>
      {DIGITS.map((b, i) => (
        <Fold key={i} cx={b.x + DW / 2} k={k} st={st} style={{ left: b.x * k, top, width: DW * k, height: line }}>
          {i < DIGITS.length - 1 ? (
            <RNText allowFontScaling={false} style={glyph}>{b.ch}</RNText>
          ) : (
            [3, 2, 1, 0].map((n) => <Tick key={n} n={n} k={k} st={st} style={glyph} />)
          )}
        </Fold>
      ))}
      {DOTS.map(([x, y], i) => <ColonDot key={i} x={x} y={y} k={k} st={st} color={colors.accent} />)}
    </>
  );
}

/** A digit squeezes toward where the dot will be and goes. */
function Fold({ cx, k, st, style, children }: { cx: number; k: number; st: SharedValue<number>; style: object; children: ReactNode }) {
  const moving = useAnimatedStyle(() => {
    const t = st.get();
    const sq = IN(seg(t, 1, 1.3));
    return { opacity: 1 - seg(t, 1.1, 1.3), transform: [{ translateX: (HX - cx) * sq * k }, { scaleX: 1 - 0.85 * sq }] };
  });
  return <Animated.View style={[s.abs, style, moving]}>{children}</Animated.View>;
}

/** The last digit counts 3, 2, 1, 0, each new one rising in. */
function Tick({ n, k, st, style }: { n: number; k: number; st: SharedValue<number>; style: object }) {
  const moving = useAnimatedStyle(() => {
    const t = st.get();
    const from = (3 - n) * 0.3;
    const on = (n === 3 || t >= from) && (n === 0 || t < from + 0.3);
    const a = n === 3 ? 1 : EASE(seg(t, from, from + 0.14));
    return { opacity: on ? a : 0, transform: [{ translateY: 10 * (1 - a) * k }] };
  });
  return <Animated.Text allowFontScaling={false} style={[s.fill, style, moving]}>{n}</Animated.Text>;
}

function ColonDot({ x, y, k, st, color }: { x: number; y: number; k: number; st: SharedValue<number>; color: string }) {
  const moving = useAnimatedStyle(() => {
    const t = st.get();
    const sq = IN(seg(t, 1, 1.3));
    return { opacity: t < 1.3 ? 1 : 0, transform: [{ translateX: (HX - x) * sq * k }, { translateY: (HY - y) * sq * k }, { scale: 1 + 0.5 * sq }] };
  });
  const d = 10 * k;
  return <Animated.View style={[s.abs, { left: x * k - d / 2, top: y * k - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: color }, moving]} />;
}

// ---------- sending: the day's clips as a stack, one leaving every beat and going back under for another turn ----------

type SendingProps = { k: number; clock: Clock; launches: SharedValue<number[]>; shift: SharedValue<number>; count: number; clips: RollItem[] };

/** Up to five cards on the stack at a time: as each one leaves, the next clip joins the bottom, and round again. */
export function Sending({ count, clips, ...rest }: SendingProps) {
  return <>{Array.from({ length: count }, (_, i) => <SendCard key={i} i={i} count={count} item={clips[i]} {...rest} />)}</>;
}

function SendCard({ i, k, clock, launches, shift, count, item }: Omit<SendingProps, 'clips'> & { i: number; item?: RollItem }) {
  const moving = useAnimatedStyle(() => {
    const level = stackLevel(i, shift.get(), count);
    const c = sendCard(i, clock.T.get(), launches.get()[i] ?? NOT_YET, level);
    return { opacity: c.o, transform: [{ translateX: (c.x - CW / 2) * k }, { translateY: (c.y - 51.5) * k }, { rotate: `${c.r}deg` }] };
  });
  return (
    <Animated.View style={[s.abs, { width: CW * k, zIndex: 100 - i }, moving]}>
      <Poster style={{ width: CW * k }}>{item && <ClipImage item={item} style={StyleSheet.absoluteFill} />}</Poster>
    </Animated.View>
  );
}

// ---------- looking: the clips pass on a belt under the face ----------

export function Looking({ k, clock, clips }: { k: number; clock: Clock; clips: RollItem[] }) {
  const st = useSceneTime(clock, 'looking', 0.5);
  const n = clips.length || 5;
  return <>{Array.from({ length: n }, (_, i) => <LookCard key={i} i={i} n={n} k={k} st={st} item={clips[i]} />)}</>;
}

function LookCard({ i, n, k, st, item }: { i: number; n: number; k: number; st: SharedValue<number>; item?: RollItem }) {
  const moving = useAnimatedStyle(() => {
    const c = lookCard(i, st.get(), n);
    return { opacity: c.o, transform: [{ translateX: (c.x - 34) * k }, { translateY: (c.y - 60.5) * k }, { scale: c.s }] };
  });
  return (
    <Animated.View style={[s.abs, { width: 68 * k }, moving]}>
      <Poster style={{ width: 68 * k }}>{item && <ClipImage item={item} style={StyleSheet.absoluteFill} />}</Poster>
    </Animated.View>
  );
}

// ---------- listening: a level meter each side ----------

export function Listening({ k, clock }: { k: number; clock: Clock }) {
  const st = useSceneTime(clock, 'listening', 0.06);
  return <>{BX.map((x, i) => <Bar key={i} i={i} x={x} k={k} st={st} />)}</>;
}

function Bar({ i, x, k, st }: { i: number; x: number; k: number; st: SharedValue<number> }) {
  const { colors } = useTheme();
  const moving = useAnimatedStyle(() => ({ transform: [{ scaleY: barLevel(i, st.get()) }] }));
  return (
    <Animated.View
      style={[s.abs, { left: (160 + x - 3) * k, top: 178 * k, width: 6 * k, height: 44 * k, borderRadius: 3 * k, backgroundColor: colors.text }, moving]}
    />
  );
}

// ---------- writing: three lines on a ruled page, a different script each page ----------

/**
 * The scripts it writes, a page each, taking turns: what a day's script might say, not the real one (the server only
 * says what it wrote once the reel is done). `strike`: the word (line, word) written after crossing out the one before.
 */
const SCRIPTS: { lines: string[][]; strike: [number, number] }[] = [
  { lines: [['ok', 'so', 'it', 'starts', 'with', 'pancakes'], ['then', 'a', 'bus', 'train'], ['nobody', 'knows', 'why']], strike: [1, 3] },
  { lines: [['coffee', 'first', 'obviously'], ['then', 'the', 'beach', 'park'], ['worth', 'every', 'step']], strike: [1, 3] },
  { lines: [['you', 'woke', 'up', 'late', 'again'], ['ran', 'walked', 'to', 'the', 'train'], ['made', 'it', 'anyway']], strike: [1, 1] },
  { lines: [['golden', 'hour', 'hit', 'different'], ['you', 'cried', 'laughed', 'so', 'hard'], ['best', 'day', 'yet']], strike: [1, 2] },
  { lines: [['big', 'plans', 'today'], ['then', 'pizza', 'tacos', 'happened'], ['no', 'regrets']], strike: [1, 2] },
];
const LINE_TOP = [19, 69, 119];
const RULES = [45, 95, 145, 195, 245, 295, 345];
const SPACE = 0.22; // Nunito Black's word space, in em (as BigWords spaces its words)

/** The pen's paths are built from where the words really fall, so they are measured once the pages are laid out. */
export function Writing({ k, clock, wr }: { k: number; clock: Clock; wr: SharedValue<Script[] | null> }) {
  // A different first page each time the screen opens.
  const [order] = useState(() => {
    const at = Math.floor(Math.random() * SCRIPTS.length);
    return [...SCRIPTS.slice(at), ...SCRIPTS.slice(0, at)];
  });
  const boxes = useRef(order.map((sc) => sc.lines.map((line) => line.map((): [number, number] | null => null))));
  // Which page is on and how far into it, round and round them all.
  const at = useDerivedValue(() => {
    const w = wr.get();
    if (!w) return { i: 0, t: -1 }; // not measured yet: nothing written
    return pageAt(clock.reduced ? w[0].key : clock.cur.get() === 'writing' ? clock.t.get() : clock.oldT.get(), w);
  });

  const measured = (p: number, l: number, j: number, x: number, width: number) => {
    boxes.current[p][l][j] = [x, width];
    if (boxes.current.some((page) => page.some((line) => line.some((b) => !b)))) return;
    wr.set(boxes.current.map((page, i) => buildWriting(page.map((line, li) => {
      const words = line.map((b): [number, number] => [PX + 6 + b![0] / k, PX + 6 + (b![0] + b![1]) / k]);
      return { base: PY + LINE_TOP[li] + 17, words, stop: words[words.length - 1][1] + 6 };
    }), order[i].strike)));
  };

  return (
    <View style={[s.abs, s.clip, { left: PX * k, top: PY * k, width: 288 * k, height: 172 * k }]}>
      {order.map((sc, p) => <Page key={p} p={p} k={k} at={at} wr={wr} script={sc} onWidth={measured} />)}
    </View>
  );
}

type PageProps = {
  p: number; k: number; at: SharedValue<{ i: number; t: number }>; wr: SharedValue<Script[] | null>;
  script: (typeof SCRIPTS)[number]; onWidth: (p: number, l: number, j: number, x: number, w: number) => void;
};

/** One script on its own ruled sheet, shown while it is the page being written. */
function Page({ p, k, at, wr, script, onWidth }: PageProps) {
  const { colors } = useTheme();
  const page = useDerivedValue(() => wr.get()?.[p] ?? null);
  const st = useDerivedValue(() => (at.get().i === p ? at.get().t : -1));
  const sheet = useAnimatedStyle(() => {
    const w = page.get();
    return { opacity: at.get().i === p ? 1 : 0, transform: [{ translateY: w ? -150 * INOUT(seg(st.get(), w.slide[0], w.slide[1])) * k : 0 }] };
  });
  const struck = script.lines.slice(0, script.strike[0]).reduce((n, line) => n + line.length, 0) + script.strike[1] - 1;
  const text = { fontFamily: fonts.display, fontSize: 16 * k, lineHeight: 24 * k, letterSpacing: 0, color: colors.text } as const;
  let n = 0;
  return (
    <Animated.View style={[s.abs, { width: 288 * k, height: 400 * k }, sheet]}>
      {RULES.map((y) => <View key={y} style={[s.abs, { top: y * k, width: 288 * k, height: 1, backgroundColor: colors.line }]} />)}
      {script.lines.map((line, l) => (
        <Line key={l} l={l} k={k} st={st} wr={page}>
          {line.map((word, j) => (
            <Word key={j} at={n} struck={n++ === struck} k={k} st={st} wr={page} first={j === 0} onWidth={(x, w) => onWidth(p, l, j, x, w)}>
              <RNText allowFontScaling={false} style={text}>{word}</RNText>
            </Word>
          ))}
          <Stop l={l} k={k} st={st} wr={page} color={colors.accent} />
        </Line>
      ))}
    </Animated.View>
  );
}

type Moving = { k: number; st: SharedValue<number>; wr: SharedValue<Script | null> };

/** Each line is gone before it meets the paper's top edge as the page scrolls. */
function Line({ l, k, st, wr, children }: Moving & { l: number; children: ReactNode }) {
  const moving = useAnimatedStyle(() => {
    const w = wr.get();
    const off = w ? -150 * INOUT(seg(st.get(), w.slide[0], w.slide[1])) : 0;
    return { opacity: clamp(1 + off / (LINE_TOP[l] + 2)) };
  });
  return <Animated.View style={[s.abs, s.row, { left: 6 * k, top: LINE_TOP[l] * k }, moving]}>{children}</Animated.View>;
}

/** A word appears as the pen passes; the struck one is crossed out and fades back. */
function Word({ at, struck, k, st, wr, first, onWidth, children }: Moving & { at: number; struck: boolean; first: boolean; onWidth: (x: number, w: number) => void; children: ReactNode }) {
  const { colors } = useTheme();
  const moving = useAnimatedStyle(() => {
    const w = wr.get();
    const t = st.get();
    const a = w ? seg(t, w.words[at], w.words[at] + 0.14) : 0;
    const crossed = w && struck ? 1 - 0.55 * seg(t, w.strikeAt + 0.2, w.strikeAt + 0.36) : 1;
    return { opacity: a * crossed, transform: [{ translateY: 3 * (1 - EASE(a)) * k }] };
  });
  const strike = useAnimatedStyle(() => {
    const w = wr.get();
    return { transform: [{ scaleX: w ? EASE(seg(st.get(), w.strikeAt, w.strikeAt + 0.22)) : 0 }] };
  });
  return (
    <Animated.View
      onLayout={(e) => onWidth(e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
      style={[!first && { marginLeft: SPACE * 16 * k }, moving]}
    >
      {children}
      {struck && (
        <Animated.View
          style={[s.abs, s.strike, { left: -2 * k, right: -2 * k, top: 12 * k, height: 2.5 * k, borderRadius: 2 * k, backgroundColor: colors.text }, strike]}
        />
      )}
    </Animated.View>
  );
}

/** The full stop: an orange dot on the baseline that pops in as the pen lands on it. */
function Stop({ l, k, st, wr, color }: Moving & { l: number; color: string }) {
  const moving = useAnimatedStyle(() => {
    const w = wr.get();
    const t = st.get();
    const s0 = w ? w.stops[l] : NOT_YET;
    const on = t >= s0;
    return { opacity: on ? 1 : 0, transform: [{ scale: on ? lerp(1.8, 1, SPRING(seg(t, s0, s0 + 0.3))) : 0.01 }] };
  });
  const d = 8 * k;
  return <Animated.View style={[{ width: d, height: d, borderRadius: d / 2, marginLeft: 2 * k, marginTop: 9 * k, backgroundColor: color }, moving]} />;
}

// ---------- recording: the red light, and the voice going out in rings ----------

const AnimatedPath = Animated.createAnimatedComponent(Path);

export function Recording({ k, clock }: { k: number; clock: Clock }) {
  const { colors } = useTheme();
  const st = useSceneTime(clock, 'recording', 0.55);
  const blink = useAnimatedStyle(() => ({ opacity: 1 - 0.7 * (0.5 - 0.5 * Math.cos((2 * Math.PI * st.get()) / 3)) }));
  const d = 9 * k;
  return (
    <>
      <View style={[s.abs, s.rec, { left: 4 * k, top: 6 * k, gap: 7 * k }]}>
        <Animated.View style={[{ width: d, height: d, borderRadius: d / 2, backgroundColor: colors.red }, blink]} />
        <Caps size={18 * k} allowFontScaling={false}>Rec</Caps>
      </View>
      <Svg width={320 * k} height={380 * k} viewBox="0 0 320 380" style={s.abs}>
        {[1, 1, 1, -1, -1, -1].map((side, i) => <Wave key={i} i={i} side={side} st={st} color={colors.text} />)}
      </Svg>
    </>
  );
}

/** One ring of sound on one side of the dot, growing out from it while the voice is loud. */
function Wave({ i, side, st, color }: { i: number; side: number; st: SharedValue<number>; color: string }) {
  const props = useAnimatedProps(() => {
    const t = st.get();
    const p = wrap(t + (i % 3) / 3, 1);
    const g = 1 + 0.9 * p;
    const c = recCentre(t);
    const x = (c.x + 49.2 * g * side).toFixed(2);
    const r = (58 * g).toFixed(2);
    return {
      d: `M${x} ${(c.y - 30.7 * g).toFixed(2)}A${r} ${r} 0 0 ${side > 0 ? 1 : 0} ${x} ${(c.y + 30.7 * g).toFixed(2)}`,
      strokeOpacity: 0.8 * (1 - p) ** 1.4 * voice(t, 0.45),
    };
  });
  return <AnimatedPath animatedProps={props} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeOpacity={0} />;
}

// ---------- cutting: a strip of the clips, each in two pieces (what stays, what gets trimmed) ----------

const PIECE_TOP = 172;
const PIECE_H = 103;

export function Cutting({ k, clock, clips }: { k: number; clock: Clock; clips: RollItem[] }) {
  const { colors } = useTheme();
  const m = clips.length || 5;
  const st = useSceneTime(clock, 'cutting', keyOf('cutting', { T: 0, last: 0, idle: 0, wr: null, clips: m }));
  const strip = useAnimatedStyle(() => {
    const c = cutStrip(st.get(), m);
    return { opacity: c.o, transform: [{ translateX: c.off * k }] };
  });
  const head = useAnimatedStyle(() => ({ transform: [{ translateX: headX(cutStrip(st.get(), m).t, m) * k }] }));
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, strip]}>
        {Array.from({ length: m }, (_, i) => <Piece key={i} i={i} m={m} k={k} st={st} item={clips[i]} />)}
      </Animated.View>
      <Animated.View style={[s.abs, { left: -k, top: 150 * k, width: 2 * k, height: 140 * k, borderRadius: k, backgroundColor: colors.text }, head]} />
    </>
  );
}

function Piece({ i, m, k, st, item }: { i: number; m: number; k: number; st: SharedValue<number>; item?: RollItem }) {
  const { colors } = useTheme();
  const keep = useAnimatedStyle(() => {
    const c = cutStrip(st.get(), m);
    return { transform: [{ translateX: cutPiece(i, c.t, c.fresh, m).left * k }] };
  });
  const trim = useAnimatedStyle(() => {
    const c = cutStrip(st.get(), m);
    const p = cutPiece(i, c.t, c.fresh, m);
    return { opacity: p.fo, transform: [{ translateX: p.fx * k }, { translateY: p.fy * k }, { rotate: `${p.fr}deg` }] };
  });
  const kept = (CW - TRIM[i]) * k;
  const r = 6 * k;
  const box = { top: PIECE_TOP * k, height: PIECE_H * k, backgroundColor: colors.surface };
  const picture = { position: 'absolute', top: 0, width: CW * k, height: PIECE_H * k } as const;
  return (
    <>
      <Animated.View style={[s.abs, s.clip, box, { width: kept, borderTopLeftRadius: r, borderBottomLeftRadius: r }, keep]}>
        {item && <ClipImage item={item} style={[picture, { left: 0 }]} />}
      </Animated.View>
      <Animated.View style={[s.abs, s.clip, box, { width: TRIM[i] * k, borderTopRightRadius: r, borderBottomRightRadius: r }, trim]}>
        {item && <ClipImage item={item} style={[picture, { left: -kept }]} />}
      </Animated.View>
    </>
  );
}

const s = StyleSheet.create({
  abs: { position: 'absolute', left: 0, top: 0 },
  fill: { position: 'absolute', left: 0, right: 0, top: 0 },
  clip: { overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  strike: { transformOrigin: 'left center' },
  rec: { flexDirection: 'row', alignItems: 'center' },
});
