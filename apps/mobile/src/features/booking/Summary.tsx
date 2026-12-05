import { View } from 'react-native';

import type { BusinessDetail, PetSize, Service, Slot } from '@/data/types';
import { freeCancelUntil } from '@/features/bookings/CancelBooking';
import { sizeText } from '@/features/pets/petText';
import { currentLang, t } from '@/i18n';
import { dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { space, useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

import { HomePrice } from './parts';

/**
 * `home`: a home visit's address line and travel fee. `forPet`: `person` is the pet's name. `price`: what the visit
 * costs before any travel fee (a pet's size price; the service's when left out), `petSize` the size it is for.
 * `visit`: a venue's site visit (0043), named in Bookly's words, free, received by whoever is free.
 */
export interface SummaryData {
  business: BusinessDetail; service: Service; slot: Slot; person: string; staff: string; home?: { address: string; fee: number } | null;
  forPet?: boolean; price?: number; petSize?: PetSize | null; visit?: boolean;
}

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
  const hours = business.cancelFreeHours;
  const now = useClock()();
  // The free window has already ended (counted from the start; a home visit's departure is not known before booking).
  const late = hours > 0 && now.getTime() >= freeCancelUntil(slot.start, hours);
  const price = data.price ?? service.price;
  // Which size the price is for, when the service is priced by size.
  const sizeNote = data.forPet && data.petSize && service.sizePrices ? t('booking.sizePrice', { size: sizeText(data.petSize) }) : null;
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: space.xs, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Txt variant="small" muted>{t('booking.summary.date')}</Txt>
        <Txt variant="heading" color={colors.primary}>{dualDate(riyadhDay(new Date(slot.start)), lang, hijriFirst)}</Txt>
        <Txt variant="title" color={colors.primary}>
          {t('booking.timeRange', { start: formatTime(slot.start, lang), end: formatTime(slot.end, lang) })}
        </Txt>
      </View>
      <Row label={t('booking.summary.service')} value={data.visit ? t('visit.title') : localName(service.nameAr, service.nameEn, lang)} strong />
      <Row label={t('booking.summary.business')} value={localName(business.nameAr, business.nameEn, lang)} />
      <Row label={t(data.forPet ? 'booking.summary.pet' : 'booking.summary.person')} value={data.person} />
      {data.visit ? null : <Row label={t(data.forPet ? 'booking.summary.staffClinic' : 'booking.summary.staff')} value={data.staff} />}
      {home ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('booking.summary.place')}</Txt>
          <Txt variant="heading">{t('booking.atYourHome')}</Txt>
          <Txt>{home.address}</Txt>
        </View>
      ) : null}
      <View style={{ gap: space.xs, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
        {data.visit ? (
          <Txt variant="title" color={colors.primary}>{t('visit.free')}</Txt>
        ) : home ? (
          <HomePrice
            price={price}
            fee={home.fee}
            labels={{ service: t('booking.summary.servicePrice'), fee: t('booking.summary.travelFee'), total: t('booking.summary.total'), vat: t('booking.vat') }}
          />
        ) : (
          <>
            <Txt variant="small" muted>{t('booking.summary.price')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
              <Txt variant="title">{formatSar(price, lang)}</Txt>
              <Txt variant="small" muted>{t('booking.vat')}</Txt>
            </View>
            {sizeNote ? <Txt variant="small" muted>{sizeNote}</Txt> : null}
          </>
        )}
        {data.visit ? null : <Txt color={colors.accent}>{t(home ? 'booking.payAtVisit' : 'booking.payAtBusiness')}</Txt>}
        {/* A home visit's free window counts from when the staff member leaves. */}
        {/* A free visit is not held to the venue's free-cancel hours (they are for its sessions). */}
        {data.visit ? null : late ? (
          <Txt variant="small" color={colors.accent}>{t(home ? 'booking.lateOnBookingHome' : 'booking.lateOnBooking', { hours: hoursPhrase(hours, lang) })}</Txt>
        ) : (
          <Txt variant="small" muted>{t(home ? 'booking.cancelRuleHome' : 'booking.cancelRule', { hours: hoursPhrase(hours, lang) })}</Txt>
        )}
      </View>
    </Card>
  );
}
