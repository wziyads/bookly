import { router } from 'expo-router';
import { View } from 'react-native';

import { t } from '@/i18n';
import { Icon } from '@/theme/Icon';
import { space, useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

import { Summary, type SummaryData } from './Summary';

/** Shown in place of the steps once booked, so nothing leads back to Confirm. */
export function Done({ bookingId, summary, earlier }: { bookingId: string; summary: SummaryData; earlier: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={36} color={colors.onPrimary} />
        </View>
        <Txt variant="title" heading style={{ textAlign: 'center' }}>{t('booking.doneTitle')}</Txt>
        <Txt muted style={{ textAlign: 'center' }}>{t('booking.doneHint')}</Txt>
      </View>
      {earlier ? (
        <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Txt color={colors.accent}>{t('booking.earlierBooked')}</Txt>
        </View>
      ) : null}
      <Summary data={summary} />
      {/* The booking details route arrives with the next task; the cast goes with it. */}
      <Button label={t('booking.viewBookings')} onPress={() => router.replace(`/booking/${bookingId}` as never)} />
      <Button label={t('booking.backHome')} variant="secondary" onPress={() => router.replace('/')} />
    </View>
  );
}
