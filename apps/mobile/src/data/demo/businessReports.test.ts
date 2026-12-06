import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 56: reporting a business and the admins' decision in demo mode, with the database's rules and error codes (0068).
// The sample data has one open report, on the spa (the barber is the business most tests use).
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
const input = { nameAr: 'صالون', nameEn: '', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men' as const, crNumber: '1010123456', district: '', address: '', phone: '' };

test('the gate is on in the demo', async () => {
  expect(createDemoBackend({ now: () => now, storage: memoryStorage() }).capabilities.businessReports).toBe(true);
});

test('the sample: one open report on the spa, listed with its reason and no reporter', async () => {
  const { b } = await setup();
  expect(await b.admin.listBusinessReports()).toEqual([{ businessId: SEED.ids.spa, nameAr: expect.any(String), nameEn: expect.any(String), reports: 1, reasons: ['photos'] }]);
});

test('reporting: needs sign-in; the reason and the business are checked; twice while open does nothing', async () => {
  const signedOut = createDemoBackend({ now: () => now, storage: memoryStorage() });
  expect(await code(signedOut.reportBusiness(SEED.ids.barber, 'other'))).toBe('auth_required');
  const { b } = await setup();
  expect(await code(b.reportBusiness(SEED.ids.barber, 'spam' as never))).toBe('invalid');
  expect(await code(b.reportBusiness(SEED.ids.barber, 'private_info' as never))).toBe('invalid');
  expect(await code(b.reportBusiness('00000000-0000-4000-8000-000000000999', 'other'))).toBe('not_found');
  expect(await code(b.reportBusiness(SEED.ids.barber, 'false_info'))).toBe('resolved');
  expect(await code(b.reportBusiness(SEED.ids.barber, 'other'))).toBe('resolved');
  const list = await b.admin.listBusinessReports();
  expect(list.map((r) => r.businessId)).toEqual([SEED.ids.spa, SEED.ids.barber]); // the oldest open report first
  expect(list[1]).toMatchObject({ reports: 1, reasons: ['false_info'] }); // the first reason stays
});

test('after the report was handled, the same person may report again', async () => {
  const { b } = await setup();
  await b.reportBusiness(SEED.ids.barber, 'photos');
  await b.admin.keepBusiness(SEED.ids.barber);
  expect((await b.admin.listBusinessReports()).map((r) => r.businessId)).toEqual([SEED.ids.spa]);
  await b.reportBusiness(SEED.ids.barber, 'offensive');
  expect((await b.admin.listBusinessReports()).find((r) => r.businessId === SEED.ids.barber)).toMatchObject({ reports: 1, reasons: ['offensive'] });
});

test('a business that is not approved is not found; reinstated, it is again', async () => {
  const { b } = await setup();
  await b.admin.setBusinessStatus(SEED.ids.barber, 'suspended', 'فحص');
  expect(await code(b.reportBusiness(SEED.ids.barber, 'other'))).toBe('not_found');
  await b.admin.setBusinessStatus(SEED.ids.barber, 'approved');
  expect(await code(b.reportBusiness(SEED.ids.barber, 'other'))).toBe('resolved');
});

test('the owner of a business cannot report it', async () => {
  const { b } = await setup();
  const id = await b.biz.registerBusiness(input);
  expect(await code(b.reportBusiness(id, 'other'))).toBe('forbidden'); // the demo approves a registration at once
  await b.admin.setBusinessStatus(id, 'suspended', 'فحص');
  expect(await code(b.reportBusiness(id, 'other'))).toBe('not_found');
  await b.admin.setBusinessStatus(id, 'approved');
  expect(await code(b.reportBusiness(id, 'other'))).toBe('forbidden');
  expect((await b.admin.listBusinessReports()).some((r) => r.businessId === id)).toBe(false);
});

test('more than 20 reports in 24 hours: too_many_reports; a day later it passes', async () => {
  const storage = memoryStorage();
  const { b } = await setup(true, storage);
  const userId = (await b.getSession())!.userId;
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.businessReports = Array.from({ length: 20 }, (_, i) => ({ businessId: `gone-${i}`, reporterId: userId, reason: 'other', createdAt: now.toISOString(), handledAt: i < 5 ? now.toISOString() : null }));
  await storage.setItem('demo-state', JSON.stringify(raw));
  const fresh = createDemoBackend({ now: () => now, storage });
  expect(await code(fresh.reportBusiness(SEED.ids.barber, 'other'))).toBe('too_many_reports'); // handled ones count
  now = new Date(now.getTime() + 25 * 3_600_000);
  expect(await code(fresh.reportBusiness(SEED.ids.barber, 'other'))).toBe('resolved');
  now = new Date('2026-11-22T06:00:00Z');
});

test('the admin: keep changes nothing else; any status decision answers the reports; a business that is not there is not_found', async () => {
  const { b } = await setup();
  await b.reportBusiness(SEED.ids.barber, 'photos');
  await b.admin.keepBusiness(SEED.ids.barber);
  expect((await b.admin.listBusinesses('approved')).some((x) => x.id === SEED.ids.barber)).toBe(true);
  expect((await b.admin.listBusinessReports()).map((r) => r.businessId)).toEqual([SEED.ids.spa]);
  await b.admin.setBusinessStatus(SEED.ids.spa, 'suspended', 'صور');
  expect(await b.admin.listBusinessReports()).toEqual([]);
  await b.admin.setBusinessStatus(SEED.ids.spa, 'approved');
  expect(await b.admin.listBusinessReports()).toEqual([]); // a reinstated business starts clean
  expect(await code(b.admin.keepBusiness('nope'))).toBe('not_found');
});

test('a business that is no longer approved is not listed, and a customer who is not an admin is refused', async () => {
  const { b } = await setup();
  await b.admin.setBusinessStatus(SEED.ids.spa, 'suspended', 'صور');
  expect(await b.admin.listBusinessReports()).toEqual([]);
  const { b: customer } = await setup(false);
  expect(await code(customer.admin.keepBusiness(SEED.ids.spa))).toBe('forbidden');
  expect(await code(customer.admin.listBusinessReports())).toBe('forbidden');
});

test('an account that reported goes; the report stays open without the reporter', async () => {
  const { b, storage } = await setup();
  await b.reportBusiness(SEED.ids.barber, 'other');
  await b.deleteAccount();
  const again = await setup(true, storage);
  expect((await again.b.admin.listBusinessReports()).map((r) => r.businessId)).toEqual([SEED.ids.spa, SEED.ids.barber]);
});
