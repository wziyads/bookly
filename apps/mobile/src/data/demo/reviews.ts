import type { AdminReview } from '../adminTypes';
import type { MyReview, OwnerReview, Review, ReviewReportReason, ReviewSummary } from '../types';
import { BUSINESSES, ids } from './seed';

/** A review in demo state (samples first, then the demo customer's own). */
export interface StoredReview {
  id: string; bookingId: string | null; businessId: string; authorId: string | null; author: string; rating: number; body: string;
  serviceNameAr: string; serviceNameEn: string; reply: string | null; repliedAt: string | null; hidden: boolean; createdAt: string;
  /** An admin removed the reply: it cannot be written again. */
  replyLocked?: boolean;
}
/** A report on a review; `reporterId` is null for the sample one and once the reporter's account is deleted. */
export interface StoredReport { reviewId: string; reporterId: string | null; reason: ReviewReportReason; createdAt: string; handledAt: string | null }
/** `reviewBlocks`: authors stopped from reviewing, by author key (a person's id; a sample review's author by name). */
export interface ReviewHost { reviews?: StoredReview[]; reviewReports?: StoredReport[]; reviewBlocks?: string[] }

const service = (businessId: string, serviceId: string) => {
  const s = BUSINESSES.find((b) => b.id === businessId)?.services.find((x) => x.id === serviceId);
  return { serviceNameAr: s?.nameAr ?? '', serviceNameEn: s?.nameEn ?? '' };
};
const sample = (n: number, businessId: string, serviceId: string, author: string, rating: number, body: string, createdAt: string,
  reply: string | null = null): StoredReview => ({
  id: `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`, bookingId: null, businessId, authorId: null, author, rating, body,
  ...service(businessId, serviceId), reply, repliedAt: reply ? createdAt : null, hidden: false, createdAt,
});

export const sampleReviews = (): StoredReview[] => [
  sample(1, ids.barber, ids.barberHaircut, 'خالد', 5, 'قصة ممتازة وتعامل راقٍ، والمكان نظيف.', '2026-11-15T15:00:00.000Z', 'شكرًا لزيارتك يا خالد، ننتظرك دائمًا.'),
  sample(2, ids.barber, ids.barberBeard, 'فهد', 4, 'سريع ومرتب، لكن الانتظار طال قليلًا.', '2026-11-12T18:00:00.000Z'),
  sample(3, ids.spa, ids.spaWomen, 'نورة', 5, 'جلسة مريحة جدًا، والموظفة لطيفة.', '2026-11-14T12:00:00.000Z'),
  sample(4, ids.events, ids.bridal, 'ريم', 5, 'مكياج العروس كان كما تمنيت.', '2026-11-10T16:00:00.000Z', 'ألف مبروك، سعدنا بخدمتك.'),
];

/** One open report, so that the admin's reported tab has something to show. */
export const sampleReports = (): StoredReport[] => [
  { reviewId: sampleReviews()[1].id, reporterId: null, reason: 'offensive', createdAt: '2026-11-20T09:00:00.000Z', handledAt: null },
];
export const reportsOf = (st: ReviewHost): StoredReport[] => st.reviewReports ?? sampleReports();
export const ensureReports = (st: ReviewHost): StoredReport[] => (st.reviewReports ??= sampleReports());
export const openReports = (st: ReviewHost, reviewId: string) => reportsOf(st).filter((q) => q.reviewId === reviewId && q.handledAt === null);
/** Marks the open reports on these reviews handled. */
export const handleReports = (st: ReviewHost, reviewIds: string[], at: string) => {
  for (const q of ensureReports(st)) if (q.handledAt === null && reviewIds.includes(q.reviewId)) q.handledAt = at;
};
/** A sample review has no person behind it: its author is told apart by name. */
export const authorKey = (r: Pick<StoredReview, 'authorId' | 'author'>) => r.authorId ?? `sample:${r.author}`;
export const isBlocked = (st: ReviewHost, userId: string) => (st.reviewBlocks ?? []).includes(userId);

export const reviewsOf = (st: ReviewHost): StoredReview[] => st.reviews ?? sampleReviews();
export const ensureReviews = (st: ReviewHost): StoredReview[] => (st.reviews ??= sampleReviews());

const newest = (a: StoredReview, b: StoredReview) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
export const toReview = (r: StoredReview): Review => ({
  id: r.id, rating: r.rating, body: r.body, author: r.author, serviceNameAr: r.serviceNameAr, serviceNameEn: r.serviceNameEn,
  createdAt: r.createdAt, reply: r.reply, repliedAt: r.repliedAt,
});
export const toOwnerReview = (r: StoredReview): OwnerReview => ({ ...toReview(r), hidden: r.hidden });
export const toMyReview = (r: StoredReview): MyReview => ({
  id: r.id, rating: r.rating, body: r.body, createdAt: r.createdAt, reply: r.reply, repliedAt: r.repliedAt, hidden: r.hidden,
});
export const toAdminReview = (r: StoredReview, st: ReviewHost): AdminReview => {
  const b = BUSINESSES.find((x) => x.id === r.businessId);
  const open = openReports(st, r.id);
  return { id: r.id, businessId: r.businessId, businessNameAr: b?.nameAr ?? '', businessNameEn: b?.nameEn ?? '', rating: r.rating, body: r.body,
    author: r.author, createdAt: r.createdAt, reply: r.reply, hidden: r.hidden,
    serviceNameAr: r.serviceNameAr, serviceNameEn: r.serviceNameEn,
    reports: open.length, reasons: [...new Set(open.map((q) => q.reason))].sort(), authorBlocked: (st.reviewBlocks ?? []).includes(authorKey(r)) };
};
export const visibleFor = (st: ReviewHost, businessId: string) => reviewsOf(st).filter((r) => r.businessId === businessId && !r.hidden).sort(newest);
export const sorted = (list: StoredReview[]) => [...list].sort(newest);
export function summaries(st: ReviewHost, businessIds: string[]): Record<string, ReviewSummary> {
  const out: Record<string, ReviewSummary> = {};
  for (const id of businessIds.slice(0, 50)) {
    const list = visibleFor(st, id);
    if (list.length) out[id] = { average: Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10, reviews: list.length };
  }
  return out;
}
