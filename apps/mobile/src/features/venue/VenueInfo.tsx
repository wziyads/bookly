import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import type { BusinessDetail } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { localName } from '@/lib/names';
import { useVenue } from '@/state/queries';
import { radius, raised, space, useTheme } from '@/theme/tokens';
import { Button, ErrorState, Loading, Txt } from '@/theme/ui';

import { TermsText } from './parts';
import {
  addonPriceText, amenityText, endsNextDay, guestsText, placeVars, sar, sectionText, termsVersionText, venueTypeText, wallRange,
} from './venueText';

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="heading" heading>{title}</Txt>
      {children}
    </View>
  );
}

function Tag({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <Txt variant="small">{label}</Txt>
    </View>
  );
}

/**
 * A free site visit (0043), booked with the ordinary slot flow: one button, or one per hall when more than one takes
 * visitors. Nothing where the venue takes none (or the database has none yet).
 */
function SiteVisits({ business }: { business: BusinessDetail }) {
  const visits = business.siteVisits ?? [];
  if (visits.length === 0) return null;
  const open = (serviceId: string) => router.push({ pathname: '/book/[serviceId]', params: { serviceId, businessId: business.id } });
  return (
    <Block title={t('visit.title')}>
      <Txt muted>{t('visit.hint', placeVars(business.venueType))}</Txt>
      {visits.map((v) => (
        <Button key={v.id} variant="secondary" onPress={() => open(v.id)}
          label={visits.length > 1 ? t('visit.bookIn', { section: sectionText(v.gender) }) : t('visit.book')} />
      ))}
    </Block>
  );
}

/** A venue's page body: type and amenities, sections with capacity, sessions with times and a starting price, add-ons, terms, «احجز». */
export function VenueInfo({ business }: { business: BusinessDetail }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const venue = useVenue(business.id);
  const book = () => router.push({ pathname: '/venue/[businessId]', params: { businessId: business.id } });
  const amenities = business.amenities ?? [];

  const body = () => {
    if (venue.isPending) return <Loading />;
    if (venue.isLoadingError) return <ErrorState code={venue.error.code} onRetry={() => void venue.refetch()} />;
    const { sections, sessions, addons, terms } = venue.data;
    const offered = sections.filter((s) => s.capacity !== null);
    const bookable = sessions.some((s) => s.fromPrice !== null);
    return (
      <>
        {offered.length ? (
          <Block title={t('venue.sections')}>
            {offered.map((s) => (
              <View key={s.id} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                <Txt>{sectionText(s.gender)}</Txt>
                <Txt muted>{t('venue.holds', { guests: guestsText(s.capacity as number) })}</Txt>
              </View>
            ))}
          </Block>
        ) : null}

        <Block title={t('venue.sessions')}>
          {sessions.length === 0 ? <Txt muted>{t('venue.noSessions')}</Txt> : null}
          {sessions.map((s, i) => (
            <View key={s.id} testID={`venue-session-${i}`}
              style={{ padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, ...raised(colors) }}>
              <Txt variant="heading">{localName(s.nameAr, s.nameEn, lang)}</Txt>
              <Txt>{wallRange(s.start, s.end)}</Txt>
              {endsNextDay(s.start, s.end) ? <Txt variant="small" color={colors.accent}>{t('venue.nextDay')}</Txt> : null}
              {s.fromPrice !== null ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
                  <Txt color={colors.primary}>{t('venue.from', { price: sar(s.fromPrice) })}</Txt>
                  <Txt variant="small" muted>{t('card.vat')}</Txt>
                </View>
              ) : null}
            </View>
          ))}
          {sessions.length ? <Txt variant="small" muted>{t('venue.weekendNote')}</Txt> : null}
        </Block>

        {addons.length ? (
          <Block title={t('venue.addons')}>
            {addons.map((a) => (
              <View key={a.id} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                <Txt style={{ flex: 1, minWidth: '45%' }}>{localName(a.nameAr, a.nameEn, lang)}</Txt>
                <Txt muted>{addonPriceText(a.price, a.perGuest)}</Txt>
              </View>
            ))}
          </Block>
        ) : null}

        <Block title={t('venue.terms', placeVars(business.venueType))}>
          {terms ? (
            <>
              <Txt variant="small" muted>{termsVersionText(terms.version)}</Txt>
              <TermsText body={terms.body} />
            </>
          ) : <Txt muted>{t('venue.noTerms', placeVars(business.venueType))}</Txt>}
        </Block>

        {bookable ? (
          <View style={{ gap: space.xs }}>
            <Button label={t('venue.book')} onPress={book} />
            <Txt variant="small" muted>{t('venue.bookHint')}</Txt>
          </View>
        ) : null}

        <SiteVisits business={business} />
      </>
    );
  };

  return (
    <View style={{ gap: space.xl }}>
      {business.venueType || amenities.length ? (
        <View style={{ gap: space.sm }}>
          {business.venueType ? <Txt variant="heading" color={colors.primary}>{venueTypeText(business.venueType)}</Txt> : null}
          {amenities.length ? (
            <View accessible accessibilityLabel={`${t('venue.amenities')}: ${listText(amenities.map(amenityText))}`} style={{ gap: space.xs }}>
              <Txt variant="small" muted>{t('venue.amenities')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {amenities.map((a) => <Tag key={a} label={amenityText(a)} />)}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      {body()}
    </View>
  );
}
