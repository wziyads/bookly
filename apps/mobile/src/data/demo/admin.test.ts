import { adminContract } from '../admin.contract';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z');
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function signedIn(admin = true) {
  const backend = createDemoBackend({ now: () => NOW, storage: memoryStorage(), admin });
  await backend.verifyCode('+966500000101', '123456');
  return backend;
}

adminContract('demo', async () => ({ backend: await signedIn(), nonAdmin: () => signedIn(false) }), { reviewReports: true, businessReports: true });

test('the demo user is an admin unless told otherwise', async () => {
  expect((await (await signedIn()).getProfile()).isAdmin).toBe(true);
  expect((await (await signedIn(false)).getProfile()).isAdmin).toBe(false);
});

test('the pending sample is first and can be approved', async () => {
  const b = await signedIn();
  const [first] = await b.admin.listBusinesses();
  expect(first).toEqual(expect.objectContaining({ nameAr: 'صالون الريادة', status: 'pending', ownerName: 'عبدالله القحطاني', ownerPhone: '+966500000150' }));
  await b.admin.setBusinessStatus(first.id, 'approved');
  expect((await b.admin.listBusinesses('approved')).some((x) => x.id === first.id)).toBe(true);
});

test('a suspended seed business is not found by customers', async () => {
  const b = await signedIn();
  await b.admin.setBusinessStatus(SEED.ids.spa, 'suspended', 'مراجعة');
  await expect(b.getBusiness(SEED.ids.spa)).rejects.toMatchObject({ code: 'not_found' });
});

test('approval of details changed since the admin saw them is refused, and the status stays (Plan 28)', async () => {
  const b = await signedIn();
  const id = await b.biz.registerBusiness({
    nameAr: 'صالون التجربة', nameEn: '', categorySlug: 'barber', cityId: SEED.ids.buraydah, serves: 'men', crNumber: '1010123499', district: '', address: '', phone: '',
  });
  // Demo sign-ups start approved: turned down and sent back, it waits for review again.
  await b.admin.setBusinessStatus(id, 'rejected', 'ناقص');
  await b.biz.resubmit(id);
  const shown = (await b.admin.listBusinesses()).find((x) => x.id === id)!;
  const seen = { nameAr: shown.nameAr, crNumber: shown.crNumber, vetLicence: shown.vetLicence ?? '' };
  const status = async () => (await b.admin.listBusinesses()).find((x) => x.id === id)?.status;

  await b.biz.updateSettings(id, { nameAr: 'صالون التجربة الجديد' }); // the owner edits while the admin reads
  await expect(b.admin.setBusinessStatus(id, 'approved', undefined, seen)).rejects.toMatchObject({ code: 'details_changed' });
  expect(await status()).toBe('pending');
  const fresh = { ...seen, nameAr: 'صالون التجربة الجديد' };
  await expect(b.admin.setBusinessStatus(id, 'approved', undefined, { ...fresh, crNumber: '1010123400' })).rejects.toMatchObject({ code: 'details_changed' });
  await expect(b.admin.setBusinessStatus(id, 'approved', undefined, { ...fresh, vetLicence: 'VET-1' })).rejects.toMatchObject({ code: 'details_changed' });
  expect(await status()).toBe('pending');

  // A rejection is about the business, not one version of it: stale details do not stop it.
  await b.admin.setBusinessStatus(id, 'rejected', 'ناقص', seen);
  expect(await status()).toBe('rejected');
  await b.admin.setBusinessStatus(id, 'approved', undefined, fresh);
  expect(await status()).toBe('approved');
});

test('a pet clinic shown without a licence ("") is not the clinic with one (Plan 28)', async () => {
  const b = await signedIn();
  await b.admin.setBusinessStatus(SEED.ids.petClinic, 'suspended', 'مراجعة');
  const shown = (await b.admin.listBusinesses()).find((x) => x.id === SEED.ids.petClinic)!;
  const seen = { nameAr: shown.nameAr, crNumber: shown.crNumber, vetLicence: '' };
  await expect(b.admin.setBusinessStatus(SEED.ids.petClinic, 'approved', undefined, seen)).rejects.toMatchObject({ code: 'details_changed' });
  expect((await b.admin.listBusinesses('suspended')).some((x) => x.id === SEED.ids.petClinic)).toBe(true);
  await b.admin.setBusinessStatus(SEED.ids.petClinic, 'approved', undefined, { ...seen, vetLicence: 'VET-2025/041' });
  expect((await b.admin.listBusinesses('approved')).some((x) => x.id === SEED.ids.petClinic)).toBe(true);
});

test('a moved period is kept and marked adjusted; an added city is listed for customers', async () => {
  const b = await signedIn();
  const ramadan = (await b.admin.listPeriods()).find((p) => p.kind === 'ramadan')!;
  const minus1 = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  await b.admin.setPeriod(ramadan.id, minus1(ramadan.startsOn), minus1(ramadan.endsOn));
  expect((await b.admin.listPeriods()).find((p) => p.id === ramadan.id)).toEqual(expect.objectContaining({ startsOn: minus1(ramadan.startsOn), adjusted: true }));
  const id = await b.admin.saveCity({ slug: 'al-bukayriyah', nameAr: 'البكيرية', nameEn: 'Al Bukayriyah', lat: 26.14, lng: 43.66 });
  expect((await b.listCities()).find((c) => c.id === id)?.nameAr).toBe('البكيرية');
  await expect(b.admin.saveCity({ slug: 'buraydah', nameAr: 'ب', nameEn: 'B', lat: 26.3, lng: 43.9 })).rejects.toMatchObject({ code: 'duplicate' });
});

test('signed out, admin calls need sign-in', async () => {
  const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
  await expect(b.admin.listBusinesses()).rejects.toMatchObject({ code: 'auth_required' });
});

test('the list carries a venue\'s type (null elsewhere), as admin_businesses does (Plan 17)', async () => {
  const rows = await (await signedIn()).admin.listBusinesses();
  expect(rows.find((r) => r.id === SEED.ids.venue)?.venueType).toBe('hall');
  expect(rows.find((r) => r.id === SEED.ids.barber)?.venueType).toBeNull();
});

test("a registered venue's upcoming count includes its venue bookings (Plan 17)", async () => {
  const b = await signedIn();
  const id = await b.biz.registerBusiness({
    nameAr: 'قاعة التجربة', nameEn: '', categorySlug: 'venue', cityId: SEED.ids.buraydah, serves: 'both', crNumber: '1010123499', district: '', address: '', phone: '',
  });
  const row = (await b.admin.listBusinesses()).find((r) => r.id === id);
  // tomorrow evening and Thursday's full day, and tomorrow's site visit (Plan 19: a visit is a booking, as admin_businesses counts it)
  expect(row).toMatchObject({ venueType: 'hall', upcoming: 3 });
});
