import { Pressable } from 'react-native';

import { Icon } from './Icon';
import { minTouch, radius, raised, space, useTheme } from './tokens';
import { Txt } from './ui';

/** Looks like a search field; pressing it opens the search screen. */
export function SearchBar({ placeholder, onPress }: { placeholder: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={placeholder}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: minTouch + 4, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs, paddingHorizontal: space.lg,
        borderRadius: radius.lg, backgroundColor: colors.surface, opacity: pressed ? 0.9 : 1, ...raised(colors, 2),
      })}>
      <Icon name="search" size={20} color={colors.muted} />
      <Txt muted style={{ flexShrink: 1 }}>{placeholder}</Txt>
    </Pressable>
  );
}
