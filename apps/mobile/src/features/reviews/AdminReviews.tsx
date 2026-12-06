import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { dualDate, riyadhDay } from '@/lib/dates';
import type { AdminReview } from '@/data/adminTypes';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useAdminAction, useAdminReviews } from '@/state/adminQueries';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { stars } from './format';

function Row({ r }: { r: AdminReview }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const toggle = useAdminAction((hidden: boolean) => backend.admin.setReviewHidden(r.id, hidden));
  return (
    <Card>
      <Txt variant="heading">{localName(r.businessNameAr, r.businessNameEn, lang)}</Txt>
      {localName(r.serviceNameAr, r.serviceNameEn, lang) ? <Txt muted testID="review-service">{localName(r.serviceNameAr, r.serviceNameEn, lang)}</Txt> : null}
      {r.hidden ? <Txt variant="small" color={colors.accent}>{t('reviews.hiddenTag')}</Txt> : null}
      <Txt color={colors.gold}>{stars(r.rating)}</Txt>
      <Txt variant="small" muted>{dualDate(riyadhDay(new Date(r.createdAt)), lang, hijriFirst)}</Txt>
      {r.author ? <Txt variant="small" muted>{r.author}</Txt> : null}
      {r.body ? <Txt>{r.body}</Txt> : null}
      {r.reply ? (
        <View style={{ gap: 2, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.bg }}>
          <Txt variant="small" color={colors.primary}>{t('reviews.reply')}</Txt>
          <Txt variant="small">{r.reply}</Txt>
        </View>
      ) : null}
      <Button label={r.hidden ? t('reviews.show') : t('reviews.hide')} variant="secondary" loading={toggle.isPending}
        onPress={() => void toggle.mutateAsync(!r.hidden).catch(() => {})} />
    </Card>
  );
}

/** Admin: the newest reviews, with Hide / Show for abusive ones. */
export function AdminReviews() {
  const router = useRouter();
  const reviews = useAdminReviews();
  const body = () => {
    if (reviews.isPending) return <Loading />;
    if (reviews.isLoadingError) return <ErrorState code={reviews.error.code} onRetry={() => void reviews.refetch()} />;
    const rows = reviews.data.pages.flat();
    if (rows.length === 0) return <EmptyState title={t('reviews.none')} />;
    return (
      <>
        {rows.map((r) => <Row key={r.id} r={r} />)}
        {reviews.hasNextPage ? <Button label={t('reviews.more')} variant="secondary" loading={reviews.isFetchingNextPage} onPress={() => void reviews.fetchNextPage()} /> : null}
      </>
    );
  };
  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/admin'))} />
      <Banner title={t('reviews.title')} />
      {body()}
    </Screen>
  );
}
