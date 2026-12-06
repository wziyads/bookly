import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { SearchFilters } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { useBrowse } from '@/state/browse';
import { useClock } from '@/state/clock';
import { useCategories, useSearchPages } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { BusinessList } from './BusinessList';
import { dayNeedsGender, dayOffered, emptyFilters, maxPriceNumber, type FilterState } from './filterState';
import { Filters } from './Filters';
import { GenderPicker } from './GenderPicker';

const PRICE_DEBOUNCE_MS = 400;

export function Search() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ category?: string; focus?: string; today?: string; q?: string | string[] }>();
  const clock = useClock();
  const { cityId, gender, ready, setCity } = useBrowse();
  // «Available today» holds today only where the filter offers it: venues are booked from tomorrow, so they are searched
  // without a day (any day) rather than on a day they cannot be booked.
  const [filters, setFilters] = useState<FilterState>(() => {
    const routeCategory = typeof params.category === 'string' ? params.category : null;
    const now = clock();
    const today = riyadhDay(now);
    return { ...emptyFilters(routeCategory), ...(params.today === '1' && dayOffered(today, routeCategory, now) ? { day: today } : null) };
  });
  // The name search waits a moment after the last keystroke, like the price field.
  // A name from the link (/search?q=) is typed and searched from the first render, without the pause.
  const [linkName] = useState(() => (typeof params.q === 'string' ? params.q.trim().slice(0, 100) : ''));
  const [typed, setTyped] = useState(linkName);
  const [name, setName] = useState(linkName);
  // A new link while Search stays open (a later /search?q=) is applied the same way. Depending on the link, not on `typed`,
  // keeps the customer's own typing: the same link on a re-render changes nothing.
  const routeQ = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '';
  const appliedLink = useRef(linkName);
  useEffect(() => {
    if (routeQ && routeQ !== appliedLink.current) {
      appliedLink.current = routeQ;
      setTyped(routeQ);
      setName(routeQ);
    }
  }, [routeQ]);
  useEffect(() => {
    const id = setTimeout(() => setName(typed.trim()), PRICE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [typed]);
  // A district belongs to the city it was chosen in: with any other city (or none) it is neither searched nor shown, from the
  // very render that changes the city. Afterwards it is forgotten, so going back to that city does not bring it back. The
  // effect skips its run on mount: only a change of city clears the district.
  const district = filters.district !== null && filters.districtCity !== null && filters.districtCity === cityId ? filters.district : null;
  const firstCity = useRef(true);
  useEffect(() => {
    if (firstCity.current) { firstCity.current = false; return; }
    setFilters((f) => (f.district === null ? f : { ...f, district: null, districtCity: null }));
  }, [cityId]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const categories = useCategories();

  // Search about 400 ms after the last keystroke in the price field.
  const [price, setPrice] = useState(filters.maxPrice);
  useEffect(() => {
    if (filters.maxPrice === price) return;
    const id = setTimeout(() => setPrice(filters.maxPrice), PRICE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [filters.maxPrice, price]);

  // A category from the route that does not exist is ignored; wait for the list before using one.
  const category = filters.category !== null && categories.data && !categories.data.some((c) => c.slug === filters.category) ? null : filters.category;
  const waitingForCategories = category !== null && categories.isPending;

  // The database refuses a day without a gender (but for venues), so wait until one is chosen.
  const needsGender = filters.day !== null && gender === null && dayNeedsGender(category);
  const query: SearchFilters | null = ready && !needsGender && !waitingForCategories ? {
    query: name || undefined,
    category: category ?? undefined,
    cityId: cityId ?? undefined,
    gender: gender ?? undefined,
    femaleStaff: filters.femaleStaff ? true : undefined,
    maxPrice: maxPriceNumber(price),
    day: filters.day ?? undefined,
    district: district ?? undefined,
    homeVisit: filters.homeVisit || undefined,
    minRating: filters.minRating ?? undefined,
  } : null;
  const search = useSearchPages(query);
  const rows = search.data?.pages.flat() ?? [];

  const clear = () => {
    setFilters(emptyFilters(null));
    setPrice('');
    setTyped('');
    setName('');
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
    if (search.isError && rows.length === 0) return <ErrorState code={search.error.code} onRetry={() => search.refetch()} />;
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
        <Txt variant="small" muted>{search.hasNextPage ? t('search.resultsMore', { count: localDigits(String(rows.length), currentLang()) }) : countText('search.results', rows.length)}</Txt>
        {/* One list per page: each page fetches its own earliest times and covers once, and loading more leaves them be. */}
        <View style={{ gap: space.md }}>
          {(search.data?.pages ?? []).map((page, i) => <BusinessList key={i} businesses={page} />)}
        </View>
        {search.isFetchNextPageError ? <ErrorState code={search.error?.code ?? 'unknown'} onRetry={() => search.fetchNextPage()} /> : null}
        {search.hasNextPage && !search.isFetchNextPageError ? (
          <Button label={t('search.loadMore')} onPress={() => search.fetchNextPage()} loading={search.isFetchingNextPage} variant="secondary" />
        ) : null}
      </>
    );
  };

  return (
    <Screen scroll>
      <Button label={t('search.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Txt variant="title">{t('search.title')}</Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('search.filters')}
          onPress={() => setSheetOpen(true)}
          style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs, paddingHorizontal: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary }}>
          <Icon name="filter" color={colors.primary} />
          <Txt color={colors.primary}>{t('search.filters')}</Txt>
        </Pressable>
      </View>
      <Field
        label={t('search.byName')}
        placeholder={t('search.byNameHint')}
        value={typed}
        onChangeText={setTyped}
        autoFocus={params.focus === '1'}
        returnKeyType="search"
        clearButtonMode="while-editing"
      />
      {body()}
      <Filters
        visible={sheetOpen}
        value={{ ...filters, category, district }}
        onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))}
        onClear={clear}
        onClose={() => setSheetOpen(false)}
      />
    </Screen>
  );
}
