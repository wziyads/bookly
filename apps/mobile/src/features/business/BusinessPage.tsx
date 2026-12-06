import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { useContext } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { isPetClinic, isVenue, type BusinessDetail, type Gender } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { mapsUrl } from '@/lib/maps';
import { useOpenLink } from '@/lib/useOpenLink';
import { ServesBadge } from '@/features/discovery/ServesBadge';
import { useBrowse } from '@/state/browse';
import { useBusiness, useCategories, useCities, usePhotoUrls } from '@/state/queries';
import { Cover } from '@/theme/Cover';
import { Icon } from '@/theme/Icon';
import { LightStatusBar, useHeaderScroll } from '@/theme/LightStatusBar';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, ErrorText, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { ReviewsSection } from '@/features/reviews/ReviewsSection';
import { VenueInfo } from '@/features/venue/VenueInfo';

import { HoursTable } from './HoursTable';
import { ServiceList } from './ServiceList';
import { PhotoStrip } from './PhotoStrip';
import { ReportBusiness } from './ReportBusiness';
import { StaffList } from './StaffList';

const HERO = 230;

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
  const description = localName(business.description, business.descriptionEn, lang);
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const header = useHeaderScroll();

  // A pet clinic serves everyone alike: every service and team member, no section to choose.
  const petClinic = isPetClinic(business);
  const venue = isVenue(business);
  const genders = petClinic ? [] : sectionsOf(business.serves);
  // A business serving both asks for a section; the choice is the saved browse gender.
  const section: Gender | null = genders.length === 1 ? genders[0] : gender !== null && genders.includes(gender) ? gender : null;
  const shown = petClinic || section !== null;
  const services = petClinic ? business.services : business.services.filter((s) => s.gender === section);
  const staff = petClinic ? business.staff : business.staff.filter((p) => p.sectionGender === section);

  // One signed-url call for the business photos and every public staff photo.
  const photoPaths = [...(business.photos ?? []), ...business.staff.flatMap((p) => (p.photoPath ? [p.photoPath] : []))];
  const urls = usePhotoUrls(photoPaths).data ?? {};

  const book = (serviceId: string) =>
    router.push({ pathname: '/book/[serviceId]', params: { serviceId, businessId: business.id } });
  const bookGroup = () => router.push({ pathname: '/group/[businessId]', params: { businessId: business.id } });

  const photos = business.photos ?? [];
  const where = [category ? localName(category.nameAr, category.nameEn, lang) : null, localName(business.district, business.districtEn, lang) || null,
    city ? localName(city.nameAr, city.nameEn, lang) : null].filter((x): x is string => Boolean(x));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <ScrollView {...header.scroll} contentContainerStyle={{ paddingBottom: space.xxl }}>
      <LightStatusBar on={header.under} />
      <Cover url={photos[0] ? urls[photos[0]] : null} categorySlug={business.categorySlug} height={HERO + top} onLayout={header.onHeaderLayout}>
        {/* Starts below the back button, however tall the text gets. */}
        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.7)']} style={{ marginTop: top + space.sm + minTouch, padding: space.lg, paddingTop: space.xxl, gap: space.xs }}>
          <Txt variant="title" heading color="#FFFFFF">{name}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {where.flatMap((part, i) => [
              ...(i > 0 ? [<Txt key={`sep-${i}`} color="#F3EFE7">{t('card.separator')}</Txt>] : []),
              <Txt key={`part-${i}`} color="#F3EFE7">{part}</Txt>,
            ])}
          </View>
        </LinearGradient>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('business.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          hitSlop={8}
          style={{ position: 'absolute', top: top + space.sm, start: space.lg, width: minTouch, height: minTouch, borderRadius: minTouch / 2,
            backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' }}>
          {/* The light theme's green in both themes: the circle is white in both. */}
          <Icon name="chevron-back" color="#0F6B5C" />
        </Pressable>
      </Cover>
      <View style={{ padding: space.lg, gap: space.xl }}>
      {petClinic || venue ? null : (
        <View style={{ gap: space.sm }}>
          <ServesBadge serves={business.serves} />
        </View>
      )}
      {photos.length > 1 ? <PhotoStrip photos={photos.slice(1)} urls={urls} /> : null}
      {description ? <Txt>{description}</Txt> : null}

      {/* A venue is booked as a session on a date, per section: no services, team or opening hours. */}
      {venue ? <VenueInfo business={business} /> : (
      <>
      <Section title={t('business.services')}>
        {genders.length > 1 ? (
          <Segmented<Gender | ''>
            label={t('business.section')}
            options={[{ value: 'male', label: t('gender.men') }, { value: 'female', label: t('gender.women') }]}
            value={section ?? ''}
            onChange={(g) => g !== '' && setGender(g)}
          />
        ) : null}
        {shown ? <ServiceList services={services} business={business} onBook={book} /> : <Txt muted>{t('business.pickSection')}</Txt>}
        {business.groupBookings ? (
          <View style={{ gap: space.xs }}>
            <Button label={t('business.bookGroup')} variant="secondary" onPress={bookGroup} />
            <Txt variant="small" muted>{t('business.bookGroupHint')}</Txt>
          </View>
        ) : null}
      </Section>

      {shown ? (
        <Section title={t('business.staff')}>
          <StaffList staff={staff} photoUrls={urls} />
        </Section>
      ) : null}

      <Section title={t('business.hours')}>
        <HoursTable business={business} />
      </Section>
      </>
      )}

      <Section title={t('reviews.title')}>
        <ReviewsSection businessId={business.id} />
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
        {linkFailed ? <ErrorText text={t('business.linkFailed')} /> : null}
      </Section>

      <ReportBusiness businessId={business.id} />
      </View>
    </ScrollView>
    </View>
  );
}

export function BusinessPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useBusiness(String(id ?? ''));
  if (query.isPending) return <Loading />;
  if (query.isLoadingError) {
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
