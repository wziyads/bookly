import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { MyBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useOpenLink } from '@/lib/useOpenLink';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useReviewableBookings } from '@/state/queries';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, ErrorText, Screen, Txt } from '@/theme/ui';

import { Notice } from '@/features/booking/parts';
import { MyReview } from '@/features/reviews/MyReview';
import { RateVisit } from '@/features/reviews/RateVisit';

import { CancelBooking, FreeCancelLine } from './CancelBooking';
import { groupStatus, lastStart } from './groups';
import { StatusBadge } from './StatusBadge';

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt>{value}</Txt>
    </View>
  );
}

/** A group booking: the group, each person with service, staff, time and price, the total, and one cancel for all. */
export function GroupBookingBody({ rows }: { rows: MyBooking[] }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const now = useClock();
  const { status: authStatus, profile } = useAuth();
  const hijriFirst = profile?.hijriFirst ?? true;
  const reviewable = useReviewableBookings(authStatus === 'ready');
  const { open: openLink, failed: callFailed } = useOpenLink();
  const [cancelled, setCancelled] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const first = rows[0];
  const size = first.groupSize ?? rows.length;
  // Right after cancelling, everyone still to come shows as cancelled without waiting for the lists to refetch.
  const statusOf = (b: MyBooking) =>
    (cancelled && b.status === 'confirmed' && Date.parse(b.start) > now().getTime() ? 'cancelled_by_customer' : b.status);
  const status = groupStatus(rows, statusOf);
  // As on its card: passed only once the last person's time has begun.
  const passed = status === 'confirmed' && Date.parse(lastStart(rows)) <= now().getTime();
  // Cancelling any person still to come cancels the group.
  const toCancel = rows.find((b) => statusOf(b) === 'confirmed' && now().getTime() < Date.parse(b.start));
  const total = rows.reduce((sum, b) => sum + b.price, 0);
  const rateId = rows.find((b) => reviewable.data?.includes(b.id))?.id ?? first.id;

  return (
    <Screen scroll>
      <Button label={t('bookings.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/bookings'))} />
      <Txt variant="title" heading>{t('bookings.groupDetailTitle')}</Txt>
      <StatusBadge status={status} passed={passed} />
      <Card style={{ gap: space.md }}>
        <Line label={t('bookings.business')} value={localName(first.businessNameAr, first.businessNameEn, lang)} />
        <Line label={t('bookings.people')} value={t('bookings.groupOf', { people: countText('group.people', size) })} />
        {first.groupArrangement ? <Line label={t('bookings.arrangement')} value={t(`group.${first.groupArrangement}`)} /> : null}
        <Line label={t('bookings.date')} value={dualDate(riyadhDay(new Date(first.start)), lang, hijriFirst)} />
        {first.notes ? <Line label={t('bookings.notes')} value={first.notes} /> : null}
      </Card>
      {rows.map((b) => (
        <View key={b.id} testID={`person-${b.id}`}>
          <Card style={{ gap: space.xs }}>
            <Txt variant="heading">{b.forSelf ? t('bookings.you') : b.personName}</Txt>
            <Txt>{localName(b.serviceNameAr, b.serviceNameEn, lang)}</Txt>
            {b.staffName ? <Txt muted>{b.staffName}</Txt> : null}
            <Txt variant="small" muted>{t('booking.timeRange', { start: formatTime(b.start, lang), end: formatTime(b.end, lang) })}</Txt>
            <Txt>{formatSar(b.price, lang)}</Txt>
            {statusOf(b) !== status ? <StatusBadge status={statusOf(b)} passed={false} /> : null}
          </Card>
        </View>
      ))}
      <Card style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('group.total')}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
          <Txt variant="heading">{formatSar(total, lang)}</Txt>
          <Txt variant="small" muted>{t('bookings.vat')}</Txt>
        </View>
        <Txt color={colors.accent}>{t('bookings.payAtBusiness')}</Txt>
      </Card>
      {notice ? <Notice text={notice} /> : null}
      <MyReview bookingId={rateId} endsAt={(rows.find((x) => x.id === rateId) ?? first).end} />
      <RateVisit bookingId={rateId} />
      {toCancel ? <FreeCancelLine from={first.start} hours={first.cancelFreeHours} ns="bookings" /> : null}
      {toCancel ? (
        <CancelBooking
          booking={toCancel}
          group={{ size, firstStart: first.start }}
          onCancelled={() => { setNotice(null); setCancelled(true); }}
          onNotice={setNotice}
        />
      ) : null}
      {first.businessPhone ? <Button label={t('bookings.call')} variant="secondary" onPress={() => openLink(`tel:${first.businessPhone}`)} /> : null}
      {callFailed ? <ErrorText text={t('bookings.callFailed')} /> : null}
      <Button label={t('bookings.bookAgain')} variant={toCancel ? 'secondary' : 'primary'} onPress={() => router.push(`/business/${first.businessId}`)} />
    </Screen>
  );
}
