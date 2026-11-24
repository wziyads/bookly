import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Image, View } from 'react-native';

import { categoryIcon, categoryPalette } from '@/lib/categoryLook';

import { Icon } from './Icon';
import { Pattern } from './Pattern';
import { radius, space, useTheme } from './tokens';
import { Txt } from './ui';

/**
 * A business's cover: its photo, or (no photo, or not readable) its category's gradient with a light pattern and the
 * category icon in white. `badge` is a small pill in the top corner (the earliest free time); `children` overlay the cover.
 */
export function Cover({ url, categorySlug, height, badge, children }: { url?: string | null; categorySlug: string; height: number; badge?: string | null; children?: ReactNode }) {
  const { colors, isDark } = useTheme();
  const icon = categoryIcon(categorySlug);
  const palette = categoryPalette(categorySlug, isDark);
  // A photo that signs but will not load (expired link, offline, broken file) falls back to the pattern; a new url tries again.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = Boolean(url) && url !== failedUrl;
  return (
    <View style={{ height, overflow: 'hidden', backgroundColor: palette.to }}>
      {showPhoto ? (
        <Image testID="cover-image" accessibilityIgnoresInvertColors source={{ uri: url as string }} style={{ width: '100%', height: '100%' }} resizeMode="cover"
          onError={() => setFailedUrl(url ?? null)} />
      ) : (
        <LinearGradient testID="cover-pattern" colors={[palette.from, palette.to]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Pattern color="#FFFFFF" opacity={0.16} />
          <View testID={`cover-icon-${icon}`}>
            <Icon name={icon} size={Math.min(44, height / 3)} color="#FFFFFF" />
          </View>
        </LinearGradient>
      )}
      {badge ? (
        <View style={{ position: 'absolute', top: space.sm, start: space.sm, backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: space.sm, paddingVertical: 2, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="time" size={13} color={colors.primary} />
          <Txt variant="small" color={colors.primary} style={{ fontFamily: 'IBMPlexSansArabic_600SemiBold' }}>{badge}</Txt>
        </View>
      ) : null}
      {children}
    </View>
  );
}
