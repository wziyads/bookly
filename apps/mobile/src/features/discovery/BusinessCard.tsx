import { Pressable, View } from 'react-native';

import type { BusinessSummary } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useCategories } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

import { ServesBadge } from './ServesBadge';

export function BusinessCard({ business, onPress }: { business: BusinessSummary; onPress: () => void }) {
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
  ].filter(Boolean).join(sep);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: minTouch,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1,
      })}>
      <View style={{ flex: 1, gap: space.sm }}>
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
      <Icon name="chevron-forward" color={colors.muted} />
    </Pressable>
  );
}
