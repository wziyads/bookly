import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import type { BusinessDetail, Gender } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { mapsUrl } from '@/lib/maps';
import { useOpenLink } from '@/lib/useOpenLink';
import { ServesBadge } from '@/features/discovery/ServesBadge';
import { useBrowse } from '@/state/browse';
import { useBusiness, useCategories, useCities, usePhotoUrls } from '@/state/queries';
import { space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { HoursTable } from './HoursTable';
import { ServiceList } from './ServiceList';
import { PhotoStrip } from './PhotoStrip';
import { StaffList } from './StaffList';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="heading" heading>{title}</Txt>
      {children}
    </View>
  );
}

const sectionsOf = (serves: BusinessDetail['serves']): Gender[] =>
  serves === 'men' ? ['male'] : serves === 'women' ? ['female'] : ['male', 'female'];

function Details({ business }: { business: BusinessDetail }) {
  const lang = currentLang();
  const { colors } = useTheme();
  const { gender, setGender } = useBrowse();
  const { open, failed: linkFailed } = useOpenLink();
  const category = useCategories().data?.find((c) => c.slug === business.categorySlug);
  const city = useCities().data?.find((c) => c.id === business.cityId);
  const name = localName(business.nameAr, business.nameEn, lang);

  const genders = sectionsOf(business.serves);
  // A business serving both asks for a section; the choice is the saved browse gender.
  const section: Gender | null = genders.length === 1 ? genders[0] : gender !== null && genders.includes(gender) ? gender : null;
  const services = business.services.filter((s) => s.gender === section);
  const staff = business.staff.filter((p) => p.sectionGender === section);

  // One signed-url call for the business photos and every public staff photo.
  const photoPaths = [...(business.photos ?? []), ...business.staff.flatMap((p) => (p.photoPath ? [p.photoPath] : []))];
  const urls = usePhotoUrls(photoPaths).data ?? {};

  const book = (serviceId: string) =>
    router.push({ pathname: '/book/[serviceId]', params: { serviceId, businessId: business.id } });

  return (
    <Screen scroll>
      <Button label={t('business.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <PhotoStrip photos={business.photos ?? []} urls={urls} />
      <View style={{ gap: space.sm }}>
        <Txt variant="title" heading>{name}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {category ? <Txt muted>{localName(category.nameAr, category.nameEn, lang)}</Txt> : null}
          {category && business.district ? <Txt muted>{t('card.separator')}</Txt> : null}
          {business.district ? <Txt muted>{business.district}</Txt> : null}
          {business.district && city ? <Txt muted>{t('card.separator')}</Txt> : null}
          {city ? <Txt muted>{localName(city.nameAr, city.nameEn, lang)}</Txt> : null}
        </View>
        <ServesBadge serves={business.serves} />
      </View>
      {business.description ? <Txt>{business.description}</Txt> : null}

      <Section title={t('business.services')}>
        {genders.length > 1 ? (
          <Segmented<Gender | ''>
            label={t('business.section')}
            options={[{ value: 'male', label: t('gender.men') }, { value: 'female', label: t('gender.women') }]}
            value={section ?? ''}
            onChange={(g) => g !== '' && setGender(g)}
          />
        ) : null}
        {section === null ? <Txt muted>{t('business.pickSection')}</Txt> : <ServiceList services={services} onBook={book} />}
      </Section>

      {section === null ? null : (
        <Section title={t('business.staff')}>
          <StaffList staff={staff} photoUrls={urls} />
        </Section>
      )}

      <Section title={t('business.hours')}>
        <HoursTable business={business} />
      </Section>

      <Section title={t('business.location')}>
        {business.address ? <Txt>{business.address}</Txt> : null}
        {business.lat !== null && business.lng !== null ? (
          <Button
            label={t('business.openMaps')}
            variant="secondary"
            onPress={() => open(mapsUrl(business.lat as number, business.lng as number, name))}
          />
        ) : null}
        {business.phone ? (
          <Button label={t('business.call')} onPress={() => open(`tel:${business.phone}`)} />
        ) : null}
        {linkFailed ? <Txt color={colors.danger}>{t('business.linkFailed')}</Txt> : null}
      </Section>
    </Screen>
  );
}

export function BusinessPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useBusiness(String(id ?? ''));
  if (query.isPending) return <Loading />;
  if (query.isError) {
    if (query.error.code === 'not_found') {
      return (
        <Screen>
          <EmptyState title={t('business.notFoundTitle')} hint={t('business.notFoundHint')} />
          <Button label={t('business.backHome')} onPress={() => router.replace('/')} />
        </Screen>
      );
    }
    return <ErrorState code={query.error.code} onRetry={() => void query.refetch()} />;
  }
  return <Details business={query.data} />;
}
