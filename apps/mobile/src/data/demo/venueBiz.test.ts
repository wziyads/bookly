import type { NewBusiness } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 17: a venue registered in demo business mode, configured by its owner and run with its bookings, as 0041 does.
const NOW = new Date('2026-11-22T06:00:00Z'); // a Sunday, 9 am in Riyadh
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const VENUE: NewBusiness = {
  nameAr: 'قاعة التجربة', nameEn: 'Trial Hall', categorySlug: 'venue', cityId: SEED.ids.buraydah, serves: 'both', crNumber: '1010123499',
  district: 'الخليج', address: '', phone: '',
};
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}
async function owner(input: NewBusiness = VENUE, now = NOW, storage = memoryStorage()) {
  const backend = createDemoBackend({ now: () => now, storage });
  await backend.verifyCode('+966512345678', '123456');
  await backend.updateProfile({ fullName: 'صاحب القاعة', gender: 'male', consentedAt: NOW.toISOString() });
  const businessId = await backend.biz.registerBusiness(input);
  return { backend, biz: backend.biz, businessId, storage };
}
const RANGE = ['2026-11-15T21:00:00.000Z', '2026-12-15T21:00:00.000Z'] as const;

test('a registered venue takes bookings a year ahead and comes with sections, sessions, prices, an Eid price, add-ons, terms and bookings', async () => {
  const { biz, businessId } = await owner();
  expect(await biz.getSettings(businessId)).toMatchObject({ categorySlug: 'venue', status: 'approved', maxDaysAhead: 365 });
  expect(await biz.listServices(businessId)).toEqual([]);
  const c = await biz.venueConfig(businessId);
  expect(c.sections.map((s) => [s.gender, s.capacity])).toEqual([['male', 300], ['female', 400]]);
  expect(c.sessions.map((s) => [s.nameAr, s.start, s.end, s.active])).toEqual([['يوم كامل', '08:00', '23:00', true], ['سهرة', '19:00', '01:00', true]]);
  expect(c.sessions[1].prices).toHaveLength(2);
  expect(c.overrides.map((o) => [o.label, o.closed])).toEqual([['عيد الأضحى', false], ['عيد الأضحى', true]]);
  expect(c.addons).toHaveLength(2);
  expect(c.terms).toMatchObject({ version: 1 });
  expect(c.venueType).toBe('hall');
  const all = await biz.venueBookings(businessId, ...RANGE, true);
  expect(all.map((b) => b.status).sort()).toEqual(['cancelled_by_customer', 'completed', 'confirmed', 'confirmed']);
  expect(await biz.venueBookings(businessId, ...RANGE)).toHaveLength(3);
});

test('type and amenities: venues only, known tags stored once and sorted', async () => {
  const { biz, businessId } = await owner();
  await biz.saveVenueDetails(businessId, { venueType: 'chalet', amenities: ['wifi', 'pool', 'wifi'] });
  expect(await biz.venueConfig(businessId)).toMatchObject({ venueType: 'chalet', amenities: ['pool', 'wifi'] });
  expect(await code(biz.saveVenueDetails(businessId, { venueType: 'tent' as never, amenities: [] }))).toBe('invalid');
  expect(await code(biz.saveVenueDetails(businessId, { venueType: null, amenities: ['helipad' as never] }))).toBe('invalid');
  await biz.saveVenueDetails(businessId, { venueType: null, amenities: [] });
  expect(await biz.venueConfig(businessId)).toMatchObject({ venueType: null, amenities: [] });
  const barber = await owner({ ...VENUE, categorySlug: 'barber', serves: 'men' });
  expect(await code(barber.biz.saveVenueDetails(barber.businessId, { venueType: 'hall', amenities: [] }))).toBe('invalid');
});

test('capacity per section: 1 to 5000 guests', async () => {
  const { biz, businessId } = await owner();
  const [men] = (await biz.venueConfig(businessId)).sections;
  for (const bad of [0, 5001, 2.5]) expect(await code(biz.saveVenueCapacity(men.id, bad))).toBe('invalid');
  expect(await code(biz.saveVenueCapacity('nope', 10))).toBe('not_found');
  await biz.saveVenueCapacity(men.id, 350);
  expect((await biz.venueConfig(businessId)).sections[0].capacity).toBe(350);
});

