import { View } from 'react-native';

import type { BusinessDetail, Service } from '@/data/types';
import { offersHome } from '@/features/booking/rules';
import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** One section's services: name, minutes, VAT-inclusive price (from the lowest, with each pet size's) and a Book button. */
export function ServiceList({ services, business, onBook }: { services: Service[]; business: BusinessDetail; onBook: (serviceId: string) => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  if (services.length === 0) return <Txt muted>{t('business.noServices')}</Txt>;
  return (
    <View style={{ gap: space.md }}>
      {services.map((s) => {
        const name = localName(s.nameAr, s.nameEn, lang);
        return (
          <Card key={s.id}>
            <Txt variant="heading">{name}</Txt>
            <Txt muted>{t('business.duration', { minutes: localDigits(String(s.durationMin), lang) })}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
              <Txt variant="heading" color={colors.primary}>
                {s.sizePrices ? t('card.from', { price: formatSar(s.price, lang) }) : formatSar(s.price, lang)}
              </Txt>
              <Txt variant="small" muted>{t('business.vat')}</Txt>
            </View>
            {s.sizePrices ? (
              <Txt variant="small" muted>
                {t('business.sizePrices', {
                  small: formatSar(s.sizePrices.small, lang), medium: formatSar(s.sizePrices.medium, lang), large: formatSar(s.sizePrices.large, lang),
                })}
              </Txt>
            ) : null}
            {s.sameGenderStaff ? <Txt variant="small" color={colors.accent}>{t('business.sameGender')}</Txt> : null}
            {offersHome(business, s) ? <Txt variant="small" color={colors.accent}>{t('business.homeVisitTag')}</Txt> : null}
            <Button label={t('business.bookService', { name })} onPress={() => onBook(s.id)} />
          </Card>
        );
      })}
    </View>
  );
}
