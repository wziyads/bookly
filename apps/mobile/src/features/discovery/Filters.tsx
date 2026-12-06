import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Switch, View } from 'react-native';

import { VENUE, type DistrictOption } from '@/data/types';
import { VenueDatePicker } from '@/features/venue/VenueDatePicker';
import { currentLang, t } from '@/i18n';
import { dualDate, relativeDayKey } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBrowse } from '@/state/browse';
import { useClock } from '@/state/clock';
import { useDistricts } from '@/state/queries';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, Chip, ErrorState, ErrorText, Field, Loading, Txt } from '@/theme/ui';

import { CityPicker } from './CityPicker';
import { cleanDigits, dayNeedsGender, dayOffered, homeVisitOffered, RATING_CHOICES, searchDayChips, VENUE_SEARCH_DAYS, type FilterState } from './filterState';
import { GenderPicker } from './GenderPicker';
import { useReferenceData } from './useReferenceData';

/** A district's name without a leading «حي» / «حى», so «حي الصفراء» sorts among the S's. */
export const districtSortKey = (name: string): string => name.replace(/^ح[يى]\s+/, '').trim();

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Txt variant="small" muted>{label}</Txt>
      {children}
    </View>
  );
}

/** The filter sheet. Every change applies at once; "Done" only closes it. */
export function Filters({ visible, value, onChange, onClear, onClose }: {
  visible: boolean;
  value: FilterState;
  onChange: (patch: Partial<FilterState>) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const now = useClock()();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { cityId, gender } = useBrowse();
  // A failed call (for example a database without the function yet) leaves no data, so the group is hidden.
  // Each option is shown in the app's language (the English label when there is one) and chosen by its Arabic one: that is
  // what the search matches by, in both languages.
  const shown = (d: DistrictOption) => localName(d.district, d.districtEn, lang);
  const districts = [...(useDistricts(cityId).data ?? [])].sort(lang === 'en'
    ? (a, b) => shown(a).localeCompare(shown(b), 'en') || a.district.localeCompare(b.district, 'ar')
    : (a, b) => districtSortKey(a.district).localeCompare(districtSortKey(b.district), 'ar') || a.district.localeCompare(b.district, 'ar'));
  const ref = useReferenceData();
  const categories = ref.categories;

  const dayLabel = (d: string) => {
    const rel = relativeDayKey(d, now);
    return rel ? t(`search.${rel}`) : dualDate(d, lang, hijriFirst);
  };
  // A day the new category does not offer (a venue date a year ahead, today for a venue) is dropped with the change.
  const setCategory = (category: string | null) =>
    onChange({
      category,
      ...(value.day !== null && !dayOffered(value.day, category, now) ? { day: null } : null),
      ...(value.homeVisit && !homeVisitOffered(category) ? { homeVisit: false } : null),
    });
  const ratingLabel = (r: number) => t('search.ratingAtLeast', { rating: localDigits(String(r), lang).replace('.', lang === 'ar' ? '٫' : '.') });
  const venue = value.category === VENUE;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('search.done')} onPress={onClose} style={{ flex: 1, backgroundColor: colors.text, opacity: 0.4 }} />
        <View
          accessibilityViewIsModal
          accessibilityLabel={t('search.filtersTitle')}
          style={{ maxHeight: '85%', backgroundColor: colors.bg, borderTopStartRadius: radius.lg, borderTopEndRadius: radius.lg }}>
          <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
            <Txt variant="title">{t('search.filtersTitle')}</Txt>

            {ref.loading ? <Loading /> : null}
            {ref.error ? <ErrorState code={ref.error} onRetry={ref.retry} /> : null}

            <Group label={t('search.category')}>
              <ScrollView horizontal accessibilityLabel={t('search.category')} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
                <Chip label={t('search.allCategories')} selected={value.category === null} onPress={() => setCategory(null)} />
                {categories.map((c) => (
                  <Chip key={c.slug} label={localName(c.nameAr, c.nameEn, lang)} selected={value.category === c.slug} onPress={() => setCategory(c.slug)} />
                ))}
              </ScrollView>
            </Group>

            <Group label={t('city.label')}>
              <CityPicker cities={ref.cities} />
            </Group>

            {cityId !== null && districts.length > 0 ? (
              <Group label={t('search.district')}>
                <ScrollView horizontal accessibilityLabel={t('search.district')} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
                  <Chip label={t('search.allDistricts')} selected={value.district === null} onPress={() => onChange({ district: null, districtCity: null })} />
                  {districts.map((d) => (
                    <Chip key={d.district} label={shown(d)} selected={value.district === d.district} onPress={() => onChange({ district: d.district, districtCity: cityId })} />
                  ))}
                </ScrollView>
              </Group>
            ) : null}

            <Group label={t('search.forWhom')}>
              <GenderPicker />
              {value.day && !gender && dayNeedsGender(value.category) ? <ErrorText text={t('search.genderRequired')} variant="small" /> : null}
            </Group>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: minTouch }}>
              <Txt style={{ flex: 1 }}>{t('search.femaleStaff')}</Txt>
              <Switch
                accessibilityLabel={t('search.femaleStaff')}
                value={value.femaleStaff}
                onValueChange={(v) => onChange({ femaleStaff: v })}
                trackColor={{ true: colors.primary, false: colors.border }}
              />
            </View>

            {homeVisitOffered(value.category) ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: minTouch }}>
                <Txt style={{ flex: 1 }}>{t('search.homeVisit')}</Txt>
                <Switch
                  accessibilityLabel={t('search.homeVisit')}
                  value={value.homeVisit}
                  onValueChange={(v) => onChange({ homeVisit: v })}
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
            ) : null}

            <Group label={t('search.rating')}>
              <ScrollView horizontal accessibilityLabel={t('search.rating')} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
                <Chip label={t('search.anyRating')} selected={value.minRating === null} onPress={() => onChange({ minRating: null })} />
                {RATING_CHOICES.map((r) => (
                  <Chip key={r} label={ratingLabel(r)} selected={value.minRating === r} onPress={() => onChange({ minRating: r })} />
                ))}
              </ScrollView>
            </Group>

            <Field
              label={t('search.maxPrice')}
              value={localDigits(value.maxPrice, lang)}
              onChangeText={(text) => onChange({ maxPrice: cleanDigits(text) })}
              keyboardType="number-pad"
            />

            <Group label={t('search.day')}>
              {venue ? (
                // Venues are booked months ahead: a month calendar from tomorrow to a year away.
                <>
                  <View style={{ flexDirection: 'row' }}>
                    <Chip label={t('search.anyDay')} selected={value.day === null} onPress={() => onChange({ day: null })} />
                  </View>
                  <VenueDatePicker maxDaysAhead={VENUE_SEARCH_DAYS} day={value.day} onDay={(d) => onChange({ day: d })} />
                </>
              ) : (
                <ScrollView horizontal accessibilityLabel={t('search.day')} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
                  <Chip label={t('search.anyDay')} selected={value.day === null} onPress={() => onChange({ day: null })} />
                  {searchDayChips(now).map((d) => (
                    <Chip key={d} label={dayLabel(d)} selected={value.day === d} onPress={() => onChange({ day: d })} />
                  ))}
                </ScrollView>
              )}
            </Group>

            <View style={{ gap: space.sm }}>
              <Button label={t('search.done')} onPress={onClose} />
              <Button label={t('search.clear')} onPress={onClear} variant="secondary" />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
