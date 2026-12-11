import type { Client } from './client';
import { REVIEW_REPORTS_LIVE } from './reviewReports';
import { toMyReview } from './reviewRows';
import { createSupabaseAdminBackend, toAdminReview } from './admin';
import { createSupabaseBackend } from './supabaseBackend';

// Plan 55 (0067): reporting reviews, deleting one's own and the admins' decisions, behind a gate until the migration is live.
function fake(rpc: (fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const rpcMock = jest.fn(async (fn: string, args: Record<string, unknown>) => rpc(fn, args));
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: rpcMock,
    from: () => { throw new Error('no table reads expected'); },
  } as unknown as Client;
  return { client, rpc: rpcMock };
}
const none = () => ({ data: null, error: null });

test('the gate is open: 0067 is live (2026-12-11)', () => {
  expect(REVIEW_REPORTS_LIVE).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake(none).client).capabilities.reviewReports).toBe(true);
});

test('with the gate closed, none of the new functions reaches the server and the admin list is called as before', async () => {
  const f = fake((fn) => ({ data: fn === 'admin_reviews' ? [] : null, error: null }));
  const b = createSupabaseBackend('http://x', 'k', f.client, { reviewReports: false });
  await expect(b.reportReview('r', 'other')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.myReview('b')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.deleteMyReview('r')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.admin.listReviews(undefined, 0, true)).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.admin.keepReview('r')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.admin.removeReviewReply('r')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.admin.setReviewerBlocked('r', true)).rejects.toMatchObject({ code: 'unavailable' });
  expect(f.rpc).not.toHaveBeenCalled();
  await b.admin.listReviews(undefined, 0);
  await b.admin.listReviews(true, 50);
  expect(f.rpc.mock.calls).toEqual([
    ['admin_reviews', { p_limit: 50, p_offset: 0 }],
    ['admin_reviews', { p_hidden: true, p_limit: 50, p_offset: 50 }],
  ]);
});

describe('with the gate open (0067 live)', () => {
  const ROW = { review_id: 'r', rating: 4, body: 'جيد', created_at: '2026-11-20T10:00:00+00:00', reply: null, replied_at: null, hidden: false };

  test('the customer calls map to the functions', async () => {
    const f = fake((fn) => ({ data: fn === 'my_review' ? [ROW] : null, error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { reviewReports: true });
    expect(b.capabilities.reviewReports).toBe(true);
    await b.reportReview('r1', 'false_info');
    expect(await b.myReview('bk')).toEqual({ id: 'r', rating: 4, body: 'جيد', createdAt: '2026-11-20T10:00:00.000Z', reply: null, repliedAt: null, hidden: false });
    await b.deleteMyReview('r1');
    expect(f.rpc.mock.calls).toEqual([
      ['report_review', { p_review_id: 'r1', p_reason: 'false_info' }],
      ['my_review', { p_booking_id: 'bk' }],
      ['delete_my_review', { p_review_id: 'r1' }],
    ]);
  });

  test('no row from my_review is no review', async () => {
    const b = createSupabaseBackend('http://x', 'k', fake(() => ({ data: [], error: null })).client, { reviewReports: true });
    expect(await b.myReview('bk')).toBeNull();
  });

  test('the admin calls map to the functions; the reported list sends p_reported', async () => {
    const f = fake(() => ({ data: [], error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { reviewReports: true });
    await b.admin.listReviews(undefined, 0, true);
    await b.admin.keepReview('r1');
    await b.admin.removeReviewReply('r1');
    await b.admin.setReviewerBlocked('r1', true);
    await b.admin.setReviewerBlocked('r1', false);
    expect(f.rpc.mock.calls).toEqual([
      ['admin_reviews', { p_limit: 50, p_offset: 0, p_reported: true }],
      ['admin_keep_review', { p_review_id: 'r1' }],
      ['admin_remove_reply', { p_review_id: 'r1' }],
      ['admin_set_reviewer_blocked', { p_review_id: 'r1', p_blocked: true }],
      ['admin_set_reviewer_blocked', { p_review_id: 'r1', p_blocked: false }],
    ]);
  });

  test('the database\'s refusals come out as app errors', async () => {
    for (const code of ['bad_words', 'too_many_reports', 'forbidden', 'not_found', 'invalid'] as const) {
      const f = fake(() => ({ data: null, error: { message: `APP:${code}`, code: 'P0001' } }));
      const b = createSupabaseBackend('http://x', 'k', f.client, { reviewReports: true });
      await expect(b.reportReview('r', 'other')).rejects.toMatchObject({ code });
      await expect(b.deleteMyReview('r')).rejects.toMatchObject({ code });
      await expect(b.admin.keepReview('r')).rejects.toMatchObject({ code });
    }
  });
});

test('review rows: my review maps its dates; an admin row reads as no reports before 0067', () => {
  expect(toMyReview({ review_id: 'r', rating: 3, body: '', created_at: '2026-11-20T10:00:00+00:00', reply: 'شكرًا', replied_at: '2026-11-21T10:00:00+00:00', hidden: true }))
    .toEqual({ id: 'r', rating: 3, body: '', createdAt: '2026-11-20T10:00:00.000Z', reply: 'شكرًا', repliedAt: '2026-11-21T10:00:00.000Z', hidden: true });
  const row = { review_id: 'r', business_id: 'b', business_name_ar: 'م', business_name_en: '', rating: 4, body: '', author: 'س',
    created_at: '2026-11-20T10:00:00+00:00', reply: null, hidden: false };
  expect(toAdminReview(row)).toMatchObject({ reports: 0, reasons: [], authorBlocked: false });
  expect(toAdminReview({ ...row, reports: 2, reasons: ['offensive', 'other', 'spam'], author_blocked: true }))
    .toMatchObject({ reports: 2, reasons: ['offensive', 'other'], authorBlocked: true });
});

test('the admin backend built without the flag refuses the new tools', async () => {
  const f = fake(none);
  const admin = createSupabaseAdminBackend(f.client, async () => 'u');
  await expect(admin.keepReview('r')).rejects.toMatchObject({ code: 'unavailable' });
  expect(f.rpc).not.toHaveBeenCalled();
});
