import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z');
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const signedIn = async () => {
  const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
  await b.verifyCode('+966500000101', '123456');
  await b.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: NOW.toISOString() });
  return b;
};

test('signed out, there is no account to delete', async () => {
  const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
  await expect(b.deleteAccount()).rejects.toMatchObject({ code: 'auth_required' });
});

test('the owner of a business cannot delete the account', async () => {
  const b = await signedIn();
  await b.biz.registerBusiness({ nameAr: 'صالون', nameEn: '', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men', crNumber: '1010123456', district: '', address: '', phone: '' });
  await expect(b.deleteAccount()).rejects.toMatchObject({ code: 'owns_business' });
  expect(await b.getSession()).not.toBeNull();
});

test('a customer is signed out and their data is gone', async () => {
  const b = await signedIn();
  await b.deleteAccount();
  expect(await b.getSession()).toBeNull();
  await expect(b.myBookings(true)).rejects.toMatchObject({ code: 'auth_required' });
  await b.verifyCode('+966500000101', '123456');
  expect((await b.getProfile()).fullName).toBe('');
});

test("deleting an account leaves other people's reviews", async () => {
  const b = await signedIn();
  await b.deleteAccount();
  expect((await b.businessReviews(SEED.ids.barber)).length).toBeGreaterThan(0);
});
