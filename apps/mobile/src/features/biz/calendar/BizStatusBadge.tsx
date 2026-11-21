import { View } from 'react-native';

import type { BookingStatus } from '@/data/types';
import { t } from '@/i18n';
import { Icon, type IconName } from '@/theme/Icon';
import { radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

const icons: Record<BookingStatus, IconName> = {
  pending_payment: 'hourglass', confirmed: 'check-circle', completed: 'check', no_show: 'eye-off',
  cancelled_by_customer: 'close-circle', cancelled_by_business: 'close-circle',
};

/** A small labelled badge (never colour alone). `kind` picks the label set. */
export function Badge({ icon, label, color }: { icon: IconName; label: string; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.xs, paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: color }}>
      <Icon name={icon} size={14} color={color} />
      <Txt variant="small" color={color}>{label}</Txt>
    </View>
  );
}

/** The booking state in the business's words ("Cancelled by the customer", not "by you"). */
export function BizStatusBadge({ status }: { status: BookingStatus }) {
  const { colors } = useTheme();
  const color = status === 'confirmed' || status === 'completed' ? colors.primary : status === 'pending_payment' ? colors.accent : colors.danger;
  return <Badge icon={icons[status]} label={t(`bizCal.status.${status}`)} color={color} />;
}
