import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

// The eyelids blink in the same ink disc on the podium, in rows and over the full photo.
export function Incognito({ size }: { size: number }) {
  const reduced = useReducedMotion();
  const eyelids = useSharedValue(1);
  useEffect(() => {
    eyelids.set(reduced ? 1 : withRepeat(withDelay(3600, withSequence(
      withTiming(.1, { duration: 80 }), withTiming(1, { duration: 110 }),
    )), -1));
  }, [reduced]);
  const blink = useAnimatedStyle(() => ({ transform: [{ scaleY: eyelids.get() }] }));
  return (
    <LinearGradient pointerEvents="none" accessible={false} colors={['#56416B', '#21192F', '#15121B']}
      style={[s.disc, { width: size, height: size, borderRadius: size / 2 }]}>
      <Animated.View style={blink}>
        <Svg width={size * .77} height={size * .77} viewBox="0 0 32 32">
          <Path fill="#F9E9FF" fillRule="evenodd" d="M1 10Q9 9 16 13Q23 9 31 10C30 24 21 26 16 19C11 26 2 24 1 10ZM6 14Q10 14 13 17Q8 20 6 14ZM26 14Q22 14 19 17Q24 20 26 14Z" />
        </Svg>
      </Animated.View>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#C6A9F899', overflow: 'hidden' },
});
