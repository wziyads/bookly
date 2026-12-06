import type { AdminBusinessReport } from '@/data/adminTypes';
import { t, type Lang } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { joinList } from '@/lib/separator';

import { businessReasonLabel } from '../business/ReportBusiness';

/** "Reports: 2", then the distinct reasons: what the admin sees of a business's open reports (never who reported). */
export const reportsLine = (r: Pick<AdminBusinessReport, 'reports' | 'reasons'>, lang: Lang): string =>
  joinList([t('reviews.reportsLine', { count: localDigits(String(r.reports), lang) }), ...r.reasons.map(businessReasonLabel)], lang);
