import type { AdminReview } from '../adminTypes';
import type { OwnerReview, Review, ReviewSummary } from '../types';
import { BUSINESSES, ids } from './seed';

/** A review in demo state (samples first, then the demo customer's own). */
export interface StoredReview {
  id: string; bookingId: string | null; businessId: string; authorId: string | null; author: string; rating: number; body: string;
  serviceNameAr: string; serviceNameEn: string; reply: string | null; repliedAt: string | null; hidden: boolean; createdAt: string;
}
export interface ReviewHost { reviews?: StoredReview[] }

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

export const reviewsOf = (st: ReviewHost): StoredReview[] => st.reviews ?? sampleReviews();
export const ensureReviews = (st: ReviewHost): StoredReview[] => (st.reviews ??= sampleReviews());

const newest = (a: StoredReview, b: StoredReview) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
export const toReview = (r: StoredReview): Review => ({
  id: r.id, rating: r.rating, body: r.body, author: r.author, serviceNameAr: r.serviceNameAr, serviceNameEn: r.serviceNameEn,
  createdAt: r.createdAt, reply: r.reply, repliedAt: r.repliedAt,
});
export const toOwnerReview = (r: StoredReview): OwnerReview => ({ ...toReview(r), hidden: r.hidden });
export const toAdminReview = (r: StoredReview): AdminReview => {
  const b = BUSINESSES.find((x) => x.id === r.businessId);
  return { id: r.id, businessId: r.businessId, businessNameAr: b?.nameAr ?? '', businessNameEn: b?.nameEn ?? '', rating: r.rating, body: r.body,
    author: r.author, createdAt: r.createdAt, reply: r.reply, hidden: r.hidden,
    serviceNameAr: r.serviceNameAr, serviceNameEn: r.serviceNameEn };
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
