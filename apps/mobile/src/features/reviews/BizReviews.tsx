import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { OwnerReview } from '@/data/types';
import { useBiz } from '@/features/biz/BizGate';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizReviews } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { ReviewItem } from './ReviewsSection';

function Reply({ review, businessId }: { review: OwnerReview; businessId: string }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const [text, setText] = useState(review.reply ?? '');
  const [dirty, setDirty] = useState(false);
  // A reply that arrives later (a refetch, another device) replaces the field unless the owner is mid-edit.
  const [seen, setSeen] = useState(review.reply);
  if (seen !== review.reply) {
    setSeen(review.reply);
    if (!dirty) setText(review.reply ?? '');
  }
  const [error, setError] = useState<string | null>(null);
  const post = useBizAction(businessId, (v: { id: string; reply: string }) => backend.biz.replyToReview(v.id, v.reply));
  // Nothing to send while the text is empty or still the saved reply (spaces aside).
  const changed = text.trim() !== '' && text.trim() !== (review.reply ?? '').trim();
  const send = async () => {
    setError(null);
    try {
      await post.mutateAsync({ id: review.id, reply: text.trim() });
      setDirty(false);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <Field label={t('reviews.replyPlaceholder')} value={text} onChangeText={(v) => { setDirty(true); setText(v); }} maxLength={500} multiline editable={!post.isPending} />
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t(review.reply ? 'reviews.replyUpdate' : 'reviews.replySend')} variant="secondary" disabled={!changed} loading={post.isPending} onPress={() => void send()} />
    </View>
  );
}

/** Business mode: every review of the business (hidden ones marked); the owner replies publicly. */
export function BizReviews() {
  const router = useRouter();
  const { colors } = useTheme();
  const { business, isOwner } = useBiz();
  const reviews = useBizReviews(business.id);
  const body = () => {
    if (reviews.isPending) return <Loading />;
    if (reviews.isError) return <ErrorState code={reviews.error.code} onRetry={() => void reviews.refetch()} />;
    const rows = reviews.data.pages.flat();
    if (rows.length === 0) return <EmptyState title={t('reviews.none')} />;
    return (
      <>
        {rows.map((r) => (
          <Card key={r.id}>
            {r.hidden ? <Txt variant="small" color={colors.accent}>{t('reviews.hiddenTag')}</Txt> : null}
            <ReviewItem r={r} />
            {isOwner ? <Reply review={r} businessId={business.id} /> : null}
          </Card>
        ))}
        {reviews.hasNextPage ? <Button label={t('reviews.more')} variant="secondary" loading={reviews.isFetchingNextPage} onPress={() => void reviews.fetchNextPage()} /> : null}
      </>
    );
  };
  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/more'))} />
      <Banner title={t('reviews.title')} />
      {body()}
    </Screen>
  );
}
