import { View } from 'react-native';

import { isPetClinic, isVenue, type BusinessSummary, type ReviewSummary } from '@/data/types';
import { ratingText, STAR } from '@/features/reviews/format';
import { countText } from '@/i18n/count';
import { categoryPalette } from '@/lib/categoryLook';
import { localDigits } from '@/lib/digits';
import { currentLang, t } from '@/i18n';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useCategories } from '@/state/queries';
import { Cover } from '@/theme/Cover';
import { PressableScale } from '@/theme/motion';
import { radius, raised, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { ServesBadge } from './ServesBadge';

const COVER = 118;

/** A business in a list: its cover (photo or pattern) with the earliest free time, then the facts. */
export function BusinessCard({ business, onPress, coverUrl, nextSlot, rating }: {
  business: BusinessSummary; onPress: () => void; coverUrl?: string | null; nextSlot?: string | null; rating?: ReviewSummary | null;
}) {
  const { colors, isDark } = useTheme();
  const lang = currentLang();
  const palette = categoryPalette(business.categorySlug, isDark);
  const category = useCategories().data?.find((c) => c.slug === business.categorySlug);
  const name = localName(business.nameAr, business.nameEn, lang);
  const district = localName(business.district, business.districtEn, lang);
  const price = business.minPrice !== null ? t('card.from', { price: formatSar(business.minPrice, lang) }) : null;
  const sep = lang === 'ar' ? '، ' : ', ';
  // A pet clinic serves everyone alike, and a venue is booked for an event: who it serves and its staff's gender say nothing there.
  const people = !isPetClinic(business) && !isVenue(business);
  const label = [
    name,
    category ? localName(category.nameAr, category.nameEn, lang) : null,
    district || null,
    people ? t(`serves.${business.serves}`) : null,
    people && business.hasFemaleStaff ? t('card.femaleStaff') : null,
    price ? `${price}${sep}${t('card.vat')}` : null,
    nextSlot ? t('card.nextSlot', { when: nextSlot }) : null,
    rating ? t('reviews.summaryA11y', { avg: ratingText(rating.average), count: countText('reviews.count', rating.reviews) }) : null,
  ].filter(Boolean).join(sep);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      scaleTo={0.98}
      style={{ borderRadius: radius.lg, backgroundColor: colors.surface, overflow: 'hidden', ...raised(colors) }}>
      <Cover url={coverUrl} categorySlug={business.categorySlug} height={COVER} badge={nextSlot} />
      <View style={{ padding: space.md, gap: space.xs }}>
        <Txt variant="heading">{name}</Txt>
        {rating ? (
          // Apart from the number: gold is too pale for small text, and a star in the same text lands after the number in Arabic.
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            <Txt variant="small" color={colors.gold}>{STAR}</Txt>
            <Txt variant="small">{`${ratingText(rating.average)} (${localDigits(String(rating.reviews), lang)})`}</Txt>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {category ? <Txt variant="small" color={palette.fg} style={{ fontFamily: 'IBMPlexSansArabic_600SemiBold' }}>{localName(category.nameAr, category.nameEn, lang)}</Txt> : null}
          {category && district ? <Txt variant="small" muted>{t('card.separator')}</Txt> : null}
          {district ? <Txt variant="small" muted>{district}</Txt> : null}
        </View>
        {people ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <ServesBadge serves={business.serves} />
            {business.hasFemaleStaff ? (
              <View style={{ paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.accent }}>
                <Txt variant="small" color={colors.accent}>{t('card.femaleStaff')}</Txt>
              </View>
            ) : null}
          </View>
        ) : null}
        {business.minPrice !== null ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
            <Txt variant="heading" color={colors.primary}>{price}</Txt>
            <Txt variant="small" muted>{t('card.vat')}</Txt>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}
