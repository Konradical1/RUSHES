import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, View, type HostInstance } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';

import { ReelVideo } from '@/components/ReelVideo';
import { Text } from '@/components/ui';
import { sampleVideos, styleNames } from '@/data/mock';
import type { Style } from '@/data/types';
import { pop, tap } from '@/lib/feedback';
import { radius, space, type, videoChrome } from '@/theme';
import type { Stop } from './Words';

/** The four sample reels and the style each one shows off. */
const SAMPLES: Style[] = ['nature', 'roast', 'tiktokvoice', 'familyguy'];
const STAMP = 24;
const never = ReduceMotion.Never;

type Props = {
  stage: RefObject<HostInstance | null>;
  stop: Stop | undefined; // the full stop the stamps fly from
  liked: Style[];
  onToggle: (style: Style) => void;
};

/** Page 5: a 2 by 2 grid of sample reels, playing muted, filling the space above the button (never taller than 9:16). */
export function Samples({ stage, stop, liked, onToggle }: Props) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const gap = space.m;
  const tileW = box ? Math.floor((box.width - gap) / 2) : 0;
  const tileH = box ? Math.floor(Math.min((box.height - gap) / 2, (tileW * 16) / 9)) : 0;

  return (
    <View style={s.area} onLayout={(e) => setBox(e.nativeEvent.layout)}>
      {tileH > 0 && (
        <View style={[s.grid, { width: tileW * 2 + gap, gap }]}>
          {SAMPLES.map((style, i) => (
            <Tile
              key={style}
              style={style}
              video={sampleVideos[i]}
              w={tileW}
              h={tileH}
              on={liked.includes(style)}
              stage={stage}
              stop={stop}
              onToggle={onToggle}
            />
          ))}
        </View>
      )}
    </View>
  );
}

type TileProps = {
  style: Style; video: number; w: number; h: number; on: boolean;
  stage: RefObject<HostInstance | null>; stop: Stop | undefined; onToggle: (style: Style) => void;
};

function Tile({ style, video, w, h, on, stage, stop, onToggle }: TileProps) {
  const reduced = useReducedMotion();
  const ref = useRef<HostInstance>(null);
  const from = useSharedValue({ x: 0, y: 0, scale: 1 });
  const t = useSharedValue(on ? 1 : 0); // 0 at the full stop (or gone), 1 stamped on the corner
  const shown = useSharedValue(on ? 1 : 0);

  // The stamp's centre inside the tile.
  const cx = w - space.m - STAMP / 2;
  const cy = space.m + STAMP / 2;

  useEffect(() => {
    if (!on) {
      shown.value = withTiming(0, { duration: 160, reduceMotion: never });
      return;
    }
    if (reduced || !stop || !stage.current) {
      t.value = 1;
      shown.value = withTiming(1, { duration: 220, reduceMotion: never });
      return;
    }
    // A copy of the dot leaves the full stop and stamps onto this tile's corner.
    ref.current?.measureLayout(stage.current, (x, y) => {
      from.value = { x: stop.x - (x + cx), y: stop.y - (y + cy), scale: stop.d / STAMP };
      t.value = 0;
      shown.value = 1;
      t.value = withSpring(1, { damping: 22, stiffness: 200, mass: 1, reduceMotion: never }); // lands firmly, barely overshoots
    });
  }, [on]);

  const stamp = useAnimatedStyle(() => {
    const k = 1 - t.value;
    return {
      opacity: shown.value,
      transform: [
        { translateX: from.value.x * k },
        { translateY: from.value.y * k },
        { scale: (from.value.scale * k + t.value) * (0.4 + 0.6 * shown.value) },
      ],
    };
  });

  const press = () => {
    if (on) tap();
    else pop();
    onToggle(style);
  };

  return (
    <Pressable
      ref={ref}
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={`${styleNames[style]} sample reel`}
      accessibilityHint={on ? 'Removes this style.' : "Picks this style for your reels."}
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [{ width: w, height: h }, pressed && s.pressed]}
    >
      {/* Clipped separately, so the stamp can fly in from outside the tile. */}
      <View style={s.tile}>
        <ReelVideo source={video} active />
        <LinearGradient colors={[`${videoChrome.bg}E6`, `${videoChrome.bg}A6`, `${videoChrome.bg}00`]} style={s.scrim} pointerEvents="none" />
        <Text variant="caption" maxFontSizeMultiplier={1.4} numberOfLines={2} style={s.name}>{styleNames[style]}</Text>
      </View>
      <Animated.View pointerEvents="none" style={[s.stamp, { left: cx - STAMP / 2, top: cy - STAMP / 2 }, stamp]} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  area: { flex: 1, justifyContent: 'center', marginTop: space.xl }, // a margin, so the measured height is all grid
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
  tile: { flex: 1, borderRadius: radius.card, overflow: 'hidden', backgroundColor: videoChrome.surface },
  pressed: { opacity: 0.85 },
  // The label rides at the top, level with the stamp. The reel's own caption sits a little below the
  // middle, and once large text makes the tiles wide, a label at the bottom runs into it.
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, height: '30%' },
  name: {
    position: 'absolute', left: space.m, right: space.m + STAMP + space.s, top: space.m + (STAMP - type.caption.lineHeight) / 2,
    color: videoChrome.text, fontWeight: '600',
  },
  stamp: {
    position: 'absolute', width: STAMP, height: STAMP, borderRadius: STAMP / 2,
    backgroundColor: videoChrome.accent, borderWidth: 2, borderColor: videoChrome.text,
    shadowColor: videoChrome.bg, shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 1 },
  },
});