test('sessions: named, whole-minute times (the end may be the next day), deactivated not deleted, at most ten active', async () => {
  const { biz, businessId } = await owner();
  expect(await code(biz.saveVenueSession(businessId, { nameAr: ' ', nameEn: '', start: '12:00', end: '18:00' }))).toBe('name_required');
  expect(await code(biz.saveVenueSession(businessId, { nameAr: 'x'.repeat(41), nameEn: '', start: '12:00', end: '18:00' }))).toBe('too_long');
  expect(await code(biz.saveVenueSession(businessId, { nameAr: 'ظهرية', nameEn: '', start: '12:5', end: '18:00' }))).toBe('invalid');
  expect(await code(biz.saveVenueSession(businessId, { id: 'nope', nameAr: 'ظهرية', nameEn: '', start: '12:00', end: '18:00' }))).toBe('not_found');
  const id = await biz.saveVenueSession(businessId, { nameAr: ' ظهرية ', nameEn: 'Afternoon', start: '12:00', end: '18:00' });
  expect((await biz.venueConfig(businessId)).sessions.find((s) => s.id === id)).toMatchObject({ nameAr: 'ظهرية', prices: [], fromPrice: null, active: true });
  await biz.saveVenueSession(businessId, { id, nameAr: 'ظهرية', nameEn: 'Afternoon', start: '13:00', end: '02:00', active: false });
  expect((await biz.venueConfig(businessId)).sessions.find((s) => s.id === id)).toMatchObject({ start: '13:00', end: '02:00', active: false });
  for (let i = 0; i < 8; i++) await biz.saveVenueSession(businessId, { nameAr: `جلسة ${i}`, nameEn: '', start: '10:00', end: '11:00' });
  expect(await code(biz.saveVenueSession(businessId, { nameAr: 'الحادية عشرة', nameEn: '', start: '10:00', end: '11:00' }))).toBe('too_many');
  expect(await code(biz.saveVenueSession(businessId, { id, nameAr: 'ظهرية', nameEn: '', start: '13:00', end: '02:00', active: true }))).toBe('too_many');
});

test('prices per session and section: weekday and weekend, 0 to 1,000,000 with two decimals; both empty stops offering it', async () => {
  const { biz, businessId } = await owner();
  const c = await biz.venueConfig(businessId);
  const [men, women] = c.sections;
  const evening = c.sessions[1];
  await biz.saveVenuePrices(evening.id, men.id, 5500.5, 7500);
  expect((await biz.venueConfig(businessId)).sessions[1].prices).toContainEqual({ sectionId: men.id, weekday: 5500.5, weekend: 7500 });
  for (const [a, b] of [[-1, 10], [10, 1_000_001], [10.123, 10], [10, null]] as const) {
    expect(await code(biz.saveVenuePrices(evening.id, men.id, a, b))).toBe('invalid');
  }
  expect(await code(biz.saveVenuePrices('nope', men.id, 1, 1))).toBe('not_found');
  const otherId = await biz.registerBusiness({ ...VENUE, nameAr: 'قاعة أخرى', crNumber: '1010123498' });
  const otherSection = (await biz.venueConfig(otherId)).sections[0];
  expect(await code(biz.saveVenuePrices(evening.id, otherSection.id, 1, 1))).toBe('invalid');
  await biz.saveVenuePrices(evening.id, women.id, null, null);
  const after = (await biz.venueConfig(businessId)).sessions[1];
  expect(after.prices.map((p) => p.sectionId)).toEqual([men.id]);
  expect(after.fromPrice).toBe(5500.5);
});

