import { Ghost, Bone } from '@/components/Ghost';
// Pieces the board, the photo viewer and both voting screens share: a contest photo drawn whole, its thumbnail, the
// stand-in for one you can't see, and the house players' mark.
import { LinearGradient } from 'expo-linear-gradient';
import { Image, type ImageLoadEventData } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';

import { Press } from '@/components/ui';
import { HouseMark as Mark } from '@/components/friends/pieces';
import { motion, radius, useTheme, videoChrome } from '@/theme';

// ---------- the voting cards ----------

/** Where a voting card is: in front (yours to vote on), waiting behind it, or flying off once voted on. */
export type Role = 'front' | 'back' | 'leaving';
const SNAP = motion.snap; // on its own: a worklet that reads `motion` copies all of it
/** About how long the next card takes to spring forward. Looking starts once it is there. */
const ARRIVE_MS = 200;

/** 0 waiting behind, 1 in front: it springs forward when it becomes the front card. */
export function useArrive(role: Role) {
  const reduced = useReducedMotion();
  const arrive = useSharedValue(role === 'front' ? 1 : 0);
  useEffect(() => {
    if (role === 'front') arrive.set(reduced ? 1 : withSpring(1, SNAP));
    else if (role === 'back') arrive.set(0);
  }, [role]);
  return arrive;
}

/**
 * How long a card has been looked at, in ms: from when it was in front with its photos on screen (the later of the
 * two), so a photo still loading doesn't count. `need`: a bit for each photo that has a link (1 the first, 2 the
 * second). Give `displayed(i)` to photo i's onDisplay.
 */
export function useLook(role: Role, need: number) {
  const at = useRef({ seen: 0, shownAt: 0, frontAt: 0 });
  useEffect(() => {
    if (role === 'front') at.current.frontAt = Date.now() + ARRIVE_MS;
  }, [role]);
  return {
    displayed: (i: number) => {
      if (at.current.seen & (1 << i)) return;
      at.current.seen |= 1 << i;
      at.current.shownAt = Date.now();
    },
    look: () => {
      const { seen, shownAt, frontAt } = at.current;
      if (!frontAt || (seen & need) !== need) return 0;
      return Math.max(0, Date.now() - Math.max(shownAt, frontAt));
    },
  };
}

/** The small "…" over a photo, for reporting it. Kept outside the photo's own gesture, so a tap on it is only this. */
export function More({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Press onPress={onPress} hitSlop={8} accessibilityLabel="Report this photo" style={[s.more, style]}>
      <SymbolView name="ellipsis" size={16} weight="bold" tintColor={videoChrome.text} />
    </Press>
  );
}

/** A signed link changes every time it is signed, so the cache goes by the entry instead. */
const source = (id: string, uri: string) => ({ uri, cacheKey: `entry-${id}` });

type PhotoProps = {
  id: string; uri: string | null; onDisplay?: () => void; style?: StyleProp<ViewStyle>; children?: ReactNode;
  /** Where the whole photo sits in the box, when not the middle of it. */
  place?: { top: number; height: number }; onLoad?: (e: ImageLoadEventData) => void; label?: string;
};

/**
 * A contest photo whole (never cropped: it is being judged), on a blurred, darkened copy of itself that fills the rest
 * of the box. `onDisplay`: it is on screen, for timing how long it was looked at. Dark whatever the system scheme.
 */
export function Photo({ id, uri, onDisplay, style, children, place, onLoad, label }: PhotoProps) {
  return (
    <View style={[s.photo, style]}>
      {uri && (
        <>
          <Image source={source(id, uri)} blurRadius={40} contentFit="cover" style={StyleSheet.absoluteFill} />
          <View style={s.dim} />
          <Image source={source(id, uri)} contentFit="contain" transition={place ? 0 : motion.swapMs} onDisplay={onDisplay} onLoad={onLoad} accessibilityLabel={label} style={[StyleSheet.absoluteFill, place]} />
        </>
      )}
      {children}
    </View>
  );
}

/**
 * A row's or the podium's picture: the photo cropped to fill, or (`uri` null: a face in it and you are not friends,
 * or it is not signed yet) a grey ground with a crossed eye, which says "there is a photo here" without showing it.
 */
export function Thumb({ id, uri, style }: { id: string | null; uri: string | null; color: string; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[s.thumb, { backgroundColor: colors.surface }, style]}>
      {id && uri ? (
        <Image source={source(id, uri)} contentFit="cover" transition={motion.swapMs} style={StyleSheet.absoluteFill} />
      ) : id ? (
        <View style={[StyleSheet.absoluteFill, { justifyContent: 'center' }]}>
          <Ghost label="Loading photo"><Bone w="100%" h={240} /></Ghost>
        </View>
      ) : (
        <>
          {/* Grey, not the owner's colour (the page has one hue): a soft fall of light, and the eye on a small disc. */}
          <LinearGradient colors={[colors.surface, colors.fill]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <View style={[s.lock, { backgroundColor: colors.surface }]}>
            <SymbolView name="eye.slash.fill" size={12} weight="semibold" tintColor={colors.textMuted} />
          </View>
        </>
      )}
    </View>
  );
}

/** The two masks by a house player's name, the same mark as on their profile: one of RUSHES's own characters, there so the board is never empty. */
export function HouseMark({ color }: { color?: string }) {
  return <Mark size={13} color={color} />;
}

const s = StyleSheet.create({
  photo: { overflow: 'hidden', backgroundColor: videoChrome.surface },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: `${videoChrome.bg}66` },
  thumb: { overflow: 'hidden', borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center' },
  lock: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  more: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: `${videoChrome.bg}99` },
});
