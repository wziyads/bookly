import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { MyBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { riyadhDay, formatTime } from '@/lib/dates';
import { dayChipLabel } from '@/features/biz/calendar/dayLabel';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useOpenLink } from '@/lib/useOpenLink';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useMyPets } from '@/state/queries';
import { petLine } from '@/features/pets/petText';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Screen, Txt } from '@/theme/ui';

import { HomePrice, Notice } from '@/features/booking/parts';

import { usePassed, useBookingWhen } from './BookingRow';
import { RateVisit } from '@/features/reviews/RateVisit';

import { CancelBooking, cancelFrom, FreeCancelLine } from './CancelBooking';
import { StatusBadge } from './StatusBadge';

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt>{value}</Txt>
    </View>
  );
}

export function BookingBody({ booking: b }: { booking: MyBooking }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const now = useClock();
  const when = useBookingWhen(b);
  const { open: openLink, failed: callFailed } = useOpenLink();
  const [cancelled, setCancelled] = useState(false);
  // Held here: the refetch after a failed cancel can remove the cancel button, and the message must stay.
  const [notice, setNotice] = useState<string | null>(null);

  // Right after cancelling, show the result without waiting for the lists to refetch.
  const status = cancelled && b.status === 'confirmed' ? 'cancelled_by_customer' : b.status;
  const passed = usePassed({ ...b, status });
  // A home visit can be cancelled until the staff member leaves, a visit in the shop until its start.
  const canCancel = status === 'confirmed' && now().getTime() < Date.parse(cancelFrom(b));
  const onTheWay = status === 'confirmed' && b.atHome && !canCancel && now().getTime() < Date.parse(b.start);

  const call = () => openLink(`tel:${b.businessPhone}`);
  // A pet's booking: its kind and size while it is still one of the customer's pets.
  const ready = useAuth().status === 'ready';
  const pet = useMyPets(ready && b.petId !== null).data?.find((p) => p.id === b.petId) ?? null;

  return (
    <Screen scroll>
      <Button label={t('bookings.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/bookings'))} />
      <Txt variant="title" heading>{t('bookings.detailTitle')}</Txt>
      <StatusBadge status={status} passed={passed} />
      <Card style={{ gap: space.md }}>
        <Line label={t('bookings.business')} value={localName(b.businessNameAr, b.businessNameEn, lang)} />
        <Line label={t('bookings.service')} value={b.siteVisit ? t('visit.title') : localName(b.serviceNameAr, b.serviceNameEn, lang)} />
        {b.petId ? (
          <View style={{ gap: space.xs }}>
            <Txt variant="small" muted>{t('bookings.pet')}</Txt>
            <Txt>{b.personName}</Txt>
            {pet ? <Txt muted>{petLine(pet)}</Txt> : null}
          </View>
        ) : <Line label={t('bookings.person')} value={b.personName} />}
        {b.staffName ? <Line label={t('bookings.staff')} value={b.staffName} /> : null}
        <Line label={t('bookings.date')} value={when.date} />
        <Line label={t('bookings.time')} value={when.time} />
        {b.atHome ? (
          <View style={{ gap: space.xs }}>
            <Txt variant="small" muted>{t('bookings.place')}</Txt>
            <Txt>{t('bookings.atHome')}</Txt>
            {b.homeAddress ? <Txt muted>{b.homeAddress}</Txt> : null}
          </View>
        ) : null}
        {b.notes ? <Line label={t('bookings.notes')} value={b.notes} /> : null}
        <View style={{ gap: space.xs }}>
          {b.siteVisit ? (
            // A venue's site visit (0043) is free: nothing to pay.
            <Txt variant="heading" color={colors.primary}>{t('visit.free')}</Txt>
          ) : b.atHome ? (
            <HomePrice
              price={b.price}
              fee={b.travelFee}
              labels={{ service: t('bookings.servicePrice'), fee: t('bookings.travelFee'), total: t('bookings.total'), vat: t('bookings.vat') }}
            />
          ) : (
            <>
              <Txt variant="small" muted>{t('bookings.price')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
                <Txt variant="heading">{formatSar(b.price, lang)}</Txt>
                <Txt variant="small" muted>{t('bookings.vat')}</Txt>
              </View>
            </>
          )}
          {b.siteVisit ? null : <Txt color={colors.accent}>{t(b.atHome ? 'bookings.payAtVisit' : 'bookings.payAtBusiness')}</Txt>}
        </View>
      </Card>
      {notice ? <Notice text={notice} /> : null}
      <RateVisit bookingId={b.id} />
      {canCancel && !b.siteVisit ? <FreeCancelLine from={cancelFrom(b)} hours={b.cancelFreeHours} ns="bookings" /> : null}
      {canCancel && b.atHome ? <Txt variant="small" muted>{t('bookings.homeLeaves', { when: dayChipLabel(riyadhDay(new Date(b.busyFrom)), now()) + ' ' + formatTime(b.busyFrom, lang) })}</Txt> : null}
      {canCancel ? <CancelBooking booking={b} onCancelled={() => { setNotice(null); setCancelled(true); }} onNotice={setNotice} /> : null}
      {onTheWay ? <Txt muted>{t('bookings.homeOnTheWay')}</Txt> : null}
      {b.businessPhone ? <Button label={t('bookings.call')} variant="secondary" onPress={call} /> : null}
      {callFailed ? <Txt color={colors.danger}>{t('bookings.callFailed')}</Txt> : null}
      <Button label={t('bookings.bookAgain')} variant={canCancel ? 'secondary' : 'primary'} onPress={() => router.push(`/business/${b.businessId}`)} />
    </Screen>
  );
}
