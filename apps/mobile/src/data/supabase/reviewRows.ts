import type { MyReview, OwnerReview, Review } from '../types';

export interface ReviewRow {
  review_id: string; rating: number; body: string; author: string; service_name_ar: string; service_name_en: string;
  created_at: string; reply: string | null; replied_at: string | null; hidden?: boolean;
}
const iso = (s: string) => new Date(s).toISOString();
export const toReview = (r: ReviewRow): Review => ({
  id: r.review_id, rating: r.rating, body: r.body, author: r.author, serviceNameAr: r.service_name_ar, serviceNameEn: r.service_name_en ?? '',
  createdAt: iso(r.created_at), reply: r.reply, repliedAt: r.replied_at ? iso(r.replied_at) : null,
});
export const toOwnerReview = (r: ReviewRow): OwnerReview => ({ ...toReview(r), hidden: r.hidden === true });

/** What my_review returns (0067). */
export interface MyReviewRow {
  review_id: string; rating: number; body: string; created_at: string; reply: string | null; replied_at: string | null; hidden: boolean;
}
export const toMyReview = (r: MyReviewRow): MyReview => ({
  id: r.review_id, rating: r.rating, body: r.body, createdAt: iso(r.created_at), reply: r.reply, repliedAt: r.replied_at ? iso(r.replied_at) : null, hidden: r.hidden,
});
