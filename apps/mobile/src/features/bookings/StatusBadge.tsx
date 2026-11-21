import { View } from 'react-native';

import type { BookingStatus } from '@/data/types';
import { t } from '@/i18n';
import { Icon, type IconName } from '@/theme/Icon';
import { radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

const icons: Record<BookingStatus, IconName> = {
  pending_payment: 'hourglass',
  confirmed: 'check-circle',
  completed: 'check',
  no_show: 'eye-off',
  cancelled_by_customer: 'close-circle',
  cancelled_by_business: 'close-circle',
};

/** The booking state as an icon and a word, so it never depends on colour alone. */
export function StatusBadge({ status, passed = false }: { status: BookingStatus; passed?: boolean }) {
  const { colors } = useTheme();
  const color = passed ? colors.muted : status === 'confirmed' || status === 'completed' ? colors.primary : status === 'pending_payment' ? colors.accent : colors.danger;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: space.xs,
        paddingVertical: space.xs,
        paddingHorizontal: space.sm,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: color,
      }}>
      <Icon name={passed ? 'time' : icons[status]} size={16} color={color} />
      <Txt variant="small" color={color}>{passed ? t('bookings.timePassed') : t(`bookings.status.${status}`)}</Txt>
    </View>
  );
}
