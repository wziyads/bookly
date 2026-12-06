import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 55: reporting reviews, a say over one's own, the filter and the admins' decisions in demo mode, with the database's
// rules and error codes (0067). The sample data has four reviews and one open report (on the second).
let now = new Date('2026-11-22T06:00:00Z');
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function setup(admin = true, storage = memoryStorage()) {
  const b = createDemoBackend({ now: () => now, storage, admin });
  await b.verifyCode('+966500000101', '123456');
  await b.updateProfile({ fullName: 'سارة العتيبي', gender: 'male', consentedAt: now.toISOString() });
  return { b, storage };
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
};
/** A finished visit of the customer, and their review of it. */
async function reviewed(b: ReturnType<typeof createDemoBackend>, body = 'ممتاز') {
  now = new Date('2026-11-22T06:00:00Z');
  const bookingId = await b.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T13:00:00.000Z' });
  now = new Date('2026-11-23T06:00:00Z');
  await b.submitReview(bookingId, 5, body);
  const mine = (await b.myReview(bookingId))!;
  return { bookingId, id: mine.id };
}
const samples = async (b: ReturnType<typeof createDemoBackend>) => (await b.businessReviews(SEED.ids.barber));

test('the gate is on in the demo', async () => {
  expect(createDemoBackend({ now: () => now, storage: memoryStorage() }).capabilities.reviewReports).toBe(true);
});

test('reporting: needs sign-in; the reason, the review and its visibility are checked; twice does nothing', async () => {
  const signedOut = createDemoBackend({ now: () => now, storage: memoryStorage() });
  expect(await code(signedOut.reportReview('x', 'other'))).toBe('auth_required');
  const { b } = await setup();
  const [first, second] = await samples(b);
  expect(await code(b.reportReview(first.id, 'spam' as never))).toBe('invalid');
  expect(await code(b.reportReview('00000000-0000-4000-8000-000000000999', 'other'))).toBe('not_found');
  expect(await code(b.reportReview(first.id, 'false_info'))).toBe('resolved');
  expect(await code(b.reportReview(first.id, 'other'))).toBe('resolved');
  const list = await b.admin.listReviews(undefined, 0, true);
  expect(list.find((r) => r.id === first.id)).toMatchObject({ reports: 1, reasons: ['false_info'] }); // the first reason stays
  expect(list.find((r) => r.id === second.id)).toMatchObject({ reports: 1, reasons: ['offensive'] }); // the sample report
  await b.admin.setReviewHidden(first.id, true);
  expect(await code(b.reportReview(first.id, 'other'))).toBe('not_found'); // hidden: gone for a customer, even one who reported it
});

test('the author cannot report their own review, but can once the business has replied', async () => {
  const { b, storage } = await setup();
  const { id } = await reviewed(b);
  expect(await code(b.reportReview(id, 'other'))).toBe('forbidden');
  const st = JSON.parse((await storage.getItem('demo-state'))!);
  const stored = st.reviews.find((r: { id: string }) => r.id === id);
  stored.reply = 'رد جارح';
  stored.repliedAt = now.toISOString();
  await storage.setItem('demo-state', JSON.stringify(st));
  const again = createDemoBackend({ now: () => now, storage, admin: true });
  expect(await code(again.reportReview(id, 'offensive'))).toBe('resolved');
  expect((await again.admin.listReviews(undefined, 0, true)).map((r) => r.id)).toContain(id);
});

