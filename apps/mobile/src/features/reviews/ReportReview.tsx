import { REVIEW_REPORT_REASONS, type ReviewReportReason } from '@/data/types';
import { t } from '@/i18n';
import { useBackend } from '@/state/BackendProvider';
import { useReportReview } from '@/state/queries';

import { ReportButton } from '../reports/ReportButton';

/**
 * A quiet "report this review" under a review; the four reasons in a dialog; the "sent" line once it is sent. Nothing while the gate
 * is off. Without `author` the review is one's own, and what is reported is the business's reply to it.
 */
export function ReportReview({ reviewId, author, returnTo }: { reviewId: string; author?: string; returnTo: string }) {
  const enabled = useBackend().capabilities.reviewReports;
  const report = useReportReview();
  if (!enabled) return null;
  const reply = author === undefined;
  return (
    <ReportButton
      label={t(reply ? 'reviews.reportReply' : 'reviews.report')}
      accessibilityLabel={reply ? t('reviews.reportReply') : t('reviews.reportOf', { author })}
      title={t(reply ? 'reviews.reportReplyTitle' : 'reviews.reportTitle')}
      reasons={REVIEW_REPORT_REASONS.map((value) => ({ value, label: t(`reviews.reason.${value}`) }))}
      send={(reason) => report.mutateAsync({ reviewId, reason: reason as ReviewReportReason })}
      returnTo={returnTo}
    />
  );
}
