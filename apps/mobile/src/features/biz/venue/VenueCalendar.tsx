import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { BizBooking, BizVenueBooking } from '@/data/bizTypes';
import { bookedSections } from '@/features/venue/VenueBookingDetail';
import { guestsText, isoRange, sar, sectionText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { addDays, dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { toAppError } from '@/lib/errors';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { bqk, useBizBookings, useBizSettings, useBizVenueBookings } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { Toggle } from '@/theme/Toggle';
import { minTouch, radius, raised, space, useTheme } from '@/theme/tokens';
import { Button, Chip, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { bookingsAhead } from '../calendar/attention';
import { Badge, BizStatusBadge } from '../calendar/BizStatusBadge';
import { StatusBanner } from '../StatusBanner';

const SPAN = 30;
/** The start of a Riyadh day as ISO (Riyadh has no daylight saving time). */
export const dayStart = (day: string): string => new Date(`${day}T00:00:00+03:00`).toISOString();

/** A venue booking's card: the day, session and time, who booked (the full name for the owner), guests and sections, status, total. */
export function VenueBookingCard({ b, owner, onPress }: { b: BizVenueBooking; owner: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const who = (owner ? b.personName : null) || b.personFirstName;
  const line = t('bizVenue.cardLine', { session: localName(b.sessionNameAr, b.sessionNameEn, lang), time: isoRange(b.start, b.end) });
  const guests = t('bizVenue.cardGuests', { guests: guestsText(b.guests), sections: listText(bookedSections(b).map(sectionText)) });
  const date = dualDate(b.day, lang, hijriFirst);
  return (
    <Pressable testID={`venue-booking-${b.id}`} accessibilityRole="button" accessibilityLabel={listText([date, line, who, guests, t(`bizCal.status.${b.status}`)])}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: minTouch, padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1, ...raised(colors) })}>
      <Txt variant="small" color={colors.primary}>{date}</Txt>
      <Txt variant="heading">{line}</Txt>
      <Txt>{who}</Txt>
      <Txt variant="small" muted>{guests}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <BizStatusBadge status={b.status} />
        <Txt variant="small" muted>{sar(b.total)}</Txt>
      </View>
    </Pressable>
  );
}

/** A site visit (0043) in the venue's calendar: the day, «زيارة معاينة» and its time, who comes, who receives them, the status. */
function VisitCard({ b, onPress }: { b: BizBooking; onPress: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const title = b.siteVisit ? t('visit.title') : localName(b.serviceNameAr, b.serviceNameEn, lang);
  const time = t('booking.timeRange', { start: formatTime(b.start, lang), end: formatTime(b.end, lang) });
  const who = b.personName || b.personFirstName;
  const date = dualDate(riyadhDay(new Date(b.start)), lang, hijriFirst);
  return (
    <Pressable testID={`visit-booking-${b.id}`} accessibilityRole="button"
      accessibilityLabel={listText([date, title, time, who, b.staffName, t(`bizCal.status.${b.status}`), b.conflict ? t('bizCal.attention') : ''])}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: minTouch, padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1, ...raised(colors), ...(b.conflict ? { borderWidth: 1.5, borderColor: colors.danger } : null) })}>
      <Txt variant="small" color={colors.primary}>{date}</Txt>
      <Txt variant="heading">{title}</Txt>
      <Txt>{time}</Txt>
      {who ? <Txt>{who}</Txt> : null}
      <Txt variant="small" muted>{b.staffName}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <BizStatusBadge status={b.status} />
        {b.conflict ? <Badge icon="alert" label={t('bizCal.attention')} color={colors.danger} /> : null}
      </View>
    </Pressable>
  );
}

type Item = { kind: 'venue'; b: BizVenueBooking } | { kind: 'visit'; b: BizBooking };

/**
 * A venue's calendar (owner and staff): its bookings and its site visits (0043) 30 days at a time, by start, cancelled ones
 * on request; each opens its page (a visit the ordinary booking page).
 */
