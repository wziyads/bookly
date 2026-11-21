import { View } from 'react-native';

import type { Serves } from '@/data/types';
import { t } from '@/i18n';
import { radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

/** Who a business serves, always written out: colour never carries the meaning. */
export function ServesBadge({ serves }: { serves: Serves }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.primary }}>
      <Txt variant="small" color={colors.primary}>{t(`serves.${serves}`)}</Txt>
    </View>
  );
}
