import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { Backend } from '@/data/backend';
import type { BizStatus, BizVenueBooking } from '@/data/bizTypes';
import { VENUE_LIMITS } from '@/data/venue';
import { Fact, PriceLines } from '@/features/venue/parts';
import { bookedSections } from '@/features/venue/VenueBookingDetail';
import { guestsText, isoEndsNextDay, isoRange, sectionText, termsVersionText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { listText } from '@/i18n/listText';
import { addDays, dualDate, riyadhDay } from '@/lib/dates';
import { toAppError, type AppError } from '@/lib/errors';
import { localName } from '@/lib/names';
import { useOpenLink } from '@/lib/useOpenLink';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { bqk, useBizAction } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, ErrorText, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { Badge, BizStatusBadge } from '../calendar/BizStatusBadge';
import { dayStart } from './VenueCalendar';

const DAY_MS = 86_400_000;
const PIECE = 93; // the server's largest range

/**
 * One of the venue's bookings: around `day` when the link names it, else (a notification's link) from a week back to a
 * year ahead, in pieces the server accepts. Null when it is not there.
 */
export async function findVenueBooking(backend: Backend, businessId: string, id: string, day: string | null, today: string): Promise<BizVenueBooking | null> {
  const ranges = day ? [[addDays(day, -1), addDays(day, 2)]]
    : Array.from({ length: 5 }, (_, i) => [addDays(today, -8 + i * PIECE), addDays(today, -8 + (i + 1) * PIECE)]);
  for (const [from, to] of ranges) {
    const found = (await backend.biz.venueBookings(businessId, dayStart(from), dayStart(to), true)).find((b) => b.id === id);
    if (found) return found;
  }
  return null;
}

/**
 * Route /biz/venue-booking/[id]?day= (notifications open it without a day): a venue booking for its owner (name, number, notes) or
 * staff (first name). Completed or no-show after the start (correctable for 7 days); only the owner cancels.
 */
export function BizVenueBookingDetail() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const backend = useBackend();
  const { business, isOwner } = useBiz();
  const now = useClock()().getTime();
  const { id, day: dayParam } = useLocalSearchParams<{ id: string; day?: string }>();
  const day = typeof dayParam === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null;
  const today = riyadhDay(new Date(now));
  const list = useQuery<BizVenueBooking | null, AppError>({
    queryKey: [...bqk.all(business.id), 'venueBooking', id, day ?? 'scan'],
    queryFn: async () => {
      try { return await findVenueBooking(backend, business.id, id, day, today); } catch (e) { throw toAppError(e); }
    },
  });
  const action = useBizAction(business.id, (status: BizStatus) => backend.biz.setVenueBookingStatus(id, status));
  const { open, failed } = useOpenLink();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/calendar'));
  const backButton = <Button label={t('bizCal.back')} variant="secondary" onPress={back} />;
  if (list.isPending) return <Loading />;
  if (list.isLoadingError) return <Screen>{backButton}<ErrorState code={list.error.code} onRetry={() => void list.refetch()} /></Screen>;
  const b = list.data;
  if (!b) return <Screen>{backButton}<EmptyState title={t('bizCal.notFound')} /></Screen>;

  const started = now >= Date.parse(b.start);
  // A booking that has ended is completed or a no-show, never cancelled (the server refuses it: too_late).
  const ended = now >= Date.parse(b.end);
  const correctable = (b.status === 'completed' || b.status === 'no_show') && now <= Date.parse(b.start) + VENUE_LIMITS.correctionDays * DAY_MS;
  const run = async (status: BizStatus) => {
    setError(null);
    try {
      await action.mutateAsync(status);
      setConfirmCancel(false);
    } catch (e) {
      setConfirmCancel(false);
      const tooLate = toAppError(e).code === 'too_late';
      setError(tooLate ? t(status === 'cancelled_by_business' ? 'bizCal.cancelTooLate' : 'bizCal.correctionTooLate') : errorText(e));
    }
  };

  return (
    <Screen scroll>
      {backButton}
      <Banner title={t('bizVenue.detailTitle')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <BizStatusBadge status={b.status} />
        {b.lateCancel && b.status === 'cancelled_by_customer' ? <Badge icon="alert" label={t('bizVenue.lateCancel')} color={colors.accent} /> : null}
      </View>
      <Card style={{ gap: space.md }}>
        <Txt variant="heading">{localName(b.sessionNameAr, b.sessionNameEn, lang)}</Txt>
        <View style={{ gap: 2 }}>
          <Txt>{dualDate(b.day, lang, hijriFirst)}</Txt>
          <Txt>{isoRange(b.start, b.end)}</Txt>
          {isoEndsNextDay(b.start, b.end) ? <Txt variant="small" color={colors.accent}>{t('venue.nextDay')}</Txt> : null}
        </View>
        <Fact label={t('bizVenue.person')} value={b.personName || b.personFirstName} />
        {b.personPhone ? (
          <View style={{ gap: 2 }}>
            <Txt variant="small" muted>{t('bizVenue.phone')}</Txt>
            <Txt style={{ writingDirection: 'ltr' }}>{b.personPhone}</Txt>
          </View>
        ) : null}
        <Fact label={t('venue.summary.sections')} value={listText(bookedSections(b).map(sectionText))} />
        <Fact label={t('venue.summary.guests')} value={guestsText(b.guests)} />
        {b.notes ? <Fact label={t('bizVenue.notes')} value={b.notes} /> : null}
        <PriceLines lines={b.priceLines} total={b.total} />
        <Fact label={t('venue.summary.terms')} value={b.termsVersion !== null && b.termsAcceptedAt
          ? t('venue.termsAccepted', { version: termsVersionText(b.termsVersion), date: dualDate(riyadhDay(new Date(b.termsAcceptedAt)), lang, hijriFirst) })
          : t('bizVenue.noTermsAccepted')} />
      </Card>
      {isOwner ? null : <Txt variant="small" muted>{t('bizVenue.ownerOnly')}</Txt>}
      {b.personPhone ? <Button label={t('bizCal.call')} variant="secondary" onPress={() => open(`tel:${b.personPhone}`)} /> : null}
      {failed ? <ErrorText text={t('errors.unknown')} /> : null}
      {error ? <ErrorText text={error} /> : null}
      {b.status === 'confirmed' && started ? (
        <>
          <Button label={t('bizCal.markCompleted')} loading={action.isPending} onPress={() => void run('completed')} />
          <Button label={t('bizCal.markNoShow')} variant="secondary" disabled={action.isPending} onPress={() => void run('no_show')} />
        </>
      ) : null}
      {correctable ? (
        <Button label={b.status === 'completed' ? t('bizCal.toNoShow') : t('bizCal.toCompleted')} variant="secondary" loading={action.isPending}
          onPress={() => void run(b.status === 'completed' ? 'no_show' : 'completed')} />
      ) : null}
      {b.status === 'confirmed' && isOwner && !ended ? (
        <Button label={t('bizCal.cancel')} variant="danger" disabled={action.isPending} onPress={() => setConfirmCancel(true)} />
      ) : null}
      <ConfirmDialog visible={confirmCancel} title={t('bizCal.cancelTitle')} confirmLabel={t('bizCal.cancelConfirm')} cancelLabel={t('bizCal.cancelKeep')}
        destructive loading={action.isPending} onConfirm={() => void run('cancelled_by_business')} onCancel={() => setConfirmCancel(false)}>
        <Txt>{t('bizVenue.cancelBody')}</Txt>
      </ConfirmDialog>
    </Screen>
  );
}
