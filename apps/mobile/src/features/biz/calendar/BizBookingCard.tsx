import { Pressable, View } from 'react-native';

import type { BizBooking } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { formatTime } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { petBasics } from '@/features/pets/petText';
import { radius, space, useTheme, raised } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { Badge, BizStatusBadge } from './BizStatusBadge';

/** «يغادر ٣:٣٠ م»: when the staff member leaves for a home visit, or null when there is no trip before it. */
export function leaveText(b: Pick<BizBooking, 'atHome' | 'busyFrom' | 'start'>, lang: ReturnType<typeof currentLang>): string | null {
  return b.atHome && Date.parse(b.busyFrom) < Date.parse(b.start) ? t('bizCal.leaveAt', { time: formatTime(b.busyFrom, lang) }) : null;
}

/**
 * One booking in the calendar: time, service, who, when the staff member leaves for a home visit, and badges for
 * walk-ins, home visits, groups, status and "needs attention".
 */
export function BizBookingCard({ booking: b, showStaff, onPress }: { booking: BizBooking; showStaff: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const time = t('booking.timeRange', { start: formatTime(b.start, lang), end: formatTime(b.end, lang) });
  const service = localName(b.serviceNameAr, b.serviceNameEn, lang);
  const person = b.personName || b.personFirstName;
  const group = b.groupId ? t('bizCal.group', { n: localDigits(String(b.groupSize ?? 0), lang) }) : '';
  const leave = leaveText(b, lang);
  const pet = b.pet ? petBasics(b.pet) : null;
  return (
    <Pressable
      testID={`booking-${b.id}`}
      accessibilityRole="button"
      accessibilityLabel={listText([time, leave, service, person, pet, b.atHome ? t('bizCal.homeVisit') : '', group])}
      onPress={onPress}
      style={{ padding: space.md, gap: space.xs, borderRadius: radius.lg, borderWidth: b.conflict ? 1.5 : 0, borderColor: colors.danger, backgroundColor: colors.surface, ...raised(colors) }}>
      <Txt variant="heading">{time}</Txt>
      {leave ? <Txt variant="small" color={colors.primary}>{leave}</Txt> : null}
      <Txt>{service}</Txt>
      {person ? <Txt muted>{person}</Txt> : null}
      {pet ? <Txt variant="small" muted>{pet}</Txt> : null}
      {showStaff ? <Txt variant="small" muted>{b.staffName}</Txt> : null}
      {b.atHome && b.homeAddress ? <Txt variant="small" muted numberOfLines={2}>{b.homeAddress}</Txt> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <BizStatusBadge status={b.status} />
        {b.source === 'walk_in' ? <Badge icon="person" label={t('bizCal.walkInBadge')} color={colors.muted} /> : null}
        {b.atHome ? <Badge icon="home" label={t('bizCal.homeVisit')} color={colors.primary} /> : null}
        {group ? <Badge icon="people" label={group} color={colors.accent} /> : null}
        {b.conflict ? <Badge icon="alert" label={t('bizCal.attention')} color={colors.danger} /> : null}
      </View>
    </Pressable>
  );
}
