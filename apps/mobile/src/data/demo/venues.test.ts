import type { VenueBookingInput } from '../types';
import { checkVenueBooking, venueAvailability, venuePriceOn, venueTimes, type HeldVenueBooking, type VenueModel } from '../venue';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';
import { demoVenueModel, nextEidAdha } from './venueSeed';

// Plan 17: the demo venue keeps the database's rules (0041), in its order of refusals. 2026-11-22 is a Sunday in Riyadh:
// the 23rd a Monday (weekday price), the 26th a Thursday (weekend price; someone holds the women's section that evening).
const NOW = new Date('2026-11-22T06:00:00Z');
const I = SEED.ids;
const MON = '2026-11-23';
const THU = '2026-11-26';
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}
async function customer(now = NOW, storage = memoryStorage()) {
  const backend = createDemoBackend({ now: () => now, storage });
  await backend.verifyCode('+966512345678', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female' });
  return backend;
}
const input = (o: Partial<VenueBookingInput> = {}): VenueBookingInput => ({
  businessId: I.venue, day: MON, sessionId: I.venueEvening, sectionIds: [I.venueMen], guests: 100, addonIds: [], termsId: I.venueTerms,
  expectedTotal: 5000, ...o,
});
const EID = nextEidAdha('2026-11-22');

describe('demo venue: what the page shows', () => {
  test('sections with capacity, active sessions with their "from" price, add-ons and the current terms', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    const v = await b.getVenue(I.venue);
    expect(v.sections).toEqual([{ id: I.venueMen, gender: 'male', capacity: 300 }, { id: I.venueWomen, gender: 'female', capacity: 400 }]);
    expect(v.sessions.map((s) => [s.nameAr, s.start, s.end, s.fromPrice])).toEqual([['يوم كامل', '08:00', '23:00', 9000], ['سهرة', '19:00', '01:00', 5000]]);
    expect(v.addons.map((a) => [a.nameAr, a.price, a.perGuest])).toEqual([['نظام صوت وإضاءة', 1500, false], ['ضيافة قهوة وتمر', 25, true]]);
    expect(v.terms).toMatchObject({ id: I.venueTerms, version: 1 });
    expect((await b.getBusiness(I.venue))).toMatchObject({ categorySlug: 'venue', venueType: 'hall', amenities: expect.arrayContaining(['parking', 'stage']) });
    expect(await b.getVenue(I.barber)).toEqual({ sections: [], sessions: [], addons: [], terms: null });
    expect(await b.venueAvailability(I.barber, MON)).toEqual([]);
    expect(await code(b.venueAvailability(I.venue, '2026-13-01'))).toBe('invalid');
  });

  test('a venue is found by date without a gender, for any gender, and not when every section is taken', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    expect((await b.searchBusinesses({ category: 'venue', day: MON })).map((x) => x.id)).toEqual([I.venue]);
    expect((await b.searchBusinesses({ gender: 'male' })).some((x) => x.id === I.venue)).toBe(true);
    expect((await b.searchBusinesses({ gender: 'female' })).some((x) => x.id === I.venue)).toBe(true);
    expect(await code(b.searchBusinesses({ day: MON }))).toBe('gender_required');
    // Today is too soon: nothing free.
    expect(await b.searchBusinesses({ category: 'venue', day: '2026-11-22' })).toEqual([]);
  });
});

