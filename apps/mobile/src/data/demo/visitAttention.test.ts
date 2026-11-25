import { riyadhDay } from '@/lib/dates';

import { createDemoBackend } from './demoBackend';

// Plan 27 (0051): a site visit at a demo venue comes back with conflict = true while a venue booking or a whole-venue closure
// overlaps it, as the database does.
const NOW = '2026-11-22T06:00:00Z'; // Sunday 9 am in Riyadh
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};

async function venue() {
  const storage = memoryStorage();
  const backend = createDemoBackend({ now: () => new Date(NOW), storage });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
  const businessId = await backend.biz.registerBusiness({ nameAr: 'قاعة', nameEn: 'Hall', categorySlug: 'venue', cityId: '', serves: 'both',
    crNumber: '1010123456', district: 'الصفراء', address: '', phone: '' });
  const range = ['2026-11-22T00:00:00+03:00', '2026-12-22T00:00:00+03:00'].map((d) => new Date(d).toISOString());
  const visits = async () => (await backend.biz.bookings(businessId, range[0], range[1])).filter((b) => b.siteVisit && Date.parse(b.start) > Date.parse(NOW));
  return { backend, businessId, storage, visits };
}

test('a visit with nothing over it is not flagged', async () => {
  const { visits } = await venue();
  const [visit] = await visits();
  expect(visit.conflict).toBe(false);
});

test('a whole-venue closure over the visit day flags it', async () => {
  const { backend, businessId, visits } = await venue();
  const [visit] = await visits();
  const day = riyadhDay(new Date(visit.start));
  await backend.biz.saveVenueOverride(businessId, { startsOn: day, endsOn: day, sessionId: null, sectionId: null, closed: true, price: null });
  expect((await visits()).find((b) => b.id === visit.id)!.conflict).toBe(true);
});

test('a price override does not flag it', async () => {
  const { backend, businessId, visits } = await venue();
  const [visit] = await visits();
  const day = riyadhDay(new Date(visit.start));
  await backend.biz.saveVenueOverride(businessId, { startsOn: day, endsOn: day, sessionId: null, sectionId: null, closed: false, price: 9000 });
  expect((await visits()).find((b) => b.id === visit.id)!.conflict).toBe(false);
});

test('a venue booking made over the visit afterwards flags it; a cancelled one does not', async () => {
  const { backend, businessId, storage, visits } = await venue();
  const [visit] = await visits();
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  const evening = raw.biz.venueBookings.find((b: { businessId: string }) => b.businessId === businessId);
  raw.biz.venueBookings.push({ ...evening, id: 'late', start: visit.start, end: visit.end, status: 'confirmed' });
  await storage.setItem('demo-state', JSON.stringify(raw));
  const flagged = createDemoBackend({ now: () => new Date(NOW), storage });
  const range = ['2026-11-22T00:00:00+03:00', '2026-12-22T00:00:00+03:00'].map((d) => new Date(d).toISOString());
  const find = async (b: typeof flagged) => (await b.biz.bookings(businessId, range[0], range[1])).find((x) => x.id === visit.id)!;
  expect((await find(flagged)).conflict).toBe(true);
  raw.biz.venueBookings.find((b: { id: string }) => b.id === 'late').status = 'cancelled_by_business';
  await storage.setItem('demo-state', JSON.stringify(raw));
  expect((await find(createDemoBackend({ now: () => new Date(NOW), storage }))).conflict).toBe(false);
  void backend;
});
