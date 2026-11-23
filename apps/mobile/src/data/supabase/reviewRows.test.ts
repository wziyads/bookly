import { toOwnerReview, toReview } from './reviewRows';

test('review rows map to the app shape; dates become ISO; hidden only for owners', () => {
  const row = { review_id: 'r', rating: 4, body: 'جيد', author: 'سارة', service_name_ar: 'قص', service_name_en: '', created_at: '2026-11-20T10:00:00+00:00',
    reply: 'شكرًا', replied_at: '2026-11-21T10:00:00+00:00', hidden: true };
  expect(toReview(row)).toEqual({ id: 'r', rating: 4, body: 'جيد', author: 'سارة', serviceNameAr: 'قص', serviceNameEn: '', createdAt: '2026-11-20T10:00:00.000Z',
    reply: 'شكرًا', repliedAt: '2026-11-21T10:00:00.000Z' });
  expect(toOwnerReview(row).hidden).toBe(true);
  expect(toReview({ ...row, reply: null, replied_at: null }).repliedAt).toBeNull();
});
