import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ColorValue, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Icon, type IconName } from './Icon';
import { useTheme } from './tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Quick and soft, with no wobble: the press should feel like the card gives a little under the finger. */
const SPRING = { damping: 20, stiffness: 320, mass: 0.6 } as const;

/**
 * A Pressable that sinks a little while pressed and springs back. With "Reduce Motion" on, it dims instead of moving.
 * `style` must be a plain style (not a function of `pressed`): the press look is this component's job.
 */
export function PressableScale({ style, onPressIn, onPressOut, scaleTo = 0.96, ...rest }: Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>; scaleTo?: number;
}) {
  const reduceMotion = useReducedMotion();
  const pressed = useSharedValue(0);
  // The animated style comes after `style`, so the dim multiplies the style's own opacity (a disabled button's 0.5).
  const baseOpacity = StyleSheet.flatten(style)?.opacity ?? 1;
  const look = useAnimatedStyle(() => (reduceMotion
    ? { opacity: baseOpacity * (1 - pressed.value * 0.15) }
    : { transform: [{ scale: 1 - pressed.value * (1 - scaleTo) }] }));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => { pressed.value = withSpring(1, SPRING); onPressIn?.(e); }}
      onPressOut={(e) => { pressed.value = withSpring(0, SPRING); onPressOut?.(e); }}
      style={[style, look]}
    />
  );
}

/**
 * Fades its children in while they rise into place, `index` steps after the first (a list comes in one after another).
 * Skipped when the phone asks for reduced motion.
 */
export function Appear({ index = 0, style, children }: { index?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Animated.View
      entering={FadeInDown.duration(380).delay(Math.min(index, 8) * 55).reduceMotion(ReduceMotion.System)}
      style={style}>
      {children}
    </Animated.View>
  );
}

/**
 * A tab bar icon. The tab bar draws two copies of each icon, `focused` and not, and crossfades between them, so
 * `focused` never changes for a copy: the focused copy carries the soft green pill, and `current` (this tab is the
 * route on screen) makes it pop each time its tab becomes current. With "Reduce Motion" on, it does not pop.
 */
export function TabIcon({ name, color, focused, current = focused }: { name: IconName; color: ColorValue; focused: boolean; current?: boolean }) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const pop = useSharedValue(1);
  useEffect(() => {
    if (focused && current && !reduceMotion) {
      pop.value = withSequence(withTiming(0, { duration: 0 }), withSpring(1, { damping: 12, stiffness: 260, mass: 0.6 }));
    }
  }, [focused, current, reduceMotion, pop]);
  const pill = useAnimatedStyle(() => ({ transform: [{ scaleX: 0.6 + pop.value * 0.4 }] }));
  const icon = useAnimatedStyle(() => ({ transform: [{ scale: 0.85 + pop.value * 0.15 }] }));
  return (
    <View style={{ width: 56, height: 30, alignItems: 'center', justifyContent: 'center' }}>
      {focused ? <Animated.View style={[{ position: 'absolute', inset: 0, borderRadius: 15, backgroundColor: `${colors.primary}1F` }, pill]} /> : null}
      <Animated.View style={focused ? icon : undefined}>
        <Icon name={name} color={color} />
      </Animated.View>
    </View>
  );
}
