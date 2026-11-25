import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
let now = new Date('2026-11-22T06:00:00Z');
const make = () => createDemoBackend({ now: () => now, storage: memoryStorage() });

test('sample reviews show on a business with a summary; hidden ones do not count', async () => {
  const b = make();
  const reviews = await b.businessReviews(SEED.ids.barber);
  expect(reviews.length).toBeGreaterThan(0);
  expect(reviews[0]).toEqual(expect.objectContaining({ author: expect.any(String), rating: expect.any(Number), serviceNameAr: expect.any(String) }));
  const before = (await b.reviewSummaries([SEED.ids.barber]))[SEED.ids.barber];
  expect(before.reviews).toBe(reviews.length);
  await b.verifyCode('+966500000101', '123456');
  await b.admin.setReviewHidden(reviews[0].id, true);
  expect((await b.reviewSummaries([SEED.ids.barber]))[SEED.ids.barber].reviews).toBe(reviews.length - 1);
  expect((await b.admin.listReviews(true)).map((r) => r.id)).toContain(reviews[0].id);
});

test('a past visit can be reviewed once; the review then shows with the first name', async () => {
  now = new Date('2026-11-22T06:00:00Z');
  const b = make();
  await b.verifyCode('+966500000101', '123456');
  await b.updateProfile({ fullName: 'سارة العتيبي', gender: 'male', consentedAt: now.toISOString() });
  const id = await b.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T13:00:00.000Z' });
  expect(await b.reviewableBookings()).not.toContain(id);
  now = new Date('2026-11-23T06:00:00Z'); // the visit is over
  expect(await b.reviewableBookings()).toContain(id);
  await expect(b.submitReview(id, 6, '')).rejects.toMatchObject({ code: 'invalid' });
  await b.submitReview(id, 5, 'ممتاز');
  await expect(b.submitReview(id, 4, '')).rejects.toMatchObject({ code: 'already_reviewed' });
  expect((await b.businessReviews(SEED.ids.barber))[0]).toEqual(expect.objectContaining({ author: 'سارة', rating: 5, body: 'ممتاز' }));
});

test('a past visit at a business that is not approved cannot be reviewed; reinstated, it can (Plan 28)', async () => {
  now = new Date('2026-11-22T06:00:00Z');
  const b = make();
  await b.verifyCode('+966500000101', '123456');
  await b.updateProfile({ fullName: 'سارة العتيبي', gender: 'male', consentedAt: now.toISOString() });
  const id = await b.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T13:00:00.000Z' });
  now = new Date('2026-11-23T06:00:00Z'); // the visit is over
  await b.admin.setBusinessStatus(SEED.ids.barber, 'suspended', 'مراجعة');
  expect(await b.reviewableBookings()).not.toContain(id);
  await expect(b.submitReview(id, 5, 'ممتاز')).rejects.toMatchObject({ code: 'not_reviewable' });
  await b.admin.setBusinessStatus(SEED.ids.barber, 'approved');
  expect(await b.reviewableBookings()).toContain(id);
  await b.submitReview(id, 5, 'ممتاز');
});

test('a reviewed visit at a business that is not approved answers not_reviewable, as the server does (Plan 29)', async () => {
  now = new Date('2026-11-22T06:00:00Z');
  const b = make();
  await b.verifyCode('+966500000101', '123456');
  await b.updateProfile({ fullName: 'سارة العتيبي', gender: 'male', consentedAt: now.toISOString() });
  const id = await b.createBooking({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T13:00:00.000Z' });
  now = new Date('2026-11-23T06:00:00Z'); // the visit is over
  await b.submitReview(id, 5, 'ممتاز');
  await b.admin.setBusinessStatus(SEED.ids.barber, 'suspended', 'مراجعة');
  await expect(b.submitReview(id, 4, '')).rejects.toMatchObject({ code: 'not_reviewable' });
  // The checks of the input still come first.
  await expect(b.submitReview(id, 0, '')).rejects.toMatchObject({ code: 'invalid' });
  await expect(b.submitReview(id, 4, 'x'.repeat(501))).rejects.toMatchObject({ code: 'too_long' });
  await b.admin.setBusinessStatus(SEED.ids.barber, 'approved');
  await expect(b.submitReview(id, 4, '')).rejects.toMatchObject({ code: 'already_reviewed' });
});
