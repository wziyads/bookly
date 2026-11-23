import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { dualDate, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { useAuth } from '@/state/AuthProvider';
import { useBizClients } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { radius, space, useTheme, raised } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { StatusBanner } from '../StatusBanner';

const SEARCH_DEBOUNCE_MS = 400;

/** The owner's clients: people who booked with a mobile number, with visits and no-shows. */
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
  const count = (n: number) => localDigits(String(n), lang);

  if (!isOwner) return <Screen><ErrorState code="forbidden" /></Screen>;
  const rows = list.data?.pages.flat() ?? [];

  return (
    <Screen scroll>
      <Banner title={t('biz.tabs.clients')} />
      <StatusBanner status={business.status} note={business.statusNote} />
      <Field label={t('bizClients.search')} value={typed} onChangeText={setTyped} />
      {list.isPending ? <Loading /> : list.isError ? <ErrorState code={list.error.code} onRetry={() => void list.refetch()} /> : (
        <>
          {rows.length === 0 ? <EmptyState title={search ? t('bizClients.noMatch') : t('bizClients.empty')} /> : null}
          {rows.map((c) => (
            <Pressable
              key={c.phone}
              testID={`client-${c.phone}`}
              accessibilityRole="button"
              accessibilityLabel={c.name}
              onPress={() => router.push({ pathname: '/biz/client/[phone]', params: { phone: c.phone } })}
              style={{ padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, ...raised(colors) }}>
              <Txt variant="heading">{c.name}</Txt>
              <Txt muted style={{ writingDirection: 'ltr', alignSelf: 'flex-start' }}>{c.phone}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                <Txt variant="small">{c.visits === 1 ? t('bizClients.visitsOne') : t('bizClients.visits', { count: count(c.visits) })}</Txt>
                {c.upcoming ? <Txt variant="small">{t('bizClients.upcoming', { count: count(c.upcoming) })}</Txt> : null}
                {c.noShows ? (
                  <Txt variant="small" color={c.noShows >= 2 ? colors.danger : colors.muted}>{c.noShows === 1 ? t('bizClients.noShowsOne') : t('bizClients.noShows', { count: count(c.noShows) })}</Txt>
                ) : null}
              </View>
              {c.lastVisit ? <Txt variant="small" muted>{t('bizClients.lastVisit', { date: dualDate(riyadhDay(new Date(c.lastVisit)), lang, hijriFirst) })}</Txt> : null}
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