export function VenueCalendar() {
  const router = useRouter();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { business, isOwner } = useBiz();
  const today = riyadhDay(useClock()());
  const [from, setFrom] = useState(today);
  const [cancelled, setCancelled] = useState(false);
  // Editors link here with ?attention=1 after a change leaves visits uncovered; a tap on the chip takes over.
  const params = useLocalSearchParams<{ attention?: string }>();
  const [attentionChoice, setAttention] = useState<boolean | null>(null);
  const attention = attentionChoice ?? params.attention === '1';
  const backend = useBackend();
  const now = useClock()();
  const settings = useBizSettings(business.id);
  const ahead = Math.min(settings.data?.maxDaysAhead ?? 60, 365);
  // While the filter is on the 30 days are put away and not read.
  const range = attention ? null : { from: dayStart(from), to: dayStart(addDays(from, SPAN)) };
  const list = useBizVenueBookings(business.id, range, cancelled);
  // Site visits are ordinary bookings (a venue has no others): the same days, from the business's bookings.
  const dayVisits = useBizBookings(business.id, range, { includeCancelled: cancelled });
  // "Needs attention" looks across the whole booking window, in pieces the server accepts (venue bookings are never flagged).
  const flagged = useQuery({
    queryKey: bqk.attention(business.id, today, ahead, {}),
    queryFn: () => bookingsAhead(backend, business.id, now, ahead),
    enabled: attention && settings.isSuccess,
  });
  const visits = attention ? flagged : dayVisits;
  const open = (b: BizVenueBooking) => router.push({ pathname: '/biz/venue-booking/[id]', params: { id: b.id, day: b.day } });
  const openVisit = (b: BizBooking) => router.push({ pathname: '/biz/booking/[id]', params: { id: b.id, day: riyadhDay(new Date(b.start)) } });
  const items: Item[] = [...(attention ? [] : list.data ?? []).map((b) => ({ kind: 'venue' as const, b })),
    ...(visits.data ?? []).filter((b) => !attention || b.conflict).map((b) => ({ kind: 'visit' as const, b }))]
    .sort((x, y) => Date.parse(x.b.start) - Date.parse(y.b.start) || x.b.id.localeCompare(y.b.id));
  const failed = (attention ? null : list.error) ?? visits.error;

  return (
    <Screen scroll>
      <Banner title={t('bizVenue.bookings')} subtitle={localName(business.nameAr, business.nameEn, lang)} />
      <StatusBanner status={business.status} note={business.statusNote} businessId={business.id} isOwner={isOwner} />
      {!attention ? (
        <>
          <Txt variant="heading" heading>
            {t('bizVenue.range', { from: dualDate(from, lang, hijriFirst), to: dualDate(addDays(from, SPAN - 1), lang, hijriFirst) })}
          </Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><Button label={t('bizVenue.prev')} variant="secondary" onPress={() => setFrom(addDays(from, -SPAN))} /></View>
            <View style={{ flex: 1 }}><Button label={t('bizVenue.next')} variant="secondary" onPress={() => setFrom(addDays(from, SPAN))} /></View>
          </View>
          <Toggle label={t('bizVenue.showCancelled')} value={cancelled} onChange={setCancelled} />
        </>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Chip label={t('bizCal.attention')} selected={attention} onPress={() => setAttention(!attention)} />
      </View>
      {attention ? <Txt variant="small" muted>{t('bizVenue.attentionHint')}</Txt> : null}
      {(attention ? false : list.isPending) || visits.isPending ? <Loading />
        : failed ? <ErrorState code={toAppError(failed).code} onRetry={() => { if (!attention) void list.refetch(); void visits.refetch(); }} />
          : items.length === 0 ? <EmptyState title={t(attention ? 'bizCal.attentionEmpty' : 'bizVenue.noBookings')} />
            : items.map((i) => (i.kind === 'venue' ? <VenueBookingCard key={`venue-${i.b.id}`} b={i.b} owner={isOwner} onPress={() => open(i.b)} />
              : <VisitCard key={`visit-${i.b.id}`} b={i.b} onPress={() => openVisit(i.b)} />))}
    </Screen>
  );
}
