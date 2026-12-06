import type { AdminBusinessReport } from '../adminTypes';
import type { BusinessReportReason } from '../types';
import { ids } from './seed';

/** A report on a business; `reporterId` is null for the sample one and once the reporter's account is deleted. */
export interface StoredBusinessReport { businessId: string; reporterId: string | null; reason: BusinessReportReason; createdAt: string; handledAt: string | null }
export interface BusinessReportHost { businessReports?: StoredBusinessReport[] }

/** One open report, of the spa (the barber is the business most tests use), so that the admin's reported list has something to show. */
export const sampleBusinessReports = (): StoredBusinessReport[] => [
  { businessId: ids.spa, reporterId: null, reason: 'photos', createdAt: '2026-11-20T10:00:00.000Z', handledAt: null },
];
export const businessReportsOf = (st: BusinessReportHost): StoredBusinessReport[] => st.businessReports ?? sampleBusinessReports();
export const ensureBusinessReports = (st: BusinessReportHost): StoredBusinessReport[] => (st.businessReports ??= sampleBusinessReports());
/** Marks a business's open reports handled. */
export const handleBusinessReports = (st: BusinessReportHost, businessId: string, at: string) => {
  for (const q of ensureBusinessReports(st)) if (q.businessId === businessId && q.handledAt === null) q.handledAt = at;
};

/** What the admin sees: the approved businesses with open reports, the oldest open report first. `named` gives a business's names, or null when it is not approved. */
export function listBusinessReports(st: BusinessReportHost, named: (businessId: string) => { nameAr: string; nameEn: string } | null): AdminBusinessReport[] {
  const open = businessReportsOf(st).filter((q) => q.handledAt === null);
  const out: { first: string; row: AdminBusinessReport }[] = [];
  for (const businessId of new Set(open.map((q) => q.businessId))) {
    const names = named(businessId);
    if (!names) continue;
    const mine = open.filter((q) => q.businessId === businessId);
    out.push({ first: mine.map((q) => q.createdAt).sort()[0],
      row: { businessId, ...names, reports: mine.length, reasons: [...new Set(mine.map((q) => q.reason))].sort() } });
  }
  return out.sort((a, b) => a.first.localeCompare(b.first) || a.row.businessId.localeCompare(b.row.businessId)).map((x) => x.row);
}
