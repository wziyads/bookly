import { ScrollView } from 'react-native';

import type { City } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { useBrowse } from '@/state/browse';
import { space } from '@/theme/tokens';
import { Chip } from '@/theme/ui';

/** "All cities" plus each city, bound to the saved browse choice. */
export function CityPicker({ cities, tone = 'default' }: { cities: City[]; tone?: 'default' | 'hero' }) {
  const { cityId, setCity } = useBrowse();
  const lang = currentLang();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityLabel={t('city.label')}>
      <Chip tone={tone} label={t('city.all')} selected={cityId === null} onPress={() => setCity(null)} />
      {cities.map((c) => (
        <Chip tone={tone} key={c.id} label={localName(c.nameAr, c.nameEn, lang)} selected={cityId === c.id} onPress={() => setCity(c.id)} />
      ))}
    </ScrollView>
  );
}
