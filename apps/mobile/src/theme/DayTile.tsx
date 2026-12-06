import { View } from 'react-native';

import { t, currentLang } from '@/i18n';
import { categoryPalette } from '@/lib/categoryLook';
import { riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';

import { radius, space, useTheme } from './tokens';
import { Txt } from './ui';

/**
 * The weekday and day number of a booking, in its category's colors.
 * A passed booking, or one with no category, keeps the muted brand look.
 * Its text grows only as far as the tile holds it: the row beside it has the whole date, in full size.
 */
export function DayTile({ day, categorySlug, passed }: { day: string; categorySlug: string | null; passed: boolean }) {
  const { colors, isDark } = useTheme();
  const lang = currentLang();
  const palette = !passed && categorySlug ? categoryPalette(categorySlug, isDark) : null;
  const bg = passed ? colors.border : palette ? palette.bg : colors.tileBarber;
  const fg = palette ? palette.fg : colors.primary;
  return (
    <View testID="day-tile" style={{ width: 64, borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm }}>
      <Txt variant="small" maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} color={fg}>{t(`business.weekday.${riyadhWeekday(new Date(`${day}T12:00:00Z`))}`)}</Txt>
      <Txt testID="day-tile-day" variant="title" maxFontSizeMultiplier={1.6} color={fg}>{localDigits(String(Number(day.slice(8))), lang)}</Txt>
    </View>
  );
}