test('dated prices: a price or closed, one session or all, one section or all; the same scope never overlaps', async () => {
  const { biz, businessId } = await owner();
  const c = await biz.venueConfig(businessId);
  const [men] = c.sections;
  const evening = c.sessions[1].id;
  const base = { startsOn: '2026-12-31', endsOn: '2027-01-02', sessionId: null, sectionId: null, closed: false, price: 20000, label: 'رأس السنة' };
  const id = await biz.saveVenueOverride(businessId, base);
  expect(await code(biz.saveVenueOverride(businessId, { ...base, startsOn: '2027-01-02', endsOn: '2027-01-05' }))).toBe('overlap');
  // Another scope may share the dates (the most specific one wins).
  await biz.saveVenueOverride(businessId, { ...base, sessionId: evening, sectionId: men.id, price: 25000 });
  expect(await code(biz.saveVenueOverride(businessId, { ...base, startsOn: '2027-02-01', endsOn: '2027-02-01', closed: true }))).toBe('invalid');
  expect(await code(biz.saveVenueOverride(businessId, { ...base, startsOn: '2027-02-01', endsOn: '2027-01-01' }))).toBe('invalid');
  expect(await code(biz.saveVenueOverride(businessId, { ...base, startsOn: '2027-02-01', endsOn: '2027-02-01', price: null }))).toBe('invalid');
  expect(await code(biz.saveVenueOverride(businessId, { ...base, startsOn: '2027-02-01', endsOn: '2027-02-01', label: 'x'.repeat(41) }))).toBe('too_long');
  await biz.saveVenueOverride(businessId, { ...base, id, endsOn: '2026-12-31', closed: true, price: null, label: 'صيانة' });
  expect((await biz.venueConfig(businessId)).overrides.find((o) => o.id === id)).toMatchObject({ endsOn: '2026-12-31', closed: true, price: null, label: 'صيانة' });
  await biz.deleteVenueOverride(id);
  expect((await biz.venueConfig(businessId)).overrides.some((o) => o.id === id)).toBe(false);
  expect(await code(biz.deleteVenueOverride(id))).toBe('not_found');
});

test('add-ons: per booking or per guest, 0 to 100,000; terms: a new version, the same text keeps it; bookings keep the version they accepted', async () => {
  const { biz, businessId } = await owner();
  expect(await code(biz.saveVenueAddon(businessId, { nameAr: '', nameEn: '', price: 1, perGuest: false }))).toBe('name_required');
  expect(await code(biz.saveVenueAddon(businessId, { nameAr: 'كوشة', nameEn: '', price: 100_001, perGuest: false }))).toBe('invalid');
  const id = await biz.saveVenueAddon(businessId, { nameAr: 'كوشة', nameEn: 'Stage decor', price: 3000, perGuest: false });
  await biz.saveVenueAddon(businessId, { id, nameAr: 'كوشة', nameEn: 'Stage decor', price: 3500, perGuest: false, active: false });
  expect((await biz.venueConfig(businessId)).addons.find((a) => a.id === id)).toMatchObject({ price: 3500, active: false });

  const v1 = (await biz.venueConfig(businessId)).terms!;
  expect(await code(biz.publishVenueTerms(businessId, ' \n '))).toBe('body_required');
  expect(await code(biz.publishVenueTerms(businessId, 'x'.repeat(5001)))).toBe('too_long');
  expect(await biz.publishVenueTerms(businessId, `\n${v1.body}  `)).toBe(v1.id);
  const v2 = await biz.publishVenueTerms(businessId, 'شروط جديدة: العربون غير مسترد.');
  expect((await biz.venueConfig(businessId)).terms).toMatchObject({ id: v2, version: 2, body: 'شروط جديدة: العربون غير مسترد.' });
  // RF5: changing the terms does not change accepted bookings.
  for (const b of await biz.venueBookings(businessId, ...RANGE, true)) expect(b.termsVersion).toBe(1);
});

test('bookings: the owner sees the name, number and notes; completed or no-show after the start, correctable; the owner cancels', async () => {
  const { biz, businessId } = await owner();
  const rows = await biz.venueBookings(businessId, ...RANGE, true);
  const tomorrow = rows.find((b) => b.day === '2026-11-23')!;
  const done = rows.find((b) => b.status === 'completed')!;
  expect(tomorrow).toMatchObject({ personName: 'سلمان العنزي', personFirstName: 'سلمان', personPhone: '+966500000302', guests: 450 });
  expect(tomorrow.notes).toContain('زفاف');
  expect(tomorrow.priceLines.filter((l) => l.type === 'section')).toHaveLength(2);
  expect(await code(biz.venueBookings(businessId, '2026-11-01T00:00:00Z', '2027-02-10T00:00:00Z'))).toBe('invalid');
  expect(await code(biz.setVenueBookingStatus(tomorrow.id, 'completed'))).toBe('too_early');
  expect(await code(biz.setVenueBookingStatus(done.id, 'cancelled_by_business'))).toBe('invalid_transition');
  await biz.setVenueBookingStatus(done.id, 'no_show');
  await biz.setVenueBookingStatus(done.id, 'completed');
  await biz.setVenueBookingStatus(tomorrow.id, 'cancelled_by_business');
  const after = await biz.venueBookings(businessId, ...RANGE, true);
  expect(after.find((b) => b.id === tomorrow.id)).toMatchObject({ status: 'cancelled_by_business', cancelledAt: NOW.toISOString() });
  expect(await code(biz.setVenueBookingStatus('nope', 'completed'))).toBe('not_found');
});