describe('demo venue: Review Focus', () => {
  // RF3: the price for the date.
  test('RF3 the price for a date: weekday, weekend, an Eid override and closed; the stored price is the one shown', async () => {
    const b = await customer();
    const cell = async (day: string, session: string, section: string) =>
      (await b.venueAvailability(I.venue, day)).find((r) => r.sessionId === session && r.sectionId === section);
    expect(await cell(MON, I.venueEvening, I.venueMen)).toMatchObject({ price: 5000, priceKind: 'weekday', free: true, reason: null });
    expect(await cell(THU, I.venueEvening, I.venueMen)).toMatchObject({ price: 7000, priceKind: 'weekend', free: true });
    expect(await cell(EID.startsOn, I.venueEvening, I.venueWomen)).toMatchObject({ price: 15000, priceKind: 'override', free: true });
    expect(await cell(EID.startsOn, I.venueFullDay, I.venueMen)).toMatchObject({ price: null, priceKind: 'closed', free: false, reason: 'closed' });
    // The day after Eid day the full day is open again, at the weekday price (only the evening is priced for all of Eid).
    expect(await cell(EID.endsOn, I.venueFullDay, I.venueMen)).toMatchObject({ price: 9000, priceKind: 'weekday', free: true });
    expect(await code(b.createVenueBooking(input({ day: EID.startsOn, sessionId: I.venueFullDay, expectedTotal: 9000 })))).toBe('closed');

    // Shown 15,000 + sound 1,500 + coffee 25 × 200: the booking keeps exactly those lines.
    expect(await code(b.createVenueBooking(input({ day: EID.startsOn, sectionIds: [I.venueWomen], guests: 200, addonIds: [I.venueSound, I.venueCatering], expectedTotal: 21000 }))))
      .toBe('price_changed');
    await b.createVenueBooking(input({ day: EID.startsOn, sectionIds: [I.venueWomen], guests: 200, addonIds: [I.venueSound, I.venueCatering], expectedTotal: 21500 }));
    const [mine] = await b.myVenueBookings(true);
    expect(mine).toMatchObject({ total: 21500, day: EID.startsOn, guests: 200, status: 'confirmed', termsVersion: 1 });
    expect(mine.priceLines).toEqual([
      { type: 'section', sectionId: I.venueWomen, gender: 'female', priceKind: 'override', amount: 15000 },
      { type: 'addon', addonId: I.venueCatering, nameAr: 'ضيافة قهوة وتمر', nameEn: 'Coffee and dates', unitPrice: 25, perGuest: true, quantity: 200, amount: 5000 },
      { type: 'addon', addonId: I.venueSound, nameAr: 'نظام صوت وإضاءة', nameEn: 'Sound and lighting', unitPrice: 1500, perGuest: false, quantity: 1, amount: 1500 },
    ]);
  });

  // RF1: double booking per section and overlapping sessions.
  test('RF1 a taken section cannot be booked again, also by an overlapping session; the other section still can', async () => {
    const b = await customer();
    const thu = await b.venueAvailability(I.venue, THU);
    const row = (s: string, sec: string) => thu.find((r) => r.sessionId === s && r.sectionId === sec);
    expect(row(I.venueEvening, I.venueWomen)).toMatchObject({ free: false, reason: 'taken' });
    // The full day (8 am to 11 pm) overlaps the evening from 7 pm: taken too, per section.
    expect(row(I.venueFullDay, I.venueWomen)).toMatchObject({ free: false, reason: 'taken' });
    expect(row(I.venueFullDay, I.venueMen)).toMatchObject({ free: true });
    expect(await code(b.createVenueBooking(input({ day: THU, sectionIds: [I.venueWomen], expectedTotal: 8500 })))).toBe('section_busy');
    expect(await code(b.createVenueBooking(input({ day: THU, sessionId: I.venueFullDay, sectionIds: [I.venueMen, I.venueWomen], expectedTotal: 26000 }))))
      .toBe('section_busy');
    await b.createVenueBooking(input({ day: THU, sessionId: I.venueFullDay, sectionIds: [I.venueMen], expectedTotal: 12000 }));
    expect((await b.venueAvailability(I.venue, THU)).filter((r) => r.free)).toEqual([]);
  });

  test('RF1 of two customers booking the same section for overlapping sessions exactly one gets it', () => {
    const m = demoVenueModel(NOW);
    const held: HeldVenueBooking[] = [];
    const ctx = (userId: string) => ({ name: userId, today: '2026-11-22', now: NOW, mine: held.filter((h) => h.userId === userId), held });
    const tryBook = (userId: string, i: VenueBookingInput) => {
      try {
        const ok = checkVenueBooking(m, i, ctx(userId));
        held.push({ businessId: m.businessId, userId, sectionIds: i.sectionIds, start: ok.start, end: ok.end, status: 'confirmed' });
        return 'booked';
      } catch (e) { return (e as { code: string }).code; }
    };
    expect(tryBook('a', input())).toBe('booked');
    expect(tryBook('b', input({ sessionId: I.venueFullDay, expectedTotal: 9000 }))).toBe('section_busy');
    expect(tryBook('b', input({ sessionId: I.venueFullDay, sectionIds: [I.venueWomen], expectedTotal: 10000 }))).toBe('booked');
    // A no-show frees the section; a cancellation too.
    held[0].status = 'no_show';
    expect(tryBook('c', input())).toBe('booked');
  });

  // RF2: an overnight session.
  test('RF2 an evening from 7 pm ends at 1 am the next date; it blocks a session starting that night, not one the next morning', () => {
    expect(venueTimes(MON, '19:00', '01:00')).toEqual({ start: '2026-11-23T16:00:00.000Z', end: '2026-11-23T22:00:00.000Z' });
    expect(venueTimes(MON, '08:00', '08:00')).toEqual({ start: '2026-11-23T05:00:00.000Z', end: '2026-11-24T05:00:00.000Z' });
    const base = demoVenueModel(NOW);
    const m: VenueModel = {
      ...base,
      sessions: [...base.sessions,
        { id: 'late', nameAr: 'منتصف الليل', nameEn: '', start: '00:30', end: '04:00', active: true, prices: [{ sectionId: I.venueMen, weekday: 1000, weekend: 1000 }] }],
    };
    const held: HeldVenueBooking[] = [{ businessId: I.venue, userId: 'x', sectionIds: [I.venueMen], ...venueTimes(MON, '19:00', '01:00'), status: 'confirmed' }];
    // Tuesday: 00:30 is still inside Monday's evening (taken); the full day from 8 am is not.
    const next = venueAvailability(m, '2026-11-24', held, '2026-11-22');
    expect(next.find((r) => r.sessionId === 'late' && r.sectionId === I.venueMen)).toMatchObject({ free: false, reason: 'taken' });
    expect(next.find((r) => r.sessionId === I.venueFullDay && r.sectionId === I.venueMen)).toMatchObject({ free: true });
    // Monday: the 00:30 session is that morning, before the evening (free); the full day runs until 11 pm (taken).
    const same = venueAvailability(m, MON, held, '2026-11-22');
    expect(same.find((r) => r.sessionId === 'late')).toMatchObject({ free: true });
    expect(same.find((r) => r.sessionId === I.venueFullDay && r.sectionId === I.venueMen)).toMatchObject({ free: false, reason: 'taken' });
    // A session starting at 1 am on Tuesday starts as the evening ends: free.
    const atOne = { ...m, sessions: m.sessions.map((s) => (s.id === 'late' ? { ...s, start: '01:00' } : s)) };
    expect(venueAvailability(atOne, '2026-11-24', held, '2026-11-22').find((r) => r.sessionId === 'late')).toMatchObject({ free: true });
  });

  // RF4: capacity.
  test('RF4 guests above the chosen sections\' total capacity are refused', async () => {
    const b = await customer();
    expect(await code(b.createVenueBooking(input({ guests: 301 })))).toBe('over_capacity');
    expect(await code(b.createVenueBooking(input({ sectionIds: [I.venueMen, I.venueWomen], guests: 701, expectedTotal: 11000 })))).toBe('over_capacity');
    expect(await code(b.createVenueBooking(input({ guests: 0 })))).toBe('invalid');
    await b.createVenueBooking(input({ sectionIds: [I.venueMen, I.venueWomen], guests: 700, expectedTotal: 11000 }));
  });

  // RF5: terms.
  test('RF5 booking needs the current terms', async () => {
    const b = await customer();
    expect(await code(b.createVenueBooking(input({ termsId: null })))).toBe('terms_required');
    expect(await code(b.createVenueBooking(input({ termsId: '00000000-0000-4000-8000-000000000000' })))).toBe('terms_changed');
    await b.createVenueBooking(input());
    expect((await b.myVenueBookings(true))[0]).toMatchObject({ termsId: I.venueTerms, termsVersion: 1, termsAcceptedAt: NOW.toISOString() });
  });
});

