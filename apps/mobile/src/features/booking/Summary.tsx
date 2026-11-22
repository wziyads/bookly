import { View } from 'react-native';

import type { BusinessDetail, Service, Slot } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { space, useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

import { HomePrice } from './parts';

/** `home`: a home visit's address line and travel fee. */
export interface SummaryData { business: BusinessDetail; service: Service; slot: Slot; person: string; staff: string; home?: { address: string; fee: number } | null }

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt variant={strong ? 'heading' : 'body'}>{value}</Txt>
    </View>
  );
}

/** Who, what, where, when (both calendars) and the price (with the travel fee for a home visit): what the customer commits to. */
export function Summary({ data }: { data: SummaryData }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { business, service, slot, home } = data;
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: space.xs, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Txt variant="small" muted>{t('booking.summary.date')}</Txt>
        <Txt variant="heading" color={colors.primary}>{dualDate(riyadhDay(new Date(slot.start)), lang, hijriFirst)}</Txt>
        <Txt variant="title" color={colors.primary}>
          {t('booking.timeRange', { start: formatTime(slot.start, lang), end: formatTime(slot.end, lang) })}
        </Txt>
      </View>
      <Row label={t('booking.summary.service')} value={localName(service.nameAr, service.nameEn, lang)} strong />
      <Row label={t('booking.summary.business')} value={localName(business.nameAr, business.nameEn, lang)} />
      <Row label={t('booking.summary.person')} value={data.person} />
      <Row label={t('booking.summary.staff')} value={data.staff} />
      {home ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('booking.summary.place')}</Txt>
          <Txt variant="heading">{t('booking.atYourHome')}</Txt>
          <Txt>{home.address}</Txt>
        </View>
      ) : null}
      <View style={{ gap: space.xs, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
        {home ? (
          <HomePrice
            price={service.price}
            fee={home.fee}
            labels={{ service: t('booking.summary.servicePrice'), fee: t('booking.summary.travelFee'), total: t('booking.summary.total'), vat: t('booking.vat') }}
          />
        ) : (
          <>
            <Txt variant="small" muted>{t('booking.summary.price')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
              <Txt variant="title">{formatSar(service.price, lang)}</Txt>
              <Txt variant="small" muted>{t('booking.vat')}</Txt>
            </View>
          </>
        )}
        <Txt color={colors.accent}>{t(home ? 'booking.payAtVisit' : 'booking.payAtBusiness')}</Txt>
        {/* A home visit's free window counts from when the staff member leaves. */}
        <Txt variant="small" muted>{t(home ? 'booking.cancelRuleHome' : 'booking.cancelRule', { hours: hoursPhrase(business.cancelFreeHours, lang) })}</Txt>
      </View>
    </Card>
  );
}
