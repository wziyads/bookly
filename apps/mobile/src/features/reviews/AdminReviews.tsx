import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { dualDate, riyadhDay } from '@/lib/dates';
import type { AdminReview } from '@/data/adminTypes';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { joinList } from '@/lib/separator';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useAdminAction, useAdminReviews } from '@/state/adminQueries';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, ErrorText, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { Stars } from './Stars';

function Row({ r }: { r: AdminReview }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const tools = backend.capabilities.reviewReports;
  const toggle = useAdminAction((hidden: boolean) => backend.admin.setReviewHidden(r.id, hidden));
  const keep = useAdminAction(() => backend.admin.keepReview(r.id));
  const removeReply = useAdminAction(() => backend.admin.removeReviewReply(r.id));
  const block = useAdminAction((blocked: boolean) => backend.admin.setReviewerBlocked(r.id, blocked));
  const [ask, setAsk] = useState<'reply' | 'block' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = (action: () => Promise<unknown>) => {
    setError(null);
    void action().catch((e: unknown) => setError(errorText(e))).finally(() => setAsk(null));
  };
  return (
    <Card>
      <Txt variant="heading">{localName(r.businessNameAr, r.businessNameEn, lang)}</Txt>
      {localName(r.serviceNameAr, r.serviceNameEn, lang) ? <Txt muted testID="review-service">{localName(r.serviceNameAr, r.serviceNameEn, lang)}</Txt> : null}
      {r.hidden ? <Txt variant="small" color={colors.accent}>{t('reviews.hiddenTag')}</Txt> : null}
      <Stars rating={r.rating} />
      <Txt variant="small" muted>{dualDate(riyadhDay(new Date(r.createdAt)), lang, hijriFirst)}</Txt>
      {r.author ? <Txt variant="small" muted>{r.author}</Txt> : null}
      {r.body ? <Txt>{r.body}</Txt> : null}
      {tools && r.reports > 0 ? (
        <Txt variant="small" color={colors.accent}>
          {joinList([t('reviews.reportsLine', { count: localDigits(String(r.reports), lang) }), ...r.reasons.map((x) => t(`reviews.reason.${x}`))], lang)}
        </Txt>
      ) : null}
      {r.reply ? (
        <View style={{ gap: 2, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.bg }}>
          <Txt variant="small" color={colors.primary}>{t('reviews.reply')}</Txt>
          <Txt variant="small">{r.reply}</Txt>
        </View>
      ) : null}
      {error ? <ErrorText text={error} /> : null}
      <Button label={r.hidden ? t('reviews.show') : t('reviews.hide')} variant="secondary" loading={toggle.isPending}
        onPress={() => act(() => toggle.mutateAsync(!r.hidden))} />
      {tools && r.reports > 0 ? <Button label={t('reviews.keep')} variant="secondary" loading={keep.isPending} onPress={() => act(() => keep.mutateAsync(undefined))} /> : null}
      {tools && r.reply ? <Button label={t('reviews.removeReply')} variant="secondary" onPress={() => setAsk('reply')} /> : null}
      {tools ? (
        r.authorBlocked
          ? <Button label={t('reviews.allow')} variant="secondary" loading={block.isPending} onPress={() => act(() => block.mutateAsync(false))} />
          : <Button label={t('reviews.block')} variant="secondary" onPress={() => setAsk('block')} />
      ) : null}
      <ConfirmDialog
        visible={ask === 'reply'}
        title={t('reviews.removeReply')}
        confirmLabel={t('reviews.removeReply')}
        cancelLabel={t('records.cancel')}
        destructive
        loading={removeReply.isPending}
        onConfirm={() => act(() => removeReply.mutateAsync(undefined))}
        onCancel={() => setAsk(null)}>
        <Txt>{t('reviews.removeReplyConfirm')}</Txt>
      </ConfirmDialog>
      <ConfirmDialog
        visible={ask === 'block'}
        title={t('reviews.block')}
        confirmLabel={t('reviews.block')}
        cancelLabel={t('records.cancel')}
        destructive
        loading={block.isPending}
        onConfirm={() => act(() => block.mutateAsync(true))}
        onCancel={() => setAsk(null)}>
        <Txt>{t('reviews.blockConfirm')}</Txt>
      </ConfirmDialog>
    </Card>
  );
}

/** Admin: the reviews that were reported, or all of them, newest first; Hide / Show, and the report tools while the gate is on. */
export function AdminReviews() {
  const router = useRouter();
  const tabs = useBackend().capabilities.reviewReports;
  const [tab, setTab] = useState<'reported' | 'all'>('reported');
  const reported = tabs && tab === 'reported';
  const reviews = useAdminReviews(undefined, reported);
  const body = () => {
    if (reviews.isPending) return <Loading />;
    if (reviews.isLoadingError) return <ErrorState code={reviews.error.code} onRetry={() => void reviews.refetch()} />;
    const rows = reviews.data.pages.flat();
    if (rows.length === 0) return <EmptyState title={t(reported ? 'reviews.noReports' : 'reviews.none')} />;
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
      {tabs ? (
        <Segmented<'reported' | 'all'>
          label={t('reviews.title')}
          options={[{ value: 'reported', label: t('reviews.tabReported') }, { value: 'all', label: t('reviews.tabAll') }]}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      {body()}
    </Screen>
  );
}
