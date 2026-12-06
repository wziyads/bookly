import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { localName } from '@/lib/names';
import { useAdminCities } from '@/state/adminQueries';
import { Banner } from '@/theme/Banner';
import { radius, raised, space, useTheme } from '@/theme/tokens';
import { Button, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

/** The cities customers can pick; tap one to rename it, or add a new one. */
export function AdminCities() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const cities = useAdminCities();
  const body = () => {
    if (cities.isPending) return <Loading />;
    if (cities.isLoadingError) return <ErrorState code={cities.error.code} onRetry={() => void cities.refetch()} />;
    return (
      <View style={{ gap: space.sm }}>
        {cities.data.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={listText([localName(c.nameAr, c.nameEn, lang), c.slug])}
            onPress={() => router.push(`/admin/city/${c.id}`)}
            style={({ pressed }) => ({ padding: space.md, gap: 2, borderRadius: radius.lg, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1, ...raised(colors) })}>
            <Txt variant="heading">{localName(c.nameAr, c.nameEn, lang)}</Txt>
            <Txt variant="small" muted style={{ writingDirection: 'ltr' }}>{c.slug}</Txt>
          </Pressable>
        ))}
      </View>
    );
  };
  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/admin'))} />
      <Banner title={t('admin.cities')} />
      {body()}
      <Button label={t('admin.city.add')} onPress={() => router.push('/admin/city/new')} />
    </Screen>
  );
}
