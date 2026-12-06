import { router } from 'expo-router';
import { View } from 'react-native';

import type { BusinessDetail, Gender, VenueBooking, VenuePriceLine } from '@/data/types';
import { VENUE_LIMITS } from '@/data/venue';
import { currentLang, t, type Lang } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { listText } from '@/i18n/listText';
import { dualDate, riyadhWallTime } from '@/lib/dates';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { AppError, type AppErrorCode } from '@/lib/errors';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { Icon } from '@/theme/Icon';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Field, Txt } from '@/theme/ui';

import { Counter, Notice } from '@/features/booking/parts';
import { freeCancelUntil } from '@/features/bookings/CancelBooking';

import { Fact, PriceLines } from './parts';
import { bookedSections } from './VenueBookingDetail';
import { endsNextDay, guestsText, placeVars, sectionText, termsVersionText, wallRange } from './venueText';

/** What the customer commits to: the venue, the date in both calendars, the session (`start`: its ISO start), the sections, the guests and the price. */
export interface VenueSummaryData {
  business: BusinessDetail; day: string; sessionName: string; startTime: string; endTime: string; start: string; sections: Gender[]; guests: number;
  lines: VenuePriceLine[]; total: number; termsVersion: number | null;
}

/** The summary of a booking that exists (a lost request found in My Bookings), from its own fields: never the draft. */
export const bookedSummary = (business: BusinessDetail, b: VenueBooking, lang: Lang): VenueSummaryData => ({
  business, day: b.day, sessionName: localName(b.sessionNameAr, b.sessionNameEn, lang), startTime: riyadhWallTime(b.start),
  start: b.start, endTime: riyadhWallTime(b.end), sections: bookedSections(b), guests: b.guests, lines: b.priceLines, total: b.total,
  termsVersion: b.termsVersion,
});

export function VenueSummaryCard({ data }: { data: VenueSummaryData }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const hours = data.business.cancelFreeHours;
  const now = useClock()();
  const late = hours > 0 && now.getTime() >= freeCancelUntil(data.start, hours);
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: space.xs, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Txt variant="small" muted>{t('venue.summary.date')}</Txt>
        <Txt variant="heading" color={colors.primary}>{dualDate(data.day, lang, hijriFirst)}</Txt>
        <Txt variant="title" color={colors.primary}>{wallRange(data.startTime, data.endTime)}</Txt>
        {endsNextDay(data.startTime, data.endTime) ? <Txt variant="small" color={colors.accent}>{t('venue.nextDay')}</Txt> : null}
      </View>
      <Fact label={t('venue.summary.venue', placeVars(data.business.venueType))} value={localName(data.business.nameAr, data.business.nameEn, lang)} />
      <Fact label={t('venue.summary.session')} value={data.sessionName} />
      <Fact label={t('venue.summary.sections')} value={listText(data.sections.map(sectionText))} />
      <Fact label={t('venue.summary.guests')} value={guestsText(data.guests)} />
      {data.termsVersion !== null ? <Fact label={t('venue.summary.terms')} value={termsVersionText(data.termsVersion)} /> : null}
      <PriceLines lines={data.lines} total={data.total} />
      <View style={{ gap: space.xs }}>
        <Txt variant="heading" color={colors.accent}>{t('venue.payAtVenue', placeVars(data.business.venueType))}</Txt>
        <Txt variant="small" muted>{t('venue.payAtVenueHint', placeVars(data.business.venueType))}</Txt>
        {late ? (
          <Txt variant="small" color={colors.accent}>{t('venue.lateOnBooking', { hours: hoursPhrase(hours, lang), ...placeVars(data.business.venueType) })}</Txt>
        ) : (
          <Txt variant="small" muted>{t('venue.cancelRule', { hours: hoursPhrase(hours, lang) })}</Txt>
        )}
      </View>
    </Card>
  );
}

/** Step 7: the summary, optional notes and the one button that books. `notice`: why the customer was sent back here. */
export function VenueConfirm({ data, notes, onNotes, loading, error, notice, onConfirm }: {
  data: VenueSummaryData; notes: string; onNotes: (v: string) => void; loading: boolean; error: AppErrorCode | null; notice: string | null;
  onConfirm: () => void;
}) {
  return (
    <View style={{ gap: space.lg }}>
      {notice ? <Notice tone="info" text={notice} /> : null}
      <VenueSummaryCard data={data} />
      <View style={{ gap: space.xs }}>
        <Field label={t('venue.notes', placeVars(data.business.venueType))} value={notes} onChangeText={onNotes} maxLength={VENUE_LIMITS.notesMax} multiline
          style={{ minHeight: 88, textAlignVertical: 'top', paddingVertical: space.sm }} />
        <Counter count={notes.length} max={VENUE_LIMITS.notesMax} />
      </View>
      {error ? (
        <Notice text={errorText(new AppError(error))}>
          {error === 'network' ? <Button label={t('common.retry')} variant="secondary" onPress={onConfirm} loading={loading} /> : null}
        </Notice>
      ) : null}
      <Button label={t('venue.confirm')} onPress={onConfirm} loading={loading} />
    </View>
  );
}

/** Shown in place of the steps once booked; `earlier`: a lost earlier request was booked (`data` is then that booking). */
export function VenueDone({ data, earlier }: { data: VenueSummaryData; earlier: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={36} color={colors.onPrimary} />
        </View>
        <Txt variant="title" heading style={{ textAlign: 'center' }}>{t('venue.doneTitle')}</Txt>
        <Txt muted style={{ textAlign: 'center' }}>{t('venue.doneHint')}</Txt>
      </View>
      {earlier ? <Notice tone="info" text={t('venue.earlierBooked')} /> : null}
      <VenueSummaryCard data={data} />
      <Button label={t('booking.viewBookings')} onPress={() => router.replace('/bookings')} />
      <Button label={t('booking.backHome')} variant="secondary" onPress={() => router.replace('/')} />
    </View>
  );
}
