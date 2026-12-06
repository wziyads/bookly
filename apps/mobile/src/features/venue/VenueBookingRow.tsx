import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import type { VenueBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { dualDate } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { minTouch, radius, raised, space, useTheme } from '@/theme/tokens';
import { DayTile } from '@/theme/DayTile';
import { Txt } from '@/theme/ui';

import { StatusBadge } from '@/features/bookings/StatusBadge';

import { bookingOfText, isoRange } from './venueText';

/** Still marked confirmed although its session has begun. */
export const venuePassed = (b: Pick<VenueBooking, 'status' | 'start'>, now: Date): boolean => b.status === 'confirmed' && Date.parse(b.start) <= now.getTime();

/** A venue booking in My bookings: the date tile, the venue, the session and its times, the date in both calendars, the state. */
export function VenueBookingRow({ booking: b }: { booking: VenueBooking }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const passed = venuePassed(b, useClock()());
  const name = localName(b.businessNameAr, b.businessNameEn, lang);
  const session = t('venue.cardSession', { session: localName(b.sessionNameAr, b.sessionNameEn, lang), time: isoRange(b.start, b.end) });
  const date = dualDate(b.day, lang, hijriFirst);
  return (
    <Pressable
      testID={`venue-booking-${b.id}`}
      accessibilityRole="button"
      accessibilityLabel={listText([bookingOfText(b.venueType), name, session, date])}
      onPress={() => router.push(`/venue-booking/${b.id}`)}
      style={({ pressed }) => ({
        minHeight: minTouch, flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1, ...raised(colors),
      })}>
      <DayTile day={b.day} categorySlug="venue" passed={passed} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="small" color={colors.accent}>{bookingOfText(b.venueType)}</Txt>
        <Txt variant="heading">{name}</Txt>
        <Txt>{session}</Txt>
        <Txt variant="small" muted>{date}</Txt>
        <View style={{ paddingTop: space.xs }}>
          <StatusBadge status={b.status} passed={passed} />
        </View>
      </View>
    </Pressable>
  );
}