describe('demo venue: a closure wins (review I1)', () => {
  test('a closure that applies wins over any price, however narrow; outside it the seasonal price stands', () => {
    const m = demoVenueModel(NOW);
    const over = (o: Partial<VenueModel['overrides'][number]>) => ({ id: `o${m.overrides.length}`, startsOn: '2027-06-01', endsOn: '2027-08-31',
      sessionId: null, sectionId: null, closed: false, price: null, label: '', ...o });
    m.overrides = [...m.overrides,
      over({ sessionId: I.venueEvening, price: 9000 }),
      over({ startsOn: '2027-07-10', endsOn: '2027-07-12', closed: true }),
      over({ startsOn: '2027-07-11', endsOn: '2027-07-11', sessionId: I.venueEvening, sectionId: I.venueWomen, price: 9500 })];
    expect(venuePriceOn(m, I.venueEvening, I.venueWomen, '2027-07-11')).toEqual({ price: null, kind: 'closed' });
    expect(venuePriceOn(m, I.venueEvening, I.venueMen, '2027-07-10')).toEqual({ price: null, kind: 'closed' });
    expect(venuePriceOn(m, I.venueEvening, I.venueMen, '2027-07-13')).toEqual({ price: 9000, kind: 'override' });
  });
});

describe('demo venue: the other rules, in the database\'s order', () => {
  test('min notice of one day, up to 365 days ahead; closed before capacity; capacity before add-ons and terms', async () => {
    const b = await customer();
    expect(await code(b.createVenueBooking(input({ day: '2026-11-22' })))).toBe('too_soon');
    expect(await code(b.createVenueBooking(input({ day: '2027-11-23' })))).toBe('too_far');
    expect((await b.venueAvailability(I.venue, '2027-11-23'))[0]).toMatchObject({ free: false, reason: 'too_far' });
    expect((await b.venueAvailability(I.venue, '2026-11-22'))[0]).toMatchObject({ free: false, reason: 'too_soon' });
    expect(await code(b.createVenueBooking(input({ day: EID.startsOn, sessionId: I.venueFullDay, guests: 999, termsId: null })))).toBe('closed');
    expect(await code(b.createVenueBooking(input({ guests: 999, addonIds: ['nope'], termsId: null })))).toBe('over_capacity');
    expect(await code(b.createVenueBooking(input({ addonIds: ['nope'], termsId: null })))).toBe('addon_unavailable');
    expect(await code(b.createVenueBooking(input({ sectionIds: [I.barberSection] })))).toBe('invalid');
    expect(await code(b.createVenueBooking(input({ sectionIds: [I.venueMen, I.venueMen] })))).toBe('invalid');
    expect(await code(b.createVenueBooking(input({ sessionId: 'nope' })))).toBe('unavailable');
    expect(await code(b.createVenueBooking(input({ businessId: I.barber })))).toBe('unavailable');
    expect(await code(b.createVenueBooking(input({ notes: 'x'.repeat(501) })))).toBe('too_long');
  });

  test('signed out: auth_required; no name: name_required; three upcoming at one venue; never two overlapping', async () => {
    const out = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    expect(await code(out.createVenueBooking(input()))).toBe('auth_required');
    expect(await code(out.myVenueBookings(true))).toBe('auth_required');
    const b = await customer();
    await b.updateProfile({ fullName: ' ' });
    expect(await code(b.createVenueBooking(input()))).toBe('name_required');
    await b.updateProfile({ fullName: 'سارة' });
    await b.createVenueBooking(input());
    // another section of the same night is the same event; the same section again is taken; another session overlapping it clashes
    expect(await code(b.createVenueBooking(input({ sectionIds: [I.venueWomen], expectedTotal: 6000 })))).toBe('resolved');
    expect(await code(b.createVenueBooking(input()))).toBe('section_busy');
    expect(await code(b.createVenueBooking(input({ sessionId: I.venueFullDay, expectedTotal: undefined })))).toBe('person_busy');
    await b.createVenueBooking(input({ day: '2026-11-24' }));
    expect(await code(b.createVenueBooking(input({ day: '2026-11-25' })))).toBe('booking_limit');
  });

  test('the customer cancels before the start, late inside the free-cancel hours; the list moves it to past', async () => {
    const storage = memoryStorage();
    const b = await customer(NOW, storage);
    const id = await b.createVenueBooking(input()); // Monday 7 pm, 34 hours away: inside the venue's 48 hours
    const far = await b.createVenueBooking(input({ day: '2026-11-30', expectedTotal: 5000 }));
    await b.cancelVenueBooking(id);
    await b.cancelVenueBooking(far);
    const past = await b.myVenueBookings(false);
    expect(past.find((x) => x.id === id)).toMatchObject({ status: 'cancelled_by_customer', lateCancel: true, cancelledAt: NOW.toISOString() });
    expect(past.find((x) => x.id === far)).toMatchObject({ lateCancel: false });
    expect(await b.myVenueBookings(true)).toEqual([]);
    expect(await code(b.cancelVenueBooking(id))).toBe('invalid_transition');
    expect(await code(b.cancelVenueBooking('nope'))).toBe('not_found');
    // After the start it is too late.
    const kept = await b.createVenueBooking(input({ day: '2026-11-24' }));
    const later = createDemoBackend({ now: () => new Date('2026-11-24T17:00:00Z'), storage });
    expect(await code(later.cancelVenueBooking(kept))).toBe('too_late');
    // Still upcoming until it ends (1 am).
    expect((await later.myVenueBookings(true)).map((x) => x.id)).toEqual([kept]);
  });
});
