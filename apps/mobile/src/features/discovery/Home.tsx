import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import type { Category } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { categoryIcon, categoryPalette } from '@/lib/categoryLook';
import { riyadhDay } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBrowse } from '@/state/browse';
import { useClock } from '@/state/clock';
import { useSearch } from '@/state/queries';
import { HeroHeader } from '@/theme/HeroHeader';
import { useHeaderScroll } from '@/theme/LightStatusBar';
import { IconTile } from '@/theme/IconTile';
import { Appear } from '@/theme/motion';
import { SearchBar } from '@/theme/SearchBar';
import { minTouch, space, useTextGrowth, useTheme } from '@/theme/tokens';
import { Chip, ErrorState, Loading, Txt } from '@/theme/ui';

import { BusinessList } from './BusinessList';
import { CityPicker } from './CityPicker';
import { GenderPicker } from './GenderPicker';
import { useReferenceData } from './useReferenceData';

const OVERLAP = 26;
/** The narrowest a category tile gets at the normal text size. */
const TILE = 96;

function Section({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: space.md }}>
        <Txt variant="heading" heading>{title}</Txt>
        {action ? (
          <Pressable accessibilityRole="link" onPress={action.onPress} hitSlop={8} style={{ minHeight: minTouch, justifyContent: 'center' }}>
            <Txt variant="small" color={colors.primary}>{action.label}</Txt>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/**
 * Three to a row with full names, fewer with large text so a name keeps its words whole; a shorter last row stretches its
 * tiles to fill it (five categories: three, then two halves). Each tile comes in a moment after the one before.
 */
function CategoryTiles({ categories }: { categories: Category[] }) {
  const { isDark } = useTheme();
  const lang = currentLang();
  const minWidth = TILE * useTextGrowth('small');
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {categories.map((c, i) => (
        <Appear key={c.slug} index={i} style={{ flexBasis: '30%', flexGrow: 1, minWidth }}>
          <IconTile
            label={localName(c.nameAr, c.nameEn, lang)}
            icon={categoryIcon(c.slug)}
            palette={categoryPalette(c.slug, isDark)}
            onPress={() => router.push(`/search?category=${c.slug}`)}
            style={{ flex: 1 }}
          />
        </Appear>
      ))}
    </View>
  );
}

function AvailableToday() {
  const { cityId, gender } = useBrowse();
  const day = riyadhDay(useClock()());
  const search = useSearch(gender ? { cityId: cityId ?? undefined, gender, day, limit: 10 } : null);
  if (!gender) return <Txt muted>{t('home.pickGender')}</Txt>;
  if (search.isLoadingError) return <ErrorState code={search.error.code} onRetry={() => search.refetch()} />;
  if (!search.data) return <Loading compact />;
  if (search.data.length === 0) return <Txt muted>{t('home.noneToday')}</Txt>;
  return <BusinessList businesses={search.data} />;
}

/**
 * By the Riyadh hour: morning before noon, afternoon until 17:00 (the time step's day parts), then evening. Arabic says
 * «مساء الخير» for both afternoon and evening; English says "Good afternoon". With the first name when signed in.
 */
function useGreeting(): string {
  const { profile } = useAuth();
  const now = useClock()();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', hour12: false }).format(now)) % 24;
  const greeting = t(hour < 12 ? 'home.morning' : hour < 17 ? 'home.afternoon' : 'home.evening');
  const first = profile?.fullName.trim().split(/\s+/)[0];
  return first ? t('home.greetName', { greeting, name: first }) : greeting;
}

export function Home() {
  const { colors } = useTheme();
  const { ready } = useBrowse();
  const ref = useReferenceData();
  const greeting = useGreeting();
  const header = useHeaderScroll();
  if (!ready) return <Loading />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView {...header.scroll} contentContainerStyle={{ paddingBottom: space.xxl }}>
        <HeroHeader overlap={OVERLAP} under={header.under} onLayout={header.onHeaderLayout}>
          <Txt variant="small" color={colors.onHero} style={{ opacity: 0.85 }}>{greeting}</Txt>
          <Txt variant="title" heading color={colors.onHero}>{t('home.headline')}</Txt>
          {ref.citiesError ? (
            <View accessible accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
              <Txt variant="small" color={colors.onHero} style={{ flexShrink: 1 }}>
                {t(`errors.${ref.citiesError}`, { defaultValue: t('errors.unknown') })}
              </Txt>
              <Chip tone="hero" label={t('common.retry')} selected={false} onPress={ref.retryCities} />
            </View>
          ) : !ref.citiesLoading ? <CityPicker cities={ref.cities} tone="hero" /> : null}
          <GenderPicker tone="hero" />
        </HeroHeader>
        <View style={{ marginTop: -OVERLAP, paddingHorizontal: space.lg }}>
          <SearchBar placeholder={t('home.search')} onPress={() => router.push('/search?focus=1')} />
        </View>
        <View style={{ padding: space.lg, gap: space.xl }}>
          <Section title={t('home.categories')}>
            {ref.categoriesLoading ? <Loading compact /> : ref.categoriesError ? <ErrorState code={ref.categoriesError} onRetry={ref.retryCategories} /> : <CategoryTiles categories={ref.categories} />}
          </Section>
          <Section title={t('home.availableToday')} action={{ label: t('home.seeAll'), onPress: () => router.push('/search?today=1') }}>
            <AvailableToday />
          </Section>
        </View>
      </ScrollView>
    </View>
  );
}
