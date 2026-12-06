import { View } from 'react-native';

import { freeCancelUntil } from '@/features/bookings/CancelBooking';
import type { BusinessDetail, GroupArrangement, Service } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { space, useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

/** `start` is the group's first start; each person with how they read ("you (name)" or the name) and their service. */
export interface GroupSummaryData {
  business: BusinessDetail; start: string; arrangement: GroupArrangement; people: { key: string; label: string; service: Service }[];
}

/** When, where, how the people follow each other, each person with service and price, and the total. */
export function GroupSummary({ data }: { data: GroupSummaryData }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { business, start, arrangement, people } = data;
  const now = useClock()();
  const late = business.cancelFreeHours > 0 && now.getTime() >= freeCancelUntil(start, business.cancelFreeHours);
  const total = people.reduce((sum, p) => sum + p.service.price, 0);
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: space.xs, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Txt variant="small" muted>{t('booking.summary.date')}</Txt>
        <Txt variant="heading" color={colors.primary}>{dualDate(riyadhDay(new Date(start)), lang, hijriFirst)}</Txt>
        <Txt variant="title" color={colors.primary}>{t('group.startsAt', { time: formatTime(start, lang) })}</Txt>
      </View>
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('booking.summary.business')}</Txt>
        <Txt>{localName(business.nameAr, business.nameEn, lang)}</Txt>
      </View>
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('bookings.arrangement')}</Txt>
        <Txt variant="heading">{t(`group.${arrangement}`)}</Txt>
        <Txt variant="small" muted>{t(arrangement === 'together' ? 'group.togetherHint' : 'group.sequenceHint')}</Txt>
      </View>
      <View style={{ gap: space.sm }}>
        <Txt variant="small" muted>{t('bookings.people')}</Txt>
        {people.map((p) => (
          <View key={p.key} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
            <View style={{ flex: 1, minWidth: '45%', gap: 2 }}>
              <Txt variant="heading">{p.label}</Txt>
              <Txt>{localName(p.service.nameAr, p.service.nameEn, lang)}</Txt>
              <Txt variant="small" muted>{t('business.duration', { minutes: localDigits(String(p.service.durationMin), lang) })}</Txt>
            </View>
            <Txt>{formatSar(p.service.price, lang)}</Txt>
          </View>
        ))}
      </View>
      <View style={{ gap: space.xs, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Txt variant="small" muted>{t('group.total')}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
          <Txt variant="title">{formatSar(total, lang)}</Txt>
          <Txt variant="small" muted>{t('booking.vat')}</Txt>
        </View>
        <Txt color={colors.accent}>{t('booking.payAtBusiness')}</Txt>
        {late ? (
          <Txt variant="small" color={colors.accent}>{t('booking.lateOnBooking', { hours: hoursPhrase(business.cancelFreeHours, lang) })}</Txt>
        ) : (
          <Txt variant="small" muted>{t('booking.cancelRule', { hours: hoursPhrase(business.cancelFreeHours, lang) })}</Txt>
        )}
      </View>
    </Card>
  );
}
