import { useEffect, useRef, type RefObject } from 'react';
import { Text as RNText, StyleSheet, useWindowDimensions, View, type HostInstance, type LayoutRectangle } from 'react-native';
import Animated, {
  Easing, FadeIn, FadeInDown, FadeInUp, FadeOut, FadeOutDown, FadeOutUp, ReduceMotion, useReducedMotion,
} from 'react-native-reanimated';

import { Text } from '@/components/ui';
import { DISPLAY_MAX_SCALE, fonts, space, type, useTheme } from '@/theme';

export type Copy = { words: string[]; line?: string; lines?: string[] };
/** A full stop's centre and diameter on the stage, the top of its line, the right edge of its word, and the font size. */
export type Stop = { x: number; y: number; d: number; top: number; right: number; size: number };

// TikTok Sans Bold's full stop, in em, read from the font file: 0.18 across, centred 0.1425 after the
// glyph origin and 0.0845 above the baseline.
const PERIOD = { d: 0.18, cx: 0.1425, cy: 0.0845 };
// Where iOS puts the baseline in a display line (line height 62/64 em), from the top of the line; checked
// against the real orange glyph on the simulator.
const BASELINE = 0.67;
const LINE = type.display.lineHeight / type.display.fontSize;

const ENTER_DELAY = 180;
const STAGGER = 50;
const never = ReduceMotion.Never;

/** Natural width of each word at 100 pt, measured once per run, so every page's words can share the largest size that fits. */
const widthAt100 = new Map<string, number>();

/**
 * Measures every word of every page once, hidden, before any page shows. Pages then lay out complete in
 * their first frame, so what sits below the words is never measured in the wrong place.
 */
export function MeasureWords({ words, onReady }: { words: string[]; onReady: () => void }) {
  const missing = words.filter((w) => !widthAt100.has(w));
  useEffect(() => {
    if (!missing.length) onReady();
  }, [missing.length]);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.measurer}>
      {missing.map((w) => (
        <RNText
          key={w}
          allowFontScaling={false}
          onLayout={(e) => {
            widthAt100.set(w, e.nativeEvent.layout.width);
            if (words.every((x) => widthAt100.has(x))) onReady();
          }}
          style={[s.measure, { fontFamily: fonts.display }]}
        >
          {w}
        </RNText>
      ))}
    </View>
  );
}

type Props = {
  copy: Copy;
  id: string; // changes whenever the words do
  stage: RefObject<HostInstance | null>;
  animate: boolean; // false when resuming: the words are simply there
  dir: 1 | -1;
  onStops: (id: string, stops: Stop[]) => void;
};

/**
 * The big words. Every entry wraps as a unit and all share one size (64 pt, scaled with Dynamic Type up to
 * 1.15x, smaller only if the longest word would not fit). Full stops that belong to the dot are left
 * transparent and reported as `stops`; the dot draws them.
 */
export function Words({ copy, id, stage, animate, dir, onStops }: Props) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const box = useRef<{ x: number; y: number } | null>(null);
  const frames = useRef(new Map<string, LayoutRectangle>());

  const widest = Math.max(0, ...copy.words.map((w) => widthAt100.get(w) ?? 0)) / 100;
  const avail = width - space.side * 2;
  const size = Math.floor(Math.min(type.display.fontSize * Math.min(fontScale, DISPLAY_MAX_SCALE), widest ? (avail * 0.98) / widest : Infinity));
  const font = { fontFamily: fonts.display, fontSize: size, lineHeight: Math.round(size * LINE), letterSpacing: -size / 64, color: colors.text };

  const last = copy.words.length - 1;
  const dotted = (i: number) => copy.words[i].endsWith('.') && (i === last || !!copy.lines);
  const key = (i: number, part: string) => `${id}:${i}:${part}`;

  const emit = () => {
    if (!box.current) return;
    const stops: Stop[] = [];
    for (let i = 0; i <= last; i++) {
      if (!dotted(i)) continue;
      const item = frames.current.get(key(i, 'item'));
      const stop = frames.current.get(key(i, 'stop'));
      if (!item || !stop) return;
      const left = box.current.x + item.x + stop.x;
      const top = box.current.y + item.y + stop.y;
      stops.push({
        x: left + PERIOD.cx * size,
        y: top + (BASELINE - PERIOD.cy) * size,
        d: PERIOD.d * size,
        top,
        right: left + stop.width,
        size,
      });
    }
    onStops(id, stops);
  };
  const remember = (k: string) => (e: { nativeEvent: { layout: LayoutRectangle } }) => {
    frames.current.set(k, e.nativeEvent.layout);
    emit();
  };
  const container = useRef<HostInstance>(null);
  const measureBox = () => {
    if (stage.current) {
      container.current?.measureLayout(stage.current, (x, y) => {
        box.current = { x, y };
        emit();
      });
    }
  };

  const enter = (i: number) =>
    animate
      ? (reduced ? FadeIn : dir > 0 ? FadeInDown : FadeInUp)
          .delay(ENTER_DELAY + i * STAGGER).duration(reduced ? 220 : 340).easing(Easing.out(Easing.cubic)).reduceMotion(never)
      : undefined;
  const exit = (i: number) =>
    (reduced ? FadeOut : dir > 0 ? FadeOutUp : FadeOutDown).delay(i * 30).duration(180).reduceMotion(never);

  const label = copy.words.map((w, i) => [w, copy.lines?.[i]].filter(Boolean).join(' ')).join(' ');

  return (
    <>
      <View
        ref={container}
        onLayout={measureBox}
        accessible={copy.words.length > 0}
        accessibilityRole="header"
        accessibilityLabel={label}
        style={copy.lines ? s.column : [s.wrap, { columnGap: Math.round(size * 0.22) }]}
      >
        {copy.words.map((w, i) => (
            <Animated.View key={key(i, 'item')} entering={enter(i)} exiting={exit(i)} onLayout={remember(key(i, 'item'))}>
              <View style={s.row}>
                <RNText allowFontScaling={false} style={font}>{dotted(i) ? w.slice(0, -1) : w}</RNText>
                {dotted(i) && (
                  <RNText allowFontScaling={false} onLayout={remember(key(i, 'stop'))} style={[font, s.hidden]}>.</RNText>
                )}
              </View>
              {copy.lines?.[i] && (
                <Text color="textMuted" maxFontSizeMultiplier={2} lineBreakStrategyIOS="push-out">{copy.lines[i]}</Text>
              )}
            </Animated.View>
          ))}
      </View>
      {copy.line && (
        // Keyed by its text too, so a new line under the same words swaps on its own.
        <Animated.View key={`${id}:${copy.line}`} entering={enter(copy.words.length)} exiting={exit(copy.words.length)}>
          <Text color="textMuted" maxFontSizeMultiplier={2} lineBreakStrategyIOS="push-out" style={s.line}>{copy.line}</Text>
        </Animated.View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  measurer: { position: 'absolute', left: 0, top: 0, width: 10000, opacity: 0, alignItems: 'flex-start' },
  measure: { fontSize: 100, letterSpacing: -100 / 64 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  column: { rowGap: space.xl },
  row: { flexDirection: 'row' },
  hidden: { color: 'transparent' },
  line: { marginTop: space.m },
});
