import { I18nManager, Text, View } from 'react-native';

import type { BookingStatus } from '@/data/types';
import { t } from '@/i18n';
import { Icon, type IconName } from '@/theme/Icon';
import { letterRoom, maxGrowth, radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

const icons: Record<BookingStatus, IconName> = {
  pending_payment: 'hourglass', confirmed: 'check-circle', completed: 'check', no_show: 'eye-off',
  cancelled_by_customer: 'close-circle', cancelled_by_business: 'close-circle',
};

/**
 * A small labelled badge (never colour alone). The icon and label are one line of text in the app's direction rather
 * than a row: on first render React Native laid the calendar cards' badge rows out left to right in Arabic (the icon
 * on the wrong side until the screen re-laid out).
 */
export function Badge({ icon, label, color }: { icon: IconName; label: string; color: string }) {
  return (
    <View style={{ alignSelf: 'flex-start', paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: color }}>
      {/* Read as the label, not the icon font's character. The mark sets the line's direction on Android, which takes it
          from the first strong character (the icon's counts as left to right); writingDirection does it on iOS. */}
      <Text textBreakStrategy="simple" maxFontSizeMultiplier={maxGrowth.small} accessibilityLabel={label} style={{ ...letterRoom, writingDirection: I18nManager.isRTL ? 'rtl' : 'ltr' }}>
        {I18nManager.isRTL ? '\u200F' : '\u200E'}
        <Icon name={icon} size={14} color={color} />
        {'\u2009'}
        <Txt variant="small" color={color}>{label}</Txt>
      </Text>
    </View>
  );
}

/** The booking state in the business's words ("Cancelled by the customer", not "by you"). */
export function BizStatusBadge({ status }: { status: BookingStatus }) {
  const { colors } = useTheme();
  const color = status === 'confirmed' || status === 'completed' ? colors.primary : status === 'pending_payment' ? colors.accent : colors.danger;
  return <Badge icon={icons[status]} label={t(`bizCal.status.${status}`)} color={color} />;
}
