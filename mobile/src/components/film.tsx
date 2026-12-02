// The poster look: posters, the words printed on them, the style tag, the streak, grain and glow.
import { Image, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import {
  Image as RNImage, Text as RNText, StyleSheet, View,
  type DimensionValue, type StyleProp, type TextProps as RNTextProps, type ViewStyle,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { useStore } from '@/data/store';
import type { Style } from '@/data/types';
import {
  DISPLAY_MAX_SCALE, fonts, light, motion, OnVideo, radius, space, useTheme, velvet, videoChrome, type ColorToken,
} from '@/theme';

// ---------- Poster ----------

type PosterProps = {
  /** A photo or a video frame: a require()'d asset, a file uri, or an expo-image source. Cached by expo-image. */
  source?: ImageSource | string | number | null;
  /** Darkens the bottom half so words printed there read on any picture. Drawn over the image, under `children`. */
  shade?: boolean;
  /** Degrees. Up to 2 in front, up to 7 at the back of a stack. Dropped with Reduce Motion. */
  tilt?: number;
  /** Nothing inside moves (no video, no ticking countdown): a tilted poster is then drawn once into a bitmap, so its edges come out smooth instead of stepped. */
  still?: boolean;
  /** Size and place it here: give a width (or a height) and it keeps 9:16; pass `aspectRatio` to change that. */
  style?: StyleProp<ViewStyle>;
  /** Drawn inside the frame, over the image: a title, a Caps block, a StyleTag, or a video filling it. Uses the dark colour set. */
  children?: ReactNode;
  /** Set it when the poster is a picture on its own; leave it out when a Press around it carries the label. */
  accessibilityLabel?: string;
};

/**
 * The unit of content: clips, reels, friends and styles all appear as one. 9:16, radius 8, a hairline cream edge and a
 * deep soft shadow. Give it a picture, children, or both. While the picture loads (or if it never does) the frame is a
 * quiet warm dark. For a video under words, leave `shade` off and put `<Shade />` between the video and the words.
 */
export function Poster({ source, shade = false, tilt = 0, still, style, children, accessibilityLabel }: PosterProps) {
  const { isDark } = useTheme();
  const reduced = useReducedMotion();
  return (
    <View
      shouldRasterizeIOS={!!still && tilt !== 0 && !reduced}
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[s.poster, !isDark && s.posterByDay, tilt !== 0 && !reduced && { transform: [{ rotate: `${tilt}deg` }] }, style]}
    >
      <View style={s.frame}>
        {source != null && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={motion.swapMs} />}
        {shade && <Shade />}
        <OnVideo>{children}</OnVideo>
        <View pointerEvents="none" style={s.edge} />
      </View>
    </View>
  );
}

/** A soft dark fall-off under words on a picture or a video. Fills the width of its parent, from the bottom (default) or the top. */
export function Shade({ from = 'bottom', height = '55%' }: { from?: 'top' | 'bottom'; height?: DimensionValue }) {
  const clear = `${videoChrome.bg}00`;
  const mid = `${videoChrome.bg}A6`;
  const deep = `${videoChrome.bg}E6`;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={from === 'bottom' ? [clear, mid, deep] : [deep, mid, clear]}
      locations={from === 'bottom' ? [0, 0.45, 1] : [0, 0.55, 1]}
      style={[s.shade, from === 'bottom' ? { bottom: 0 } : { top: 0 }, { height }]}
    />
  );
}

// ---------- Caps and Streak ----------

type CapsProps = RNTextProps & { size?: number; color?: ColorToken };

/**
 * League Gothic capitals, tracked +4%: the words printed on a poster (the credits block, the line across its top).
 * Never on a control, a heading or a sentence. `size` is in pt and never goes below 15. Lines wrap tight, and the box
 * ends close under the baseline.
 */
export function Caps({ size = 17, color = 'text', style, ...rest }: CapsProps) {
  const { colors } = useTheme();
  const fontSize = Math.max(15, size);
  return (
    <RNText
      maxFontSizeMultiplier={DISPLAY_MAX_SCALE}
      {...rest}
      style={[
        // Capitals stand 0.735 em tall and iOS sets a short line's baseline 0.265 em above its bottom, so 1.06 em holds them whole.
        { fontFamily: fonts.billing, fontSize, lineHeight: Math.ceil(fontSize * 1.06), letterSpacing: fontSize * 0.04 },
        { textTransform: 'uppercase', marginBottom: -Math.round(fontSize * 0.2), color: colors[color] },
        style,
      ]}
    />
  );
}

/** The streak: a plain number of days in bulb yellow (amber by day). `<Streak days={12} />` reads "12 days". */
export function Streak({ days, size = 17 }: { days: number; size?: number }) {
  const words = `${days} ${days === 1 ? 'day' : 'days'}`;
  return <Caps size={size} color="bulb" accessibilityLabel={`${words} in a row`}>{words}</Caps>;
}

// ---------- StyleTag ----------

/** A small pill with the style's name on its colour. Unknown styles get the default colour and their id as name. */
export function StyleTag({ id, style }: { id: Style; style?: StyleProp<ViewStyle> }) {
  const g = useStore().genre(id);
  return (
    <View style={[s.tag, { backgroundColor: g.color }, style]}>
      <RNText maxFontSizeMultiplier={1.3} numberOfLines={1} style={s.tagText}>{g.name.toLowerCase()}</RNText>
    </View>
  );
}

// ---------- Grain and Glow ----------

/** Film grain over the whole of its parent: one tiled noise image, cream on the dark ground and ink on cream. Put it last, over a screen's background. */
export function Grain() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <RNImage source={require('../../assets/images/grain.png')} resizeMode="repeat" style={[s.grain, { tintColor: colors.text }]} />
    </View>
  );
}

/**
 * The warm light behind a screen's hero: an orange core falling off into a wider velvet one. `size` is the width of
 * the velvet; place it with `style` (position absolute, behind the hero). `color` swaps the core, for a style's
 * colour. By day it is a faint warm wash with no velvet.
 */
export function Glow({ size, color, style }: { size: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const { colors, isDark } = useTheme();
  const source = require('../../assets/images/glow.png');
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      {isDark && <Image source={source} tintColor={velvet} style={StyleSheet.absoluteFill} />}
      <Image source={source} tintColor={color ?? colors.accent} style={[s.core, { opacity: isDark ? 0.5 : 0.22 }]} />
    </View>
  );
}

const s = StyleSheet.create({
  // The outer view has an opaque fill so iOS can draw its shadow from a path; the inner one does the clipping.
  poster: {
    aspectRatio: 9 / 16, borderRadius: radius.poster, backgroundColor: videoChrome.surface,
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 10 },
  },
  posterByDay: { shadowOpacity: 0.28 },
  frame: { flex: 1, borderRadius: radius.poster, overflow: 'hidden' },
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.poster, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(246,239,228,0.32)' },
  shade: { position: 'absolute', left: 0, right: 0 },
  // The hairline keeps the cream "one line" tag visible on the cream ground by day.
  tag: {
    alignSelf: 'flex-start', minHeight: 22, justifyContent: 'center', paddingHorizontal: space.s, borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(20,17,15,0.3)',
  },
  tagText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: light.text },
  grain: { width: '100%', height: '100%', opacity: 0.07 },
  core: { position: 'absolute', left: '19%', top: '19%', width: '62%', height: '62%' },
});
