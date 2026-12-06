import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { AdminCity, CityInput } from '@/data/adminTypes';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { pastedPair } from '@/lib/coords';
import { toLatinDigits } from '@/lib/digits';
import { useAdminAction, useAdminCities } from '@/state/adminQueries';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { space } from '@/theme/tokens';
import { Button, ErrorState, ErrorText, Field, Loading, Screen, Txt } from '@/theme/ui';

/** "٢٦٫١٤", "26,14" or "26.14" → 26.14; anything else is NaN. */
export function parseCoordinate(s: string): number {
  const v = toLatinDigits(s).replace(/[٫,،]/g, '.').trim();
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
}

function Form({ existing }: { existing: AdminCity | null }) {
  const router = useRouter();
  const backend = useBackend();
  const [nameAr, setNameAr] = useState(existing?.nameAr ?? '');
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? '');
  const [slug, setSlug] = useState(existing?.slug ?? '');
  const [lat, setLat] = useState(existing ? String(existing.lat) : '');
  const [lng, setLng] = useState(existing ? String(existing.lng) : '');
  const [error, setError] = useState<string | null>(null);
  const save = useAdminAction((input: CityInput) => backend.admin.saveCity(input));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/admin/cities'));
  /** Both numbers pasted into one field fill both. */
  const coord = (before: string, v: string, set: (v: string) => void) => {
    const pair = pastedPair(before, v);
    if (pair) { setLat(pair[0]); setLng(pair[1]); } else set(v);
  };

  const submit = async () => {
    setError(null);
    const la = parseCoordinate(lat);
    const ln = parseCoordinate(lng);
    if (Number.isNaN(la) || Number.isNaN(ln)) { setError(t('errors.invalid')); return; }
    const input: CityInput = { slug: slug.trim(), nameAr: nameAr.trim(), nameEn: nameEn.trim(), lat: la, lng: ln };
    try {
      await save.mutateAsync(existing ? { id: existing.id, ...input } : input);
      back();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={back} />
      <Banner title={existing ? t('admin.city.editTitle') : t('admin.city.newTitle')} />
      <Field label={t('admin.city.nameAr')} value={nameAr} onChangeText={setNameAr} noAutocorrect maxLength={60} />
      <Field label={t('admin.city.nameEn')} value={nameEn} onChangeText={setNameEn} noAutocorrect maxLength={60} />
      {existing ? (
        // Fixed once the city exists: shown as text, not as a field that looks locked for now.
        <View accessible accessibilityLabel={`${t('admin.city.slug')}: ${slug}`} style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('admin.city.slug')}</Txt>
          <Txt style={{ writingDirection: 'ltr', alignSelf: 'flex-start' }}>{slug}</Txt>
        </View>
      ) : (
        <>
          <Field label={t('admin.city.slug')} value={slug} onChangeText={setSlug} autoCapitalize="none" noAutocorrect
            style={{ writingDirection: 'ltr' }} maxLength={40} />
          <Txt variant="small" muted>{t('admin.city.slugHint')}</Txt>
        </>
      )}
      <Field label={t('admin.city.lat')} value={lat} onChangeText={(v) => coord(lat, v, setLat)} keyboardType="decimal-pad" style={{ writingDirection: 'ltr' }} />
      <Field label={t('admin.city.lng')} value={lng} onChangeText={(v) => coord(lng, v, setLng)} keyboardType="decimal-pad" style={{ writingDirection: 'ltr' }} />
      <Txt variant="small" muted>{t('admin.city.coordsHint')}</Txt>
      {error ? <ErrorText text={error} /> : null}
      {save.isPending ? <Txt muted>{t('admin.city.saving')}</Txt> : null}
      <Button label={t('admin.city.save')} loading={save.isPending} onPress={() => void submit()} />
    </Screen>
  );
}

/** Add a city (`/admin/city/new`) or edit one. */
export function CityEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cities = useAdminCities();
  if (id === 'new') return <Form existing={null} />;
  if (cities.isPending) return <Loading />;
  if (cities.isLoadingError) return <ErrorState code={cities.error.code} onRetry={() => void cities.refetch()} />;
  const existing = cities.data.find((c) => c.id === id);
  if (!existing) return <Screen><Txt>{t('admin.city.notFound')}</Txt></Screen>;
  return <Form key={existing.id} existing={existing} />;
}
