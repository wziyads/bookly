import { LinearGradient } from 'expo-linear-gradient';
import { useContext, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { LightStatusBar } from './LightStatusBar';
import { Pattern } from './Pattern';
import { radius, space, useTheme } from './tokens';

/**
 * The deep green header with the gold pattern. `overlap` leaves room at the bottom for something floating over
 * its edge (the Home search bar). Children sit inside, below the status bar. On a page that scrolls, `under` and `onLayout` come
 * from `useHeaderScroll`.
 */
export function HeroHeader({ children, overlap = 0, rounded = true, under, onLayout }: {
  children: ReactNode; overlap?: number; rounded?: boolean; under?: boolean; onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const { colors } = useTheme();
  // The router provides safe-area insets in the app; without a provider (tests) there is no inset.
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  return (
    <LinearGradient
      onLayout={onLayout}
      colors={[colors.heroStart, colors.heroEnd]}
      start={{ x: 1, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={{
        paddingTop: top + space.md,
        paddingHorizontal: space.lg,
        paddingBottom: space.xl + overlap,
        borderBottomLeftRadius: rounded ? radius.xl : 0,
        borderBottomRightRadius: rounded ? radius.xl : 0,
        overflow: 'hidden',
      }}>
      <LightStatusBar on={under} />
      <Pattern color={colors.gold} opacity={0.22} />
      <View style={{ gap: space.sm }}>{children}</View>
    </LinearGradient>
  );
}
