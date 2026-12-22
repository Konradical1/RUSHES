import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { Logo, Wordmark } from '@/components/brand';
import { Text } from '@/components/ui';
import { useStore } from '@/data/store';
import { radius, space } from '@/theme';
import { foil, ui } from './Shared';

export function GoldCard({ tilted = false }: { tilted?: boolean }) {
  const { me } = useStore();
  const reduce = useReducedMotion();
  const shine = useSharedValue(-1);
  useEffect(() => {
    if (!reduce) shine.set(withRepeat(withDelay(1800, withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) })), -1, false));
    return () => cancelAnimation(shine);
  }, [reduce]);
  const sheen = useAnimatedStyle(() => ({ transform: [{ translateX: shine.get() * 330 }, { rotate: '23deg' }] }));
  const number = me.id.replaceAll('-', '').slice(-6).toUpperCase();
  return <View style={[s.holder, tilted && { marginHorizontal: space.l, transform: [{ rotate: '-7deg' }] }]}>
    <LinearGradient colors={[foil.edge, foil.glint, foil.mid, '#CF913B', '#FEE7A2']} start={{ x: 0, y: 0.8 }} end={{ x: 1, y: 0.1 }} style={s.card}>
      <Svg width="100%" height="100%" viewBox="0 0 320 185" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        {Array.from({ length: 40 }, (_, i) => <Path key={i} d={`M -10 ${i*3.7+29} C 110 ${196-i*1.9}, 149 ${-80+i*6}, 330 ${i*3.6+31}`} stroke={foil.glint} strokeOpacity={0.6} strokeWidth={0.75} fill="none" />)}
      </Svg>
      <View style={[ui.row, { gap: 6 }]}><Wordmark width={84} ink={foil.ink} /><Text variant="button" style={s.ink}>GOLD</Text></View>
      <View style={s.wink}><Logo height={56} ink={foil.ink} /></View>
      <View><Text variant="label" style={s.ink}>MEMBER</Text>
        <View style={ui.row}><Text variant="title" numberOfLines={1} adjustsFontSizeToFit style={[ui.grow, s.ink]}>{me.username}</Text>
          <Text variant="label" style={s.ink}>№ {number}</Text></View>
      </View>
      {!reduce && <Animated.View pointerEvents="none" style={[s.sheen, sheen]}><LinearGradient colors={['#FFFFFF00','#FFFFFF85','#FFFFFF00']} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFill} /></Animated.View>}
    </LinearGradient>
  </View>;
}
const s = StyleSheet.create({
  holder: { marginVertical: space.m, borderRadius: radius.card, backgroundColor: foil.mid, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
  card: { aspectRatio: 1.76, padding: space.side, borderRadius: radius.card, borderColor: foil.glint, borderWidth: 1, overflow: 'hidden', justifyContent: 'space-between' },
  wink: { position: 'absolute', top: '30%', right: '10%', opacity: 0.79 },
  sheen: { width: 88, height: '200%', top: '-45%', left: '40%', position: 'absolute' },
  ink: { color: foil.ink },
});
