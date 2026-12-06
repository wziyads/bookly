import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { VENUE } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { listText } from '@/i18n/listText';
import { dualDate, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { useAuth } from '@/state/AuthProvider';
import { useBizClients, useBizSettings } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { radius, space, useTheme, raised } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { Badge } from '../calendar/BizStatusBadge';
import { StatusBanner } from '../StatusBanner';

const SEARCH_DEBOUNCE_MS = 400;

/** The owner's clients: people who booked with a mobile number, with visits and no-shows; a venue's site visitors are tagged. */
export function Clients() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { business, isOwner } = useBiz();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setSearch(typed.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [typed]);
  const list = useBizClients(business.id, search, isOwner);
  // At a venue «زيارة» is the site visit (the «زائر» tag), so completed bookings are counted as such there (0055 counts hall bookings).
  const settings = useBizSettings(business.id);
  const venue = (business.categorySlug ?? settings.data?.categorySlug ?? null) === VENUE;
  const count = (n: number) => localDigits(String(n), lang);

  if (!isOwner) return <Screen><ErrorState code="forbidden" /></Screen>;
  const rows = list.data?.pages.flat() ?? [];

  return (
    <Screen scroll>
      <Banner title={t('biz.tabs.clients')} />
      <StatusBanner status={business.status} note={business.statusNote} businessId={business.id} isOwner={isOwner} />
      <Field label={t('bizClients.search')} value={typed} onChangeText={setTyped} />
      {list.isPending ? <Loading /> : list.isLoadingError ? <ErrorState code={list.error.code} onRetry={() => void list.refetch()} /> : (
        <>
          {rows.length === 0 ? <EmptyState title={search ? t('bizClients.noMatch') : t('bizClients.empty')} /> : null}
          {rows.map((c) => (
            <Pressable
              key={c.phone}
              testID={`client-${c.phone}`}
              accessibilityRole="button"
              accessibilityLabel={listText([c.name, c.visitor ? t('bizClients.visitor') : null])}
              onPress={() => router.push({ pathname: '/biz/client/[phone]', params: { phone: c.phone } })}
              style={{ padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, ...raised(colors) }}>
              <Txt variant="heading">{c.name}</Txt>
              {c.visitor ? <Badge icon="pin" label={t('bizClients.visitor')} color={colors.primary} /> : null}
              <Txt muted style={{ writingDirection: 'ltr', alignSelf: 'flex-start' }}>{c.phone}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                <Txt variant="small">{countText(venue ? 'bizClients.doneN' : 'bizClients.visitsN', c.visits)}</Txt>
                {c.upcoming ? <Txt variant="small">{t('bizClients.upcoming', { count: count(c.upcoming) })}</Txt> : null}
                {c.noShows ? (
                  <Txt variant="small" color={c.noShows >= 2 ? colors.danger : colors.muted}>{countText('bizClients.noShowsN', c.noShows)}</Txt>
                ) : null}
              </View>
              {c.lastVisit ? <Txt variant="small" muted>{t(venue ? 'bizClients.lastDone' : 'bizClients.lastVisit', { date: dualDate(riyadhDay(new Date(c.lastVisit)), lang, hijriFirst) })}</Txt> : null}
            </Pressable>
          ))}
          {list.hasNextPage ? (
            <Button label={t('bizClients.more')} variant="secondary" loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
          ) : null}
        </>
      )}
    </Screen>
  );
}
