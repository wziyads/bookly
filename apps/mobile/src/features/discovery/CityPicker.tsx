import { ScrollView } from 'react-native';

import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { useBrowse } from '@/state/browse';
import { useCities } from '@/state/queries';
import { space } from '@/theme/tokens';
import { Chip } from '@/theme/ui';

/** "All cities" plus each city, bound to the saved browse choice. */
export function CityPicker() {
  const { cityId, setCity } = useBrowse();
  const cities = useCities().data ?? [];
  const lang = currentLang();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityLabel={t('city.label')}>
      <Chip label={t('city.all')} selected={cityId === null} onPress={() => setCity(null)} />
      {cities.map((c) => (
        <Chip key={c.id} label={localName(c.nameAr, c.nameEn, lang)} selected={cityId === c.id} onPress={() => setCity(c.id)} />
      ))}
    </ScrollView>
  );
}
