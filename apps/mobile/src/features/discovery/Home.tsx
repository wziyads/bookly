import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { Category } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { riyadhDay } from '@/lib/dates';
import { useBrowse } from '@/state/browse';
import { useClock } from '@/state/clock';
import { useSearch } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { radius, space, useTheme } from '@/theme/tokens';
import { ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { BusinessCard } from './BusinessCard';
import { CityPicker } from './CityPicker';
import { GenderPicker } from './GenderPicker';
import { useReferenceData } from './useReferenceData';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="heading">{title}</Txt>
      {children}
    </View>
  );
}

function CategoryCards({ categories }: { categories: Category[] }) {
  const { colors } = useTheme();
  const lang = currentLang();
  return (
    <View style={{ gap: space.md }}>
      {categories.map((c) => (
        <Pressable
          key={c.slug}
          accessibilityRole="button"
          onPress={() => router.push(`/search?category=${c.slug}`)}
          style={({ pressed }) => ({
            minHeight: 72,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: space.xl,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
            opacity: pressed ? 0.9 : 1,
          })}>
          <Txt variant="title" color={colors.onPrimary}>{localName(c.nameAr, c.nameEn, lang)}</Txt>
          <Icon name="chevron-forward" color={colors.onPrimary} />
        </Pressable>
      ))}
    </View>
  );
}

function AvailableToday() {
  const { cityId, gender } = useBrowse();
  const day = riyadhDay(useClock()());
  const search = useSearch(gender ? { cityId: cityId ?? undefined, gender, day, limit: 10 } : null);
  if (!gender) return <Txt muted>{t('home.pickGender')}</Txt>;
  if (search.isError) return <ErrorState code={search.error.code} onRetry={() => search.refetch()} />;
  if (!search.data) return <Loading />;
  if (search.data.length === 0) return <Txt muted>{t('home.noneToday')}</Txt>;
  return (
    <View style={{ gap: space.md }}>
      {search.data.map((b) => (
        <BusinessCard key={b.id} business={b} onPress={() => router.push(`/business/${b.id}` as never)} />
      ))}
    </View>
  );
}

export function Home() {
  const { ready } = useBrowse();
  const ref = useReferenceData();
  if (!ready || ref.loading) return <Loading />;
  if (ref.error) {
    return (
      <Screen>
        <ErrorState code={ref.error} onRetry={ref.retry} />
      </Screen>
    );
  }
  return (
    <Screen scroll>
      <View style={{ gap: space.xs, paddingTop: space.md }}>
        <Txt variant="title">{t('home.title')}</Txt>
        <Txt muted>{t('home.subtitle')}</Txt>
      </View>
      <CityPicker cities={ref.cities} />
      <GenderPicker />
      <Section title={t('home.categories')}>
        <CategoryCards categories={ref.categories} />
      </Section>
      <Section title={t('home.availableToday')}>
        <AvailableToday />
      </Section>
    </Screen>
  );
}
