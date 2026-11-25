import type { ReactNode } from 'react';
import { View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { dualDate } from '@/lib/dates';
import { useAuth } from '@/state/AuthProvider';
import { space, useTheme } from '@/theme/tokens';
import { DISABLED_OPACITY, Field, Txt } from '@/theme/ui';

import { dayFrom, type DateParts } from './recordText';

/**
 * A Gregorian day typed as day, month and year (in reading order), with the day it names shown in both calendars once
 * it is a real day. Each field is announced with the date's label ("التاريخ: اليوم"). `children`: quick choices.
 * `disabled`: the fields show the day, dimmed, but take no typing; the quick choices show dimmed, take no taps and are hidden
 * from screen readers (a double tap would still fire them).
 */
export function DateInput({ label, value, onChange, error, children, disabled = false }: {
  label: string; value: DateParts; onChange: (v: DateParts) => void; error?: string; children?: ReactNode; disabled?: boolean;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const day = dayFrom(value);
  const field = (key: keyof DateParts, part: string, maxLength: number, flex: number) => (
    <View style={{ flex }}>
      <Field
        label={part}
        accessibilityLabel={t('records.part', { field: label, part })}
        value={value[key]}
        onChangeText={(v) => onChange({ ...value, [key]: v })}
        keyboardType="number-pad"
        maxLength={maxLength}
        editable={!disabled}
      />
    </View>
  );
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{label}</Txt>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {field('day', t('records.day'), 2, 1)}
        {field('month', t('records.month'), 2, 1)}
        {field('year', t('records.year'), 4, 1.5)}
      </View>
      {day !== null && day !== 'bad' && day !== 'hijri' ? <Txt variant="small" color={colors.primary}>{dualDate(day, lang, hijriFirst)}</Txt> : null}
      {children ? (
        <View pointerEvents={disabled ? 'none' : 'auto'} accessibilityElementsHidden={disabled}
          importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, opacity: disabled ? DISABLED_OPACITY : 1 }}>
          {children}
        </View>
      ) : null}
      {error ? <Txt variant="small" color={colors.danger}>{error}</Txt> : null}
    </View>
  );
}
