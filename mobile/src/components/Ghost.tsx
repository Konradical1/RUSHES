import { useIsFocused } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { radius, space, useTheme } from '@/theme';

// One compositor animation for the whole placeholder. Reserve the final geometry and expose one status to VoiceOver.
export function Ghost({ children, label }: { children: ReactNode; label: string }) {
  const opacity = useSharedValue(0.85);
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  useEffect(() => {
    if (focused && !reduced) opacity.set(withRepeat(withTiming(0.44, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true));
    else opacity.set(0.85);
    return () => cancelAnimation(opacity);
  }, [focused, reduced]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View accessible accessibilityLabel={label} accessibilityState={{ busy: true }} pointerEvents="none" style={[s.wrap, pulse]}>{children}</Animated.View>;
}
export function Bone({ w, h, r = radius.tile }: { w: DimensionValue; h: number; r?: number }) {
  const { colors } = useTheme();
  return <View style={{ width: w, height: h, borderRadius: r, backgroundColor: colors.line }} />;
}
export function GhostRows({ count = 4, board = false, label = 'Loading people' }: { count?: number; board?: boolean; label?: string }) {
  return <Ghost label={label}>
    {board && <GhostTiles />}
    {Array.from({ length: count }, (_, i) => <View key={i} style={s.row}>
      {board && <Bone w={14} h={12} />}
      <Bone w={40} h={40} r={20} />
      <View style={s.name}><Bone w={i % 2 ? '60%' : '46%'} h={14} />{!board && <Bone w="79%" h={9} />}</View>
      <Bone w={board ? 42 : 64} h={board ? 16 : 32} r={radius.pill} />
    </View>)}
  </Ghost>;
}
export function GhostTiles() {
  return <View style={s.tiles}>{[0, 1, 2].map(i => <View key={i} style={s.tile}><Bone w="100%" h={152} r={radius.tile} /></View>)}</View>;
}
export function GhostReels() {
  return <Ghost label="Loading reels"><GhostTiles /></Ghost>;
}
export function GhostFaces() {
  return <Ghost label="Loading friends"><View style={[s.tiles, s.faces]}>{[0,1,2,3,4,5].map(i =>
    <View key={i} style={s.face}><Bone w={48} h={48} r={24} /><Bone w={36} h={8} /></View>)}</View></Ghost>;
}
const s = StyleSheet.create({
  wrap: { alignSelf: 'stretch', overflow: 'hidden' },
  row: { minHeight: 68, flexDirection: 'row', gap: space.m, alignItems: 'center', flex: 1 },
  name: { flex: 1, gap: space.s },
  tiles: { flexDirection: 'row', gap: space.m },
  tile: { flex: 1 },
  faces: { paddingHorizontal: space.side, gap: space.l },
  face: { alignItems: 'center', gap: space.s },
});
