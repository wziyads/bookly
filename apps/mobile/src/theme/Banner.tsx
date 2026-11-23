import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Pattern } from './Pattern';
import { radius, raised, space, useTheme } from './tokens';
import { Txt } from './ui';

/** A rounded green card with the gold pattern, carrying a screen's title (and optional line or content under it). */
export function Banner({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <LinearGradient
      colors={[colors.heroStart, colors.heroEnd]}
      start={{ x: 1, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={{ borderRadius: radius.xl, padding: space.xl, overflow: 'hidden', gap: space.xs, ...raised(colors) }}>
      <Pattern color={colors.gold} opacity={0.22} />
      <Txt variant="title" heading color={colors.onHero}>{title}</Txt>
      {subtitle ? <Txt color={colors.onHero} style={{ opacity: 0.85 }}>{subtitle}</Txt> : null}
      {children ? <View style={{ gap: space.sm, paddingTop: space.xs }}>{children}</View> : null}
    </LinearGradient>
  );
}
