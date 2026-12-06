import { hijriMonthEn, hijriParts, hijriSupported } from '@app/core';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { isWeekendDay } from '@/data/venue';
import { currentLang, t, type Lang } from '@/i18n';
import { addDays, dualDate, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;
const monthsAfter = (first: string, n: number) => {
  const [y, m] = first.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};
const daysIn = (first: string) => {
  const [y, m] = first.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** «نوفمبر ٢٠٢٦» and «جمادى الآخرة – رجب ١٤٤٨ هـ»: the month in both calendars (no Hijri where the engine has none). */
function monthTitle(first: string, lang: Lang): { greg: string; hijri: string | null } {
  const tag = lang === 'ar' ? 'ar-SA' : 'en-GB';
  const noon = (d: string) => new Date(`${d}T12:00:00Z`);
  const tidy = (s: string) => s.replace(/[،,]/g, '').replace(/\s+/g, ' ').trim();
  let greg: string;
  try {
    greg = tidy(new Intl.DateTimeFormat(`${tag}-u-ca-gregory`, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(noon(first)));
  } catch {
    return { greg: first.slice(0, 7), hijri: null };
  }
  if (!hijriSupported()) return { greg, hijri: null };
  try {
    const last = `${first.slice(0, 8)}${String(daysIn(first)).padStart(2, '0')}`;
    let a: string, b: string, year: string;
    if (lang === 'ar') {
      const month = new Intl.DateTimeFormat(`${tag}-u-ca-islamic-umalqura`, { timeZone: 'UTC', month: 'long' });
      a = tidy(month.format(noon(first)));
      b = tidy(month.format(noon(last)));
      year = tidy(new Intl.DateTimeFormat(`${tag}-u-ca-islamic-umalqura`, { timeZone: 'UTC', year: 'numeric' }).format(noon(last)));
    } else {
      // Plain English month names, as in every other date (Intl's carry ʻ and ʼ, which the font spaces badly).
      a = hijriMonthEn(hijriParts(first).month);
      b = hijriMonthEn(hijriParts(last).month);
      year = `${hijriParts(last).year} AH`;
    }
    return { greg, hijri: `${a === b ? a : `${a} – ${b}`} ${year}` };
  } catch {
    return { greg, hijri: null };
  }
}

/** The Hijri day of the month under the Gregorian one, when the engine has the calendar. */
const hijriDay = (day: string): number | null => {
  try { return hijriSupported() ? hijriParts(day).day : null; } catch { return null; }
};

/**
 * A month calendar for a venue date: days after today and at most `maxDaysAhead` away can be picked. Each day shows its
 * Gregorian and Hijri day numbers and is read out in both calendars; Thursday to Saturday are marked (weekend prices).
 */
export function VenueDatePicker({ maxDaysAhead, day, onDay }: { maxDaysAhead: number; day: string | null; onDay: (day: string) => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const today = riyadhDay(useClock()());
  const first = addDays(today, 1);
  const last = addDays(today, maxDaysAhead);
  const [month, setMonth] = useState(() => firstOfMonth(day ?? first));
  const title = monthTitle(month, lang);
  const canBack = month > firstOfMonth(first);
  const canNext = monthsAfter(month, 1) <= last;
  const lead = weekdayOf(month);
  const cells: (string | null)[] = [...Array<null>(lead).fill(null),
    ...Array.from({ length: daysIn(month) }, (_, i) => `${month.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  const arrow = (label: string, icon: 'chevron-back' | 'chevron-forward', enabled: boolean, go: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !enabled }} disabled={!enabled} onPress={go}
      hitSlop={space.sm} style={{ width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center', opacity: enabled ? 1 : 0.3 }}>
      <Icon name={icon} color={colors.primary} />
    </Pressable>
  );

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {arrow(t('venue.prevMonth'), 'chevron-back', canBack, () => setMonth(monthsAfter(month, -1)))}
        {/* A line for each calendar: on one line the title broke in the middle of a month's name. */}
        <View accessible accessibilityRole="header" accessibilityLabel={title.hijri ? t('venue.monthTitle', title) : title.greg} style={{ flex: 1 }}>
          <Txt variant="heading" style={{ textAlign: 'center' }}>{title.greg}</Txt>
          {title.hijri ? <Txt variant="small" muted style={{ textAlign: 'center' }}>{title.hijri}</Txt> : null}
        </View>
        {arrow(t('venue.nextMonth'), 'chevron-forward', canNext, () => setMonth(monthsAfter(month, 1)))}
      </View>
      <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {[0, 1, 2, 3, 4, 5, 6].map((w) => (
          // Seven to a row: a name that grew further would break across lines.
          <Txt key={w} variant="small" muted maxFontSizeMultiplier={1.4} style={{ flex: 1, textAlign: 'center' }}>{t(`venue.wd.${w}`)}</Txt>
        ))}
      </View>
      {weeks.map((week, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 2 }}>
          {week.map((d, j) => {
            if (!d) return <View key={`e${j}`} style={{ flex: 1, minHeight: minTouch }} />;
            const enabled = d >= first && d <= last;
            const selected = d === day;
            const weekend = isWeekendDay(d);
            const h = hijriDay(d);
            const date = dualDate(d, lang, hijriFirst);
            const fg = selected ? colors.onPrimary : enabled ? colors.text : colors.muted;
            return (
              <Pressable key={d} testID={`day-${d}`} accessibilityRole="button" accessibilityLabel={enabled ? date : t('venue.dayA11y', { date })}
                accessibilityState={{ selected, disabled: !enabled }} disabled={!enabled} onPress={() => onDay(d)}
                style={{ flex: 1, minHeight: minTouch, paddingVertical: 2, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md,
                  backgroundColor: selected ? colors.primary : weekend && enabled ? colors.tileVenue : 'transparent', opacity: enabled ? 1 : 0.4 }}>
                <Txt color={fg} style={selected ? { fontFamily: 'IBMPlexSansArabic_600SemiBold' } : undefined}>{localDigits(String(Number(d.slice(8))), lang)}</Txt>
                {h !== null ? <Txt variant="small" color={selected ? colors.onPrimary : colors.muted}>{localDigits(String(h), lang)}</Txt> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <Txt variant="small" muted>{t('venue.weekendLegend')}</Txt>
      {day ? <Txt variant="heading" color={colors.primary}>{dualDate(day, lang, hijriFirst)}</Txt> : <Txt muted>{t('venue.pickDate')}</Txt>}
    </View>
  );
}
