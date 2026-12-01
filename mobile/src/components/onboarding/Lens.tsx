import { Image } from 'expo-image';
import { AssetField, Query } from 'expo-media-library';
import { useEffect, useState, type RefObject } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated';

import { shutter } from '@/lib/feedback';
import { motion, radius, space, useTheme } from '@/theme';
import { useStageRect, type Shape } from './Dot';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TILTS = [-8, 6, -4, 9, -7, 5, -10, 7];
const never = ReduceMotion.Never;

type Props = {
  stage: RefObject<HostInstance | null>;
  allowed: boolean; // photo access granted (all or limited)
  onJob: (ring: Shape) => void;
  onNone: () => void; // allowed, and nothing from the last seven days
};

/**
 * Page 4's lens: the dot opens into a ring in the middle of this area, and once photos are allowed up to
 * eight from the last seven days pop out of it at slight angles. They are read here and nowhere else.
 */
export function Lens({ stage, allowed, onJob, onNone }: Props) {
  const { ref, rect, onLayout } = useStageRect(stage);
  const [ids, setIds] = useState<string[]>([]);
  const ring = rect ? Math.round(Math.max(88, Math.min(140, Math.min(rect.w, rect.h) * 0.34))) : 0;

  useEffect(() => {
    if (rect) onJob({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, w: ring, h: ring, ring: true });
  }, [rect, ring]);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    new Query()
      .gte(AssetField.CREATION_TIME, Date.now() - WEEK_MS)
      .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
      .limit(8)
      .exeForMetadata()
      .then((items) => {
        if (!live) return;
        if (!items.length) return onNone();
        setIds(items.map((a) => a.id));
        shutter();
      })
      .catch(() => {}); // a failed read is not "nothing": the ring just stays empty
    return () => {
      live = false;
    };
  }, [allowed]);

  // Thumbnails sit on a circle around the ring, as big as the space allows.
  const thumbW = rect ? Math.round(Math.max(44, Math.min(64, Math.min(rect.w, rect.h) * 0.18))) : 0;
  const thumbH = Math.round((thumbW * 4) / 3);
  const orbit = rect ? Math.max(ring / 2 + thumbH / 2, Math.min(rect.w / 2 - thumbW, rect.h / 2 - thumbH / 2 - space.s)) : 0;

  return (
    <View
      ref={ref}
      onLayout={onLayout}
      style={s.area}
      accessible={ids.length > 0}
      accessibilityLabel={`${ids.length} of your photos from the last 7 days`}
    >
      {rect && ids.map((id, i) => {
        const a = (-90 + (i * 360) / ids.length) * (Math.PI / 180);
        return (
          <Thumb
            key={id}
            uri={id}
            index={i}
            w={thumbW}
            h={thumbH}
            dx={Math.cos(a) * orbit}
            dy={Math.sin(a) * orbit * 0.92}
            left={rect.w / 2 - thumbW / 2}
            top={rect.h / 2 - thumbH / 2}
          />
        );
      })}
    </View>
  );
}

type ThumbProps = { uri: string; index: number; w: number; h: number; dx: number; dy: number; left: number; top: number };

function Thumb({ uri, index, w, h, dx, dy, left, top }: ThumbProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  const opacity = useSharedValue(0);

  useEffect(() => {
    const delay = index * 55;
    opacity.value = withDelay(delay, withTiming(1, { duration: reduced ? 220 : 120, reduceMotion: never }), never);
    if (!reduced) t.value = withDelay(delay, withSpring(1, { ...motion.spring, reduceMotion: never }), never);
  }, [index, reduced, opacity, t]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { translateX: dx * t.value },
      { translateY: dy * t.value },
      { scale: 0.3 + 0.7 * t.value },
      { rotate: `${TILTS[index % TILTS.length] * t.value}deg` },
    ],
  }));

  return (
    <Animated.View style={[s.thumb, { left, top, width: w, height: h, backgroundColor: colors.surface, borderColor: colors.bg }, style]}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={{ duration: 120, effect: 'cross-dissolve', timing: 'ease-out' }} />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  area: { flex: 1 },
  thumb: { position: 'absolute', borderRadius: radius.card - 4, borderWidth: 2, overflow: 'hidden' },
});
