import { Pressable, View } from 'react-native';

import { Icon, type IconName } from './Icon';
import { minTouch, radius, raised, space, useTheme } from './tokens';
import { Txt } from './ui';

/** A category tile: an icon in a tinted rounded square over a short label. */
export function IconTile({ label, icon, tint, onPress }: { label: string; icon: IconName; tint: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1, minHeight: minTouch, alignItems: 'center', gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.xs,
        borderRadius: radius.lg, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1, ...raised(colors),
      })}>
      <View style={{ width: 46, height: 46, borderRadius: radius.md, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={colors.primary} />
      </View>
      <Txt variant="small" style={{ fontFamily: 'IBMPlexSansArabic_600SemiBold', textAlign: 'center' }} numberOfLines={2}>{label}</Txt>
    </Pressable>
  );
}