test('staff see the first name only, may complete or mark no-show, but may not cancel or change the venue', async () => {
  const { businessId, storage } = await owner();
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.businesses.find((b: { id: string }) => b.id === businessId).ownerId = '00000000-0000-4000-8000-0000000000aa';
  raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId)[0].profileId = '00000000-0000-4000-8000-f00000000001';
  await storage.setItem('demo-state', JSON.stringify(raw));
  const later = createDemoBackend({ now: () => new Date('2026-11-23T17:00:00Z'), storage }).biz; // the evening has begun
  const rows = await later.venueBookings(businessId, ...RANGE);
  const tonight = rows.find((b) => b.day === '2026-11-23')!;
  expect(tonight).toMatchObject({ personFirstName: 'سلمان', personName: null, personPhone: null, notes: null });
  expect(await code(later.setVenueBookingStatus(tonight.id, 'cancelled_by_business'))).toBe('forbidden');
  await later.setVenueBookingStatus(tonight.id, 'completed');
  expect(await code(later.saveVenueCapacity((await later.venueConfig(businessId)).sections[0].id, 10))).toBe('forbidden');
  expect(await code(later.publishVenueTerms(businessId, 'شروط'))).toBe('forbidden');
});

// Plan 18 (0042): bookings keep the session name they were booked under; the owner cannot cancel a booking that has ended.
test('a renamed session leaves the bookings made before their names; one saved without names falls back to the session', async () => {
  const { biz, businessId, storage } = await owner();
  const before = await biz.venueBookings(businessId, ...RANGE, true);
  const evening = (await biz.venueConfig(businessId)).sessions.find((s) => s.nameAr === 'سهرة')!;
  await biz.saveVenueSession(businessId, { id: evening.id, nameAr: 'سهرة الشتاء', nameEn: 'Winter evening', start: evening.start, end: evening.end, active: true });
  const after = await biz.venueBookings(businessId, ...RANGE, true);
  for (const b of after.filter((x) => x.sessionId === evening.id)) {
    expect([b.sessionNameAr, b.sessionNameEn]).toEqual(['سهرة', 'Evening']);
  }
  expect(after.length).toBe(before.length);
  // A demo saved before the names were kept: its bookings take the session's current name.
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  for (const k of raw.biz.venueBookings) { delete k.sessionNameAr; delete k.sessionNameEn; }
  await storage.setItem('demo-state', JSON.stringify(raw));
  const old = createDemoBackend({ now: () => NOW, storage });
  const named = (await old.biz.venueBookings(businessId, ...RANGE, true)).filter((x) => x.sessionId === evening.id);
  expect(named.length).toBeGreaterThan(0);
  for (const b of named) expect([b.sessionNameAr, b.sessionNameEn]).toEqual(['سهرة الشتاء', 'Winter evening']);
});

test('the owner cancels until a booking ends, not after (too_late); marking it stays possible', async () => {
  const { biz, businessId, storage } = await owner();
  const tomorrow = (await biz.venueBookings(businessId, ...RANGE)).find((b) => b.day === '2026-11-23' && b.status === 'confirmed')!;
  const ended = createDemoBackend({ now: () => new Date(Date.parse(tomorrow.end) + 60_000), storage });
  expect(await code(ended.biz.setVenueBookingStatus(tomorrow.id, 'cancelled_by_business'))).toBe('too_late');
  const during = createDemoBackend({ now: () => new Date(Date.parse(tomorrow.end) - 60_000), storage });
  await during.biz.setVenueBookingStatus(tomorrow.id, 'cancelled_by_business');
  expect((await during.biz.venueBookings(businessId, ...RANGE, true)).find((b) => b.id === tomorrow.id)?.status).toBe('cancelled_by_business');
});
