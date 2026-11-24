import { LinearGradient } from 'expo-linear-gradient';
import type { StyleProp, ViewStyle } from 'react-native';

import { Icon, type IconName } from './Icon';
import { PressableScale } from './motion';
import { minTouch, radius, raised, space, useTheme, type CategoryColors } from './tokens';
import { Txt } from './ui';

const BADGE = 54;

/** A category tile: a white icon on the category's gradient, over its full name (up to two lines). */
export function IconTile({ label, icon, palette, onPress, style }: {
  label: string; icon: IconName; palette: CategoryColors; onPress: () => void; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[{
        minHeight: minTouch, alignItems: 'center', gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.sm,
        borderRadius: radius.lg, backgroundColor: colors.surface, ...raised(colors),
      }, style]}>
      <LinearGradient
        colors={[palette.from, palette.to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: BADGE, height: BADGE, borderRadius: BADGE / 2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color="#FFFFFF" />
      </LinearGradient>
      <Txt variant="small" style={{ fontFamily: 'IBMPlexSansArabic_600SemiBold', textAlign: 'center' }} numberOfLines={2}>{label}</Txt>
    </PressableScale>
  );
}
