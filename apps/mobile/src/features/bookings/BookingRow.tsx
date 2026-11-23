import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { MyBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dualDate, formatTime, riyadhDay, riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { countText } from '@/i18n/count';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { minTouch, radius, raised, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { groupStatus } from './groups';
import { StatusBadge } from './StatusBadge';

/** The date line of a booking, in both calendars and the customer's order. */
export function useBookingWhen(b: MyBooking): { date: string; time: string } {
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  return {
    date: dualDate(riyadhDay(new Date(b.start)), lang, hijriFirst),
    time: t('booking.timeRange', { start: formatTime(b.start, lang), end: formatTime(b.end, lang) }),
  };
}

/** Still marked confirmed although its time has begun: nobody recorded how it went. */
export function usePassed(b: MyBooking): boolean {
  const now = useClock();
  return b.status === 'confirmed' && Date.parse(b.start) <= now().getTime();
}

/** The card around one item of the list: the day tile, then the lines. */
function RowCard({ b, passed, onPress, children }: { b: MyBooking; passed: boolean; onPress: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const lang = currentLang();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: minTouch,
        flexDirection: 'row',
        gap: space.md,
        padding: space.md,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1,
        ...raised(colors),
      })}>
      <View style={{ width: 64, borderRadius: radius.md, backgroundColor: passed ? colors.border : colors.tileBarber, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm }}>
        <Txt variant="small" color={colors.primary}>{t(`business.weekday.${riyadhWeekday(new Date(b.start))}`)}</Txt>
        <Txt variant="title" color={colors.primary}>{localDigits(String(Number(riyadhDay(new Date(b.start)).slice(8))), lang)}</Txt>
      </View>
      <View style={{ flex: 1, gap: 2 }}>{children}</View>
    </Pressable>
  );
}

export function BookingRow({ booking: b }: { booking: MyBooking }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const when = useBookingWhen(b);
  const passed = usePassed(b);
  return (
    <RowCard b={b} passed={passed} onPress={() => router.push(`/booking/${b.id}`)}>
      {/* A venue's site visit (0043): «زيارة معاينة · {{venue}}», in Bookly's words. */}
      {b.siteVisit ? (
        <Txt variant="heading">{t('visit.cardTitle', { venue: localName(b.businessNameAr, b.businessNameEn, lang) })}</Txt>
      ) : (
        <>
          <Txt variant="heading">{localName(b.businessNameAr, b.businessNameEn, lang)}</Txt>
          <Txt>{localName(b.serviceNameAr, b.serviceNameEn, lang)}</Txt>
        </>
      )}
      {b.forSelf ? null : <Txt muted>{t('bookings.forPerson', { name: b.personName })}</Txt>}
      {b.atHome ? <Txt variant="small" color={colors.accent}>{t('bookings.atHome')}</Txt> : null}
      <Txt variant="small" muted>{when.date}</Txt>
      <Txt variant="small" muted>{when.time}</Txt>
      <View style={{ paddingTop: space.xs }}>
        <StatusBadge status={b.status} passed={passed} />
      </View>
    </RowCard>
  );
}

/** A group as one card: «مجموعة · ٣ أشخاص», from its first start to its last end; it opens the group. */
export function GroupRow({ rows }: { rows: MyBooking[] }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const first = rows[0];
  const last = rows.reduce((a, b) => (Date.parse(b.end) > Date.parse(a.end) ? b : a), first);
  const span = { ...first, end: last.end, status: groupStatus(rows) };
  const when = useBookingWhen(span);
  const passed = usePassed(span);
  return (
    <RowCard b={first} passed={passed} onPress={() => router.push(`/booking/${first.id}`)}>
      <Txt variant="heading">{localName(first.businessNameAr, first.businessNameEn, lang)}</Txt>
      <Txt color={colors.accent}>{t('bookings.groupOf', { people: countText('group.people', first.groupSize ?? rows.length) })}</Txt>
      <Txt variant="small" muted>{when.date}</Txt>
      <Txt variant="small" muted>{when.time}</Txt>
      <View style={{ paddingTop: space.xs }}>
        <StatusBadge status={span.status} passed={passed} />
      </View>
    </RowCard>
  );
}