test('a reply the admins removed cannot be written again', async () => {
  const { b } = await setup();
  const businessId = await b.biz.registerBusiness({ nameAr: 'صالون', nameEn: '', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men', crNumber: '1010123456', district: '', address: '', phone: '' });
  const [one, two] = await b.biz.reviews(businessId);
  await b.biz.replyToReview(one.id, 'رد جارح');
  await b.admin.removeReviewReply(one.id);
  expect(await code(b.biz.replyToReview(one.id, 'رد آخر'))).toBe('reply_locked');
  expect((await b.biz.reviews(businessId)).find((r) => r.id === one.id)!.reply).toBeNull();
  expect(await code(b.biz.replyToReview(two.id, 'شكرًا لك'))).toBe('resolved');
});

test('the owner and staff of a business report its reviews, hidden ones too', async () => {
  const { b } = await setup();
  const businessId = await b.biz.registerBusiness({ nameAr: 'صالون', nameEn: '', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men', crNumber: '1010123456', district: '', address: '', phone: '' });
  const [own] = await b.biz.reviews(businessId);
  await b.admin.setReviewHidden(own.id, true);
  expect(await code(b.reportReview(own.id, 'private_info'))).toBe('resolved');
});

test('more than 20 reports in 24 hours: too_many_reports', async () => {
  const storage = memoryStorage();
  const { b } = await setup(true, storage);
  const userId = (await b.getSession())!.userId;
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.reviewReports = Array.from({ length: 20 }, (_, i) => ({ reviewId: `gone-${i}`, reporterId: userId, reason: 'other', createdAt: now.toISOString(), handledAt: null }));
  await storage.setItem('demo-state', JSON.stringify(raw));
  const fresh = createDemoBackend({ now: () => now, storage });
  const [first] = await samples(fresh);
  expect(await code(fresh.reportReview(first.id, 'other'))).toBe('too_many_reports');
  now = new Date(now.getTime() + 25 * 3_600_000);
  expect(await code(fresh.reportReview(first.id, 'other'))).toBe('resolved');
  now = new Date('2026-11-22T06:00:00Z');
});

test('the admin: reported list, keep, hide, remove the reply, block and unblock', async () => {
  const { b } = await setup();
  const [first, second] = await samples(b);
  expect((await b.admin.listReviews(undefined, 0, true)).map((r) => r.id)).toEqual([second.id]);
  expect((await b.admin.listReviews()).length).toBeGreaterThan(1); // the all tab is the whole list
  expect((await b.admin.listReviews())[0]).toMatchObject({ reports: expect.any(Number), reasons: expect.any(Array), authorBlocked: false });
  await b.admin.keepReview(second.id);
  expect(await b.admin.listReviews(undefined, 0, true)).toEqual([]);
  expect((await b.businessReviews(SEED.ids.barber)).some((r) => r.id === second.id)).toBe(true); // keeping changes nothing else

  await b.reportReview(first.id, 'offensive'); // a review with a reply
  expect(first.reply).toBeTruthy();
  await b.admin.removeReviewReply(first.id);
  const after = (await b.businessReviews(SEED.ids.barber)).find((r) => r.id === first.id)!;
  expect(after).toMatchObject({ reply: null, repliedAt: null, rating: first.rating, body: first.body });
  expect(await b.admin.listReviews(undefined, 0, true)).toEqual([]);

  await b.reportReview(first.id, 'other');
  const hiddenBefore = (await b.admin.listReviews(true)).length;
  await b.admin.setReviewerBlocked(first.id, true);
  expect((await b.admin.listReviews(undefined, 0, true))).toEqual([]);
  expect((await b.admin.listReviews(true)).length).toBeGreaterThan(hiddenBefore);
  expect((await b.admin.listReviews()).find((r) => r.id === first.id)).toMatchObject({ hidden: true, authorBlocked: true });
  await b.admin.setReviewerBlocked(first.id, false);
  expect((await b.admin.listReviews()).find((r) => r.id === first.id)).toMatchObject({ hidden: true, authorBlocked: false }); // shows nothing by itself

  expect(await code(b.admin.keepReview('nope'))).toBe('not_found');
  expect(await code(b.admin.removeReviewReply('nope'))).toBe('not_found');
  expect(await code(b.admin.setReviewerBlocked('nope', true))).toBe('not_found');
  expect(await code(b.admin.setReviewerBlocked(first.id, null as never))).toBe('invalid');
});

test('a customer who is not an admin is refused every admin tool', async () => {
  const { b } = await setup(false);
  const [first] = await samples(b);
  expect(await code(b.admin.keepReview(first.id))).toBe('forbidden');
  expect(await code(b.admin.removeReviewReply(first.id))).toBe('forbidden');
  expect(await code(b.admin.setReviewerBlocked(first.id, true))).toBe('forbidden');
  expect(await code(b.admin.listReviews(undefined, 0, true))).toBe('forbidden');
});

test('one\'s own review: read, deleted with its reply, written again; someone else\'s is not found; a hidden one stays', async () => {
  const { b } = await setup();
  const { bookingId, id } = await reviewed(b);
  expect(await b.myReview(bookingId)).toMatchObject({ id, rating: 5, body: 'ممتاز', reply: null, hidden: false });
  const sample = (await samples(b)).find((r) => r.id !== id)!;
  expect(await code(b.deleteMyReview(sample.id))).toBe('not_found');
  expect(await code(b.deleteMyReview('nope'))).toBe('not_found');
  await b.deleteMyReview(id);
  expect(await b.myReview(bookingId)).toBeNull();
  expect((await b.businessReviews(SEED.ids.barber)).some((r) => r.id === id)).toBe(false);
  expect(await b.reviewableBookings()).toContain(bookingId); // the visit can be rated again within the 30 days
  await b.submitReview(bookingId, 4, 'أفضل الآن');
  const again = (await b.myReview(bookingId))!;
  expect(again.id).not.toBe(id);
  await b.admin.setReviewHidden(again.id, true);
  expect(await b.myReview(bookingId)).toMatchObject({ hidden: true });
  expect(await code(b.deleteMyReview(again.id))).toBe('forbidden');
  expect(await code(b.submitReview(bookingId, 5, 'جديد'))).toBe('already_reviewed'); // no way round the admin's decision
  expect(await b.myReview('not-a-booking')).toBeNull();
});

test('a blocked author has nothing to review and cannot submit', async () => {
  const { b } = await setup();
  const { id } = await reviewed(b);
  now = new Date('2026-11-22T06:00:00Z');
  const second = await b.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T14:00:00.000Z' });
  now = new Date('2026-11-23T06:00:00Z');
  expect(await b.reviewableBookings()).toContain(second);
  await b.admin.setReviewerBlocked(id, true);
  expect(await b.reviewableBookings()).toEqual([]);
  expect(await code(b.submitReview(second, 5, 'جيد'))).toBe('not_reviewable');
  expect(await code(b.deleteMyReview(id))).toBe('forbidden');
  await b.admin.setReviewerBlocked(id, false);
  expect(await b.reviewableBookings()).toContain(second);
});

test('a review or a reply with a bad word is refused with bad_words and saved nowhere', async () => {
  const { b } = await setup();
  now = new Date('2026-11-22T06:00:00Z');
  const bookingId = await b.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T13:00:00.000Z' });
  now = new Date('2026-11-23T06:00:00Z');
  expect(await code(b.submitReview(bookingId, 1, 'الموظف يا منيوك'))).toBe('bad_words');
  expect(await code(b.submitReview(bookingId, 0, 'منيوك'))).toBe('invalid'); // the checks keep their order
  expect(await b.myReview(bookingId)).toBeNull();
  expect(await b.reviewableBookings()).toContain(bookingId);
  expect(await code(b.submitReview(bookingId, 5, 'كلب صغير وحمار، والمكان وسخ'))).toBe('resolved'); // ordinary words pass

  const businessId = await b.biz.registerBusiness({ nameAr: 'صالون', nameEn: '', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men', crNumber: '1010123456', district: '', address: '', phone: '' });
  const [own] = await b.biz.reviews(businessId);
  expect(await code(b.biz.replyToReview(own.id, 'you are a motherfucker'))).toBe('bad_words');
  expect((await b.biz.reviews(businessId)).find((r) => r.id === own.id)?.reply).toBeNull();
  expect(await code(b.biz.replyToReview(own.id, 'شكرًا لك'))).toBe('resolved');
});

test('deleting the account of a reporter leaves the report without them; a blocked person\'s block goes', async () => {
  const storage = memoryStorage();
  const { b } = await setup(true, storage);
  const [first] = await samples(b);
  await b.reportReview(first.id, 'offensive');
  const { id } = await reviewed(b);
  await b.admin.setReviewerBlocked(id, true);
  await b.deleteAccount();
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  expect(raw.reviewReports.find((q: { reviewId: string }) => q.reviewId === first.id)).toMatchObject({ reporterId: null, handledAt: null });
  expect(raw.reviewBlocks).toEqual([]);
  expect(raw.reviews.some((r: { id: string }) => r.id === id)).toBe(false);
});
