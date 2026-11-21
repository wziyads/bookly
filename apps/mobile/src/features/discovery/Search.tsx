import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { SearchFilters } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { useBrowse } from '@/state/browse';
import { useSearchPages } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { BusinessCard } from './BusinessCard';
import { emptyFilters, maxPriceNumber, type FilterState } from './filterState';
import { Filters } from './Filters';
import { GenderPicker } from './GenderPicker';

export function Search() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ category?: string }>();
  const { cityId, gender, ready, setCity } = useBrowse();
  const [filters, setFilters] = useState<FilterState>(() => emptyFilters(typeof params.category === 'string' ? params.category : null));
  const [sheetOpen, setSheetOpen] = useState(false);

  // The database refuses a day without a gender, so wait until one is chosen.
  const needsGender = filters.day !== null && gender === null;
  const query: SearchFilters | null = ready && !needsGender ? {
    category: filters.category ?? undefined,
    cityId: cityId ?? undefined,
    gender: gender ?? undefined,
    femaleStaff: filters.femaleStaff ? true : undefined,
    maxPrice: maxPriceNumber(filters.maxPrice),
    day: filters.day ?? undefined,
  } : null;
  const search = useSearchPages(query);
  const rows = search.data?.pages.flat() ?? [];

  const clear = () => {
    setFilters(emptyFilters(null));
    setCity(null);
  };

  const body = () => {
    if (needsGender) {
      return (
        <View style={{ gap: space.sm }}>
          <Txt color={colors.danger}>{t('search.genderRequired')}</Txt>
          <GenderPicker />
        </View>
      );
    }
    if (search.isError) return <ErrorState code={search.error.code} onRetry={() => search.refetch()} />;
    if (!search.data) return <Loading />;
    if (rows.length === 0) {
      return (
        <>
          <EmptyState title={t('search.emptyTitle')} hint={t('search.emptyHint')} />
          <Button label={t('search.clear')} onPress={clear} variant="secondary" />
        </>
      );
    }
    return (
      <>
        <Txt variant="small" muted>{t('search.results', { count: localDigits(String(rows.length), currentLang()) })}</Txt>
        {rows.map((b) => (
          <BusinessCard key={b.id} business={b} onPress={() => router.push(`/business/${b.id}` as never)} />
        ))}
        {search.hasNextPage ? (
          <Button label={t('search.loadMore')} onPress={() => search.fetchNextPage()} loading={search.isFetchingNextPage} variant="secondary" />
        ) : null}
      </>
    );
  };

  return (
    <Screen scroll>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Txt variant="title">{t('search.title')}</Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('search.filters')}
          onPress={() => setSheetOpen(true)}
          style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary }}>
          <Icon name="filter" color={colors.primary} />
          <Txt color={colors.primary}>{t('search.filters')}</Txt>
        </Pressable>
      </View>
      {body()}
      <Filters
        visible={sheetOpen}
        value={filters}
        onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))}
        onClear={clear}
        onClose={() => setSheetOpen(false)}
      />
    </Screen>
  );
}
