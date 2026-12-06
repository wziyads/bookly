import { View } from 'react-native';

import type { Review } from '@/data/types';
import { countText } from '@/i18n/count';
import { currentLang, t } from '@/i18n';
import { joinList } from '@/lib/separator';
import { dualDate, riyadhDay } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBusinessReviews, useReviewSummaries } from '@/state/queries';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

import { ratingText, stars } from './format';
import { ReportReview } from './ReportReview';

/** `returnTo`: where a signed-out customer comes back to after signing in to report it. */
export function ReviewItem({ r, returnTo }: { r: Review; returnTo: string }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const service = localName(r.serviceNameAr, r.serviceNameEn, lang);
  return (
    <View style={{ gap: space.xs, paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}>
      <Txt color={colors.gold} accessibilityLabel={t('reviews.starOf', { n: String(r.rating) })}>{stars(r.rating)}</Txt>
      <Txt variant="small" muted>
        {joinList([r.author, service, dualDate(riyadhDay(new Date(r.createdAt)), lang, hijriFirst)].filter((x): x is string => Boolean(x)), lang)}
      </Txt>
      {r.body ? <Txt>{r.body}</Txt> : null}
      {r.reply ? (
        <View style={{ gap: 2, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.bg }}>
          <Txt variant="small" color={colors.primary}>{t('reviews.reply')}</Txt>
          <Txt variant="small">{r.reply}</Txt>
        </View>
      ) : null}
      <ReportReview review={r} returnTo={returnTo} />
    </View>
  );
}

/** The business page's reviews: average and count, the latest reviews with the business's replies, more on demand. */
export function ReviewsSection({ businessId }: { businessId: string }) {
  const summaries = useReviewSummaries([businessId]);
  const summary = summaries.data?.[businessId];
  const reviews = useBusinessReviews(businessId);
  const rows = reviews.data?.pages.flat() ?? [];
  if (summaries.isPending || reviews.isPending) return null;
  if (!summary && rows.length === 0) return <Txt muted>{t('reviews.none')}</Txt>;
  return (
    <View style={{ gap: space.sm }}>
      {summary ? (
        <Txt variant="heading" accessibilityLabel={t('reviews.summaryA11y', { avg: ratingText(summary.average), count: countText('reviews.count', summary.reviews) })}>
          {joinList([`★ ${ratingText(summary.average)}`, countText('reviews.count', summary.reviews)], currentLang())}
        </Txt>
      ) : null}
      {rows.map((r) => <ReviewItem key={r.id} r={r} returnTo={`/business/${businessId}`} />)}
      {reviews.hasNextPage ? (
        <Button label={t('reviews.more')} variant="secondary" loading={reviews.isFetchingNextPage} onPress={() => void reviews.fetchNextPage()} />
      ) : null}
    </View>
  );
}
