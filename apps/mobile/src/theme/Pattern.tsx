import { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Defs, Path, Pattern as SvgPattern, Rect } from 'react-native-svg';

/**
 * A subtle diamond lattice (after Najdi door and wall patterns) that fills its parent.
 * Decorative only: hidden from screen readers and never catches touches.
 */
export function Pattern({ color, opacity = 0.18, size = 16 }: { color: string; opacity?: number; size?: number }) {
  const id = `p${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const h = size / 2;
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <SvgPattern id={id} patternUnits="userSpaceOnUse" width={size} height={size}>
          <Path d={`M0 ${h} L${h} 0 L${size} ${h} L${h} ${size} Z`} stroke={color} strokeWidth={1} fill="none" opacity={opacity} />
        </SvgPattern>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
