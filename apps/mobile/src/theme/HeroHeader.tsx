import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useContext, type ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { Pattern } from './Pattern';
import { radius, space, useTheme } from './tokens';

/**
 * The deep green header with the gold pattern. `overlap` leaves room at the bottom for something floating over
 * its edge (the Home search bar). Children sit inside, below the status bar.
 */
export function HeroHeader({ children, overlap = 0, rounded = true }: { children: ReactNode; overlap?: number; rounded?: boolean }) {
  const { colors } = useTheme();
  // The router provides safe-area insets in the app; without a provider (tests) there is no inset.
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  // Light clock and battery over the green, only while this screen is in front (Home stays mounted under pushed screens).
  const focused = useIsFocused();
  return (
    <LinearGradient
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
      {focused ? <StatusBar style="light" /> : null}
      <Pattern color={colors.gold} opacity={0.22} />
      <View style={{ gap: space.sm }}>{children}</View>
    </LinearGradient>
  );
}
