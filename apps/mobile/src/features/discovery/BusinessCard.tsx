import { Pressable, View } from 'react-native';

import type { BusinessSummary } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useCategories } from '@/state/queries';
import { Cover } from '@/theme/Cover';
import { radius, raised, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { ServesBadge } from './ServesBadge';

const COVER = 118;

/** A business in a list: its cover (photo or pattern) with the earliest free time, then the facts. */
export function BusinessCard({ business, onPress, coverUrl, nextSlot }: {
  business: BusinessSummary; onPress: () => void; coverUrl?: string | null; nextSlot?: string | null;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const category = useCategories().data?.find((c) => c.slug === business.categorySlug);
  const name = localName(business.nameAr, business.nameEn, lang);
  const price = business.minPrice !== null ? t('card.from', { price: formatSar(business.minPrice, lang) }) : null;
  const sep = lang === 'ar' ? '، ' : ', ';
  const label = [
    name,
    category ? localName(category.nameAr, category.nameEn, lang) : null,
    business.district || null,
    t(`serves.${business.serves}`),
    business.hasFemaleStaff ? t('card.femaleStaff') : null,
    price ? `${price}${sep}${t('card.vat')}` : null,
    nextSlot ? t('card.nextSlot', { when: nextSlot }) : null,
  ].filter(Boolean).join(sep);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        overflow: 'hidden',
        opacity: pressed ? 0.9 : 1,
        ...raised(colors),
      })}>
      <Cover url={coverUrl} categorySlug={business.categorySlug} height={COVER} badge={nextSlot} />
      <View style={{ padding: space.md, gap: space.xs }}>
        <Txt variant="heading">{name}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {category ? <Txt variant="small" muted>{localName(category.nameAr, category.nameEn, lang)}</Txt> : null}
          {category && business.district ? <Txt variant="small" muted>{t('card.separator')}</Txt> : null}
          {business.district ? <Txt variant="small" muted>{business.district}</Txt> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <ServesBadge serves={business.serves} />
          {business.hasFemaleStaff ? (
            <View style={{ paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.accent }}>
              <Txt variant="small" color={colors.accent}>{t('card.femaleStaff')}</Txt>
            </View>
          ) : null}
        </View>
        {business.minPrice !== null ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
            <Txt variant="heading" color={colors.primary}>{price}</Txt>
            <Txt variant="small" muted>{t('card.vat')}</Txt>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
