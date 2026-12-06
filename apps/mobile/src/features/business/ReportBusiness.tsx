import { useQueryClient } from '@tanstack/react-query';

import type { MyBusiness } from '@/data/bizTypes';
import { BUSINESS_REPORT_REASONS, type BusinessReportReason } from '@/data/types';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { toAppError } from '@/lib/errors';
import { bqk } from '@/state/bizQueries';
import { useBackend } from '@/state/BackendProvider';
import { useReportBusiness } from '@/state/queries';

import { ReportButton } from '../reports/ReportButton';

/** The reason's words: the first is this feature's own, the others are those of the reviews. */
export const businessReasonLabel = (reason: BusinessReportReason) => t(reason === 'photos' ? 'businessReport.photos' : `reviews.reason.${reason}`);

/**
 * A quiet "report this business" at the very end of its page. Nothing while the gate is off, nor for the business's owner and
 * linked staff when the app already knows it (their businesses were loaded for business mode); otherwise the server decides and
 * its `forbidden` is said in words that fit.
 */
export function ReportBusiness({ businessId }: { businessId: string }) {
  const enabled = useBackend().capabilities.businessReports;
  const report = useReportBusiness();
  const mine = useQueryClient().getQueryData<MyBusiness[]>(bqk.mine);
  if (!enabled || mine?.some((b) => b.id === businessId)) return null;
  return (
    <ReportButton
      label={t('businessReport.button')}
      title={t('businessReport.title')}
      reasons={BUSINESS_REPORT_REASONS.map((value) => ({ value, label: businessReasonLabel(value) }))}
      send={(reason) => report.mutateAsync({ businessId, reason: reason as BusinessReportReason })}
      returnTo={`/business/${businessId}`}
      errorFor={(e) => (toAppError(e).code === 'forbidden' ? t('businessReport.own') : errorText(e))}
    />
  );
}
