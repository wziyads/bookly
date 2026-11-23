import { View } from 'react-native';

import type { PetRecord, PetRecordKind } from '@/data/types';
import { Badge } from '@/features/biz/calendar/BizStatusBadge';
import { currentLang, t } from '@/i18n';
import { dualDate, riyadhDay } from '@/lib/dates';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import type { IconName } from '@/theme/Icon';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

import { clinicText, kindText } from './recordText';

const KIND_ICONS: Record<PetRecordKind, IconName> = { vaccine: 'medkit', checkup: 'pulse', treatment: 'bandage' };

/**
 * One record: its kind and name, the day and next due day (both calendars), who added it (the clinic, or «أضافها المالك»)
 * and its note. `onEdit` / `onDelete` add those buttons, each announced with the record's name. The next due day is in
 * the primary colour while it stands: `superseded` (a later record of the same kind and name) shows a muted
 * «استُبدل بسجل أحدث» in its place, and a day that has passed is muted with «فات موعده».
 */
export function RecordItem({ record: r, superseded = false, onEdit, onDelete }: {
  record: PetRecord; superseded?: boolean; onEdit?: () => void; onDelete?: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const today = riyadhDay(useClock()());
  const overdue = r.nextDue !== null && r.nextDue < today;
  return (
    <View style={{ gap: space.xs, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Txt variant="heading" style={{ flexShrink: 1 }}>{r.name}</Txt>
        <Badge icon={KIND_ICONS[r.kind]} label={kindText(r.kind)} color={colors.primary} />
      </View>
      <Txt variant="small">{t('records.givenLine', { date: dualDate(r.givenOn, lang, hijriFirst) })}</Txt>
      {r.nextDue && superseded ? <Txt variant="small" muted>{t('records.replaced')}</Txt> : null}
      {r.nextDue && !superseded && overdue ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
          <Txt variant="small" muted>{t('records.dueLine', { date: dualDate(r.nextDue, lang, hijriFirst) })}</Txt>
          <Txt variant="small" muted>{t('records.overdue')}</Txt>
        </View>
      ) : null}
      {r.nextDue && !superseded && !overdue ? (
        <Txt variant="small" color={colors.primary}>{t('records.dueLine', { date: dualDate(r.nextDue, lang, hijriFirst) })}</Txt>
      ) : null}
      <Txt variant="small" muted>{r.addedByOwner ? t('records.byOwner') : t('records.clinicLine', { name: clinicText(r, lang) })}</Txt>
      {r.note ? <Txt variant="small" muted>{r.note}</Txt> : null}
      {onEdit || onDelete ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs }}>
          {onEdit ? <Button label={t('records.edit')} accessibilityLabel={t('records.editOf', { name: r.name })} variant="secondary" onPress={onEdit} /> : null}
          {onDelete ? <Button label={t('records.delete')} accessibilityLabel={t('records.deleteOf', { name: r.name })} variant="secondary" onPress={onDelete} /> : null}
        </View>
      ) : null}
    </View>
  );
}
