import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, View } from 'react-native';

import type { BusinessDetail, Gender } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { mapsUrl } from '@/lib/maps';
import { ServesBadge } from '@/features/discovery/ServesBadge';
import { useBrowse } from '@/state/browse';
import { useBusiness, useCategories } from '@/state/queries';
import { space } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { HoursTable } from './HoursTable';
import { ServiceList } from './ServiceList';
import { StaffList } from './StaffList';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="heading">{title}</Txt>
      {children}
    </View>
  );
}

const sectionsOf = (serves: BusinessDetail['serves']): Gender[] =>
  serves === 'men' ? ['male'] : serves === 'women' ? ['female'] : ['male', 'female'];

function Details({ business }: { business: BusinessDetail }) {
  const lang = currentLang();
  const { gender } = useBrowse();
  const [picked, setPicked] = useState<Gender | null>(null);
  const category = useCategories().data?.find((c) => c.slug === business.categorySlug);
  const name = localName(business.nameAr, business.nameEn, lang);

  const genders = sectionsOf(business.serves);
  const section = [picked, gender].find((g): g is Gender => g !== null && genders.includes(g)) ?? genders[0];
  const services = business.services.filter((s) => s.gender === section);
  const sectionIds = new Set(services.map((s) => s.sectionId));
  const staff = business.staff.filter((p) => sectionIds.has(p.sectionId));

  const book = (serviceId: string) =>
    // The booking route arrives with the next task, which removes this cast.
    router.push({ pathname: '/book/[serviceId]', params: { serviceId, businessId: business.id } } as never);

  return (
    <Screen scroll>
      <Button label={t('business.back')} variant="secondary" onPress={() => router.back()} />
      <View style={{ gap: space.sm }}>
        <Txt variant="title">{name}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {category ? <Txt muted>{localName(category.nameAr, category.nameEn, lang)}</Txt> : null}
          {category && business.district ? <Txt muted>{t('card.separator')}</Txt> : null}
          {business.district ? <Txt muted>{business.district}</Txt> : null}
        </View>
        <ServesBadge serves={business.serves} />
      </View>
      {business.description ? <Txt>{business.description}</Txt> : null}

      <Section title={t('business.services')}>
        {genders.length > 1 ? (
          <Segmented<Gender>
            options={[{ value: 'male', label: t('gender.men') }, { value: 'female', label: t('gender.women') }]}
            value={section}
            onChange={setPicked}
          />
        ) : null}
        <ServiceList services={services} onBook={book} />
      </Section>

      <Section title={t('business.staff')}>
        <StaffList staff={staff} />
      </Section>

      <Section title={t('business.hours')}>
        <HoursTable business={business} />
      </Section>

      <Section title={t('business.location')}>
        {business.address ? <Txt>{business.address}</Txt> : null}
        {business.lat !== null && business.lng !== null ? (
          <Button
            label={t('business.openMaps')}
            variant="secondary"
            onPress={() => Linking.openURL(mapsUrl(business.lat as number, business.lng as number, name)).catch(() => {})}
          />
        ) : null}
        {business.phone ? (
          <Button label={t('business.call')} onPress={() => Linking.openURL(`tel:${business.phone}`).catch(() => {})} />
        ) : null}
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
