import { useRouter } from 'expo-router';

import type { AdminReview } from '@/data/adminTypes';
import { currentLang, t } from '@/i18n';
import { localName } from '@/lib/names';
import { useAdminAction, useAdminReviews } from '@/state/adminQueries';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { stars } from './format';

function Row({ r }: { r: AdminReview }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const toggle = useAdminAction((hidden: boolean) => backend.admin.setReviewHidden(r.id, hidden));
  return (
    <Card>
      <Txt variant="heading">{localName(r.businessNameAr, r.businessNameEn, currentLang())}</Txt>
      {r.hidden ? <Txt variant="small" color={colors.accent}>{t('reviews.hiddenTag')}</Txt> : null}
      <Txt color={colors.gold}>{stars(r.rating)}</Txt>
      {r.author ? <Txt variant="small" muted>{r.author}</Txt> : null}
      {r.body ? <Txt>{r.body}</Txt> : null}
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
    if (reviews.isError) return <ErrorState code={reviews.error.code} onRetry={() => void reviews.refetch()} />;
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
