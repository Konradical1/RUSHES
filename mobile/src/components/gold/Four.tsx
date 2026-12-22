import Svg, { Path } from 'react-native-svg';

// Fixed optical bounds at every scale, independent of font metrics and Dynamic Type.
export function Four({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" pointerEvents="none" accessible={false}>
      <Path d="M20.5 28V4H18L5 20.5H27" stroke={color} strokeWidth={5.6}
        strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
