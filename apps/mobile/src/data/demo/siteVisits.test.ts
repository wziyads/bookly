import { prayerTimesFor } from '@app/core';

import { riyadhDay } from '@/lib/dates';

import type { NewBusiness } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 19 (0043): the demo venue «قاعة الريان للاحتفالات» takes site visits (30 minutes, one supervisor in the men's hall,
// Saturday–Thursday 16:00–22:00 with prayer times blocked), and a venue registered in demo business mode has them on
// too. The demo keeps the database's rules: free, the booker's own, any section whatever the gender, one upcoming visit
// per venue, never a walk-in, a package or a review.
const { ids } = SEED;
const NOW = '2026-11-22T06:00:00Z'; // Sunday 9 am in Riyadh
const MONDAY = '2026-11-23';
const FRIDAY = '2026-11-27';
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const code = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; } };
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`).toISOString();
const wall = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(11, 16);

async function customer(now = NOW, gender: 'male' | 'female' | null = 'female') {
  const backend = createDemoBackend({ now: () => new Date(now), storage: memoryStorage() });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'نورة', gender, consentedAt: '2026-11-01T00:00:00Z' });
  return backend;
}

describe('demo site visits for customers', () => {
  test("the demo venue's visit is read apart from its services: free, 30 minutes, in the men's hall", async () => {
    const b = createDemoBackend({ now: () => new Date(NOW), storage: memoryStorage() });
    const venue = await b.getBusiness(ids.venue);
    expect(venue.services).toEqual([]);
    expect(venue.siteVisits).toEqual([{ id: ids.venueVisit, sectionId: ids.venueMen, gender: 'male', nameAr: 'زيارة معاينة', nameEn: 'Site visit',
      durationMin: 30, price: 0, sameGenderStaff: false, homeVisit: false }]);
    expect((await b.getBusiness(ids.barber)).siteVisits).toBeUndefined();
    // never "available today" because of a visit
    expect(await b.nextFreeSlots([ids.venue], 'male')).toEqual({});
  });

  test('visit times: Saturday to Thursday 16:00–22:00, never into a prayer time, the same for anyone', async () => {
    const b = createDemoBackend({ now: () => new Date(NOW), storage: memoryStorage() });
    const q = (gender: 'male' | 'female', day = MONDAY) => b.slotsOnDate({ serviceId: ids.venueVisit, day, gender });
    const slots = await q('female');
    expect(slots.length).toBeGreaterThan(4);
    expect(await q('male')).toEqual(slots);
    for (const s of slots) {
      expect(wall(s.start) >= '16:00').toBe(true);
      expect(wall(s.end) <= '22:00').toBe(true);
      expect(Date.parse(s.end) - Date.parse(s.start)).toBe(30 * 60_000);
    }
    const p = prayerTimesFor({ lat: 26.355, lng: 43.945 }, MONDAY);
    for (const w of [p.asr, p.maghrib, p.isha]) {
      const from = w.getTime();
      expect(slots.some((s) => Date.parse(s.start) < from + 30 * 60_000 && Date.parse(s.end) > from)).toBe(false);
    }
    expect(await q('female', FRIDAY)).toEqual([]);
  });

  test('a visit is free and the booker\'s own; one upcoming visit per venue; outside its hours it is refused', async () => {
    const b = await customer();
    const [first, second] = await b.slotsOnDate({ serviceId: ids.venueVisit, day: MONDAY, gender: 'female' });
    expect(await code(b.createBooking({ serviceId: ids.venueVisit, start: first.start, guest: { name: 'سارة', gender: 'female' } }))).toBe('invalid');
    expect(await code(b.createBooking({ serviceId: ids.venueVisit, start: first.start, home: { lat: 26.35, lng: 43.95, address: 'حي الخليج' } })))
      .toBe('invalid');
    expect(await code(b.createBooking({ serviceId: ids.venueVisit, start: at(MONDAY, '10:00') }))).toBe('not_on_shift');
    expect(await code(b.createBooking({ serviceId: ids.venueVisit, start: at(FRIDAY, '16:00') }))).toBe('not_on_shift');
    const id = await b.createBooking({ serviceId: ids.venueVisit, start: first.start });
    const [mine] = await b.myBookings(true);
    expect(mine).toMatchObject({ id, siteVisit: true, price: 0, forSelf: true, serviceNameAr: 'زيارة معاينة', businessNameAr: 'قاعة الريان للاحتفالات',
      staffName: 'سعد القحطاني' });
    expect(await code(b.createBooking({ serviceId: ids.venueVisit, start: second.start }))).toBe('visit_limit');
    await b.cancelBooking(id);
    expect(await code(b.createBooking({ serviceId: ids.venueVisit, start: second.start }))).toBe('resolved');
    // a customer without a gender visits too (a venue asks none)
    const none = await customer(NOW, null);
    expect(await code(none.createBooking({ serviceId: ids.venueVisit, start: first.start }))).toBe('resolved');
    // an ordinary booking still has its flag off
    const male = await customer(NOW, 'male');
    const [cut] = await male.slotsOnDate({ serviceId: ids.barberHaircut, day: MONDAY, gender: 'male' });
    await male.createBooking({ serviceId: ids.barberHaircut, start: cut.start });
    expect((await male.myBookings(true))[0].siteVisit).toBe(false);
  });

  test('a visit is never offered for a review', async () => {
    const storage = memoryStorage();
    const before = createDemoBackend({ now: () => new Date(NOW), storage });
    await before.verifyCode('+966500000001', '123456');
    await before.updateProfile({ fullName: 'نورة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
    const [slot] = await before.slotsOnDate({ serviceId: ids.venueVisit, day: MONDAY, gender: 'female' });
    const id = await before.createBooking({ serviceId: ids.venueVisit, start: slot.start });
    const after = createDemoBackend({ now: () => new Date('2026-11-25T06:00:00Z'), storage });
    expect(await after.reviewableBookings()).not.toContain(id);
    expect(await code(after.submitReview(id, 5, ''))).toBe('not_reviewable');
  });
});

const VENUE: NewBusiness = {
  nameAr: 'قاعة التجربة', nameEn: '', categorySlug: 'venue', cityId: ids.buraydah, serves: 'both', crNumber: '1010123456', district: '', address: '', phone: '',
};
async function owner(input: NewBusiness = VENUE, storage = memoryStorage()) {
  const backend = createDemoBackend({ now: () => new Date(NOW), storage });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'Owner', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
  const businessId = await backend.biz.registerBusiness(input);
  return { backend, businessId, storage };
}
const week = () => {
  const start = new Date(`${riyadhDay(new Date(NOW))}T00:00:00+03:00`);
  return [new Date(start.getTime() - 86_400_000).toISOString(), new Date(start.getTime() + 6 * 86_400_000).toISOString()] as const;
};

describe('demo site visits for the venue', () => {
  test('a registered venue has visits on, with the men\'s supervisor, visit hours and two visits booked; no service is listed', async () => {
    const { backend, businessId } = await owner();
    const staff = await backend.biz.listStaff(businessId);
    const men = staff.find((m) => m.gender === 'male')!;
    expect(await backend.biz.siteVisits(businessId)).toEqual({ supported: true, on: true, minutes: 30, staffIds: [men.id] });
    expect(await backend.biz.listServices(businessId)).toEqual([]);
    const shifts = (await backend.biz.listShifts(businessId)).filter((s) => s.staffId === men.id);
    expect(shifts.map((s) => s.weekday).sort()).toEqual([0, 1, 2, 3, 4, 6]);
    expect(shifts.every((s) => s.start === '16:00' && s.end === '22:00')).toBe(true);
    const visits = (await backend.biz.bookings(businessId, ...week(), { includeCancelled: true })).filter((k) => k.siteVisit);
    expect(visits).toHaveLength(2);
    expect(visits.every((k) => k.price === 0 && k.staffId === men.id && k.serviceNameAr === 'زيارة معاينة')).toBe(true);
    expect(visits.map((k) => k.status).sort()).toEqual(['completed', 'confirmed']);
  });

  test('switching: 30, 45 or 60 minutes, at least one of the venue\'s staff; off keeps the visits booked', async () => {
    const { backend, businessId } = await owner();
    const staff = await backend.biz.listStaff(businessId);
    const [men, women] = [staff.find((m) => m.gender === 'male')!, staff.find((m) => m.gender === 'female')!];
    const set = (on: boolean, minutes: number, staffIds: string[]) => backend.biz.setSiteVisits(businessId, { on, minutes, staffIds });
    expect(await code(set(true, 20, [men.id]))).toBe('invalid');
    expect(await code(set(true, 30, []))).toBe('staff_required');
    expect(await code(set(true, 30, [men.id, '00000000-0000-4000-8000-000000000000']))).toBe('invalid');
    await set(true, 45, [men.id, women.id]);
    expect(await backend.biz.siteVisits(businessId)).toEqual({ supported: true, on: true, minutes: 45, staffIds: [men.id, women.id].sort() });
    const booked = (await backend.biz.bookings(businessId, ...week())).filter((k) => k.siteVisit && k.status === 'confirmed');
    await set(false, 45, []);
    expect(await backend.biz.siteVisits(businessId)).toMatchObject({ supported: true, on: false });
    expect((await backend.biz.bookings(businessId, ...week())).filter((k) => k.siteVisit && k.status === 'confirmed')).toEqual(booked);
    expect(await backend.biz.listServices(businessId)).toEqual([]);
  });

  test('the staff editor keeps a supervisor\'s visit; a visit is never a walk-in or a package; another business has none', async () => {
    const { backend, businessId } = await owner();
    const men = (await backend.biz.listStaff(businessId)).find((m) => m.gender === 'male')!;
    await backend.biz.saveStaff(businessId, { id: men.id, sectionId: men.sectionId, name: men.name, title: men.title, phone: men.phone, showPhoto: false,
      serviceIds: [] });
    expect((await backend.biz.siteVisits(businessId)).staffIds).toEqual([men.id]);
    const visit = (await backend.biz.bookings(businessId, ...week(), { includeCancelled: true })).find((k) => k.siteVisit)!;
    expect(await code(backend.biz.addWalkIn({ serviceId: visit.serviceId, staffId: men.id }))).toBe('unavailable');
    expect(await code(backend.biz.savePackage(businessId, { phone: '0500000044', name: 'x', serviceId: visit.serviceId, sessions: 4 }))).toBe('invalid');
    expect(await code(backend.biz.setServiceActive(visit.serviceId, false))).toBe('forbidden');

    const barber = await owner({ ...VENUE, categorySlug: 'barber', serves: 'men', nameAr: 'صالون' });
    expect(await barber.backend.biz.siteVisits(barber.businessId)).toEqual({ supported: false, on: false, minutes: 30, staffIds: [] });
    const cutter = (await barber.backend.biz.listStaff(barber.businessId))[0];
    expect(await code(barber.backend.biz.setSiteVisits(barber.businessId, { on: true, minutes: 30, staffIds: [cutter.id] }))).toBe('invalid');
  });

  // Plan 32 (as business_clients in 0054): a client is a visitor when every booking counted for them there is a site visit.
  test('a client who only came for site visits is a visitor; any other booking at the venue makes them not one', async () => {
    const { backend, businessId, storage } = await owner();
    const visitors = async (b = backend, id = businessId) => (await b.biz.clients(id)).map((c) => [c.phone, c.visitor]);
    // Plan 33: the hall's customers are clients too, and the visitor who held an event in the hall last night is no visitor.
    expect((await visitors()).sort()).toEqual([['+966500000302', false], ['+966500000303', false], ['+966500000304', false],
      ['+966500000311', true], ['+966500000312', false]]);
    // the counts are as before: a visitor is counted like any client
    expect((await backend.biz.clients(businessId)).find((c) => c.phone === '+966500000311')).toMatchObject({ visits: 1, upcoming: 0 });
    // A venue lists no ordinary service in demo business mode: one is stored directly, with a cancelled booking there under
    // the first visitor's number (a cancelled booking still counts, as in the database).
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const visit = raw.biz.services.find((s: { businessId: string; siteVisit?: boolean }) => s.businessId === businessId && s.siteVisit);
    const theirs = raw.biz.bookings.find((k: { businessId: string; personPhone: string }) =>
      k.businessId === businessId && k.personPhone === '+966500000311');
    raw.biz.services.push({ ...visit, id: 'svc-ordinary', nameAr: 'ضيافة', nameEn: 'Hospitality', price: 50, siteVisit: false });
    raw.biz.bookings.push({ ...theirs, id: 'k-ordinary', serviceId: 'svc-ordinary', status: 'cancelled_by_customer', price: 50 });
    await storage.setItem('demo-state', JSON.stringify(raw));
    const again = createDemoBackend({ now: () => new Date(NOW), storage });
    expect((await visitors(again)).find(([phone]) => phone === '+966500000311')).toEqual(['+966500000311', false]);
    // a client of an ordinary business is never a visitor
    const barber = await owner({ ...VENUE, categorySlug: 'barber', serves: 'men', nameAr: 'صالون' });
    const theirClients = await visitors(barber.backend, barber.businessId);
    expect(theirClients.length).toBeGreaterThan(0);
    expect(theirClients.every(([, v]) => v === false)).toBe(true);
  });
});
