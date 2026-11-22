import { Pressable, View } from 'react-native';

import type { BizBooking } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { formatTime } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { radius, space, useTheme, raised } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { Badge, BizStatusBadge } from './BizStatusBadge';

/** One booking in the calendar: time, service, who, and badges for walk-ins, home visits, groups, status and "needs attention". */
export function BizBookingCard({ booking: b, showStaff, onPress }: { booking: BizBooking; showStaff: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const time = t('booking.timeRange', { start: formatTime(b.start, lang), end: formatTime(b.end, lang) });
  const service = localName(b.serviceNameAr, b.serviceNameEn, lang);
  const person = b.personName || b.personFirstName;
  const group = b.groupId ? t('bizCal.group', { n: localDigits(String(b.groupSize ?? 0), lang) }) : '';
  return (
    <Pressable
      testID={`booking-${b.id}`}
      accessibilityRole="button"
      accessibilityLabel={[time, service, person, b.atHome ? t('bizCal.homeVisit') : '', group].filter(Boolean).join('، ')}
      onPress={onPress}
      style={{ padding: space.md, gap: space.xs, borderRadius: radius.lg, borderWidth: b.conflict ? 1.5 : 0, borderColor: colors.danger, backgroundColor: colors.surface, ...raised(colors) }}>
      <Txt variant="heading">{time}</Txt>
      <Txt>{service}</Txt>
      {person ? <Txt muted>{person}</Txt> : null}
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
