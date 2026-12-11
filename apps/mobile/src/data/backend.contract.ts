import { addDays, riyadhDay } from '@/lib/dates';

import { districtKey } from '@/lib/district';

import type { Backend } from './backend';

type Made = { backend: Backend; signIn(): Promise<void>; maleService: string; day: string };

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (e) {
    return (e as { code?: string }).code ?? 'raw';
  }
}

/**
 * Shared cases every Backend implementation must pass. Test support code: import from test files only.
 * `groups`: the backend has group bookings (0034). Its case only reads and books signed out, so it is safe on the live project.
 * `pets`: the backend has pets (0037). Its case adds one pet and deletes it again, so it is safe on the live project.
 * `records`: the backend has pet records (0039). Its case adds a pet with one record and deletes both again, so it is safe
 * on the live project once 0039 is there.
 * `venues`: the backend has venues (0041). Its case only reads and tries bookings the database refuses, so it is safe on the
 * live project once 0041 is there.
 * `visits`: the backend has site visits (0043). Its case only reads, and books signed out (auth_required), so it is safe on
 * the live project once 0043 is there.
 * `filters`: the backend has the district, home-visit and rating filters (0045). Its case only reads, so it is safe on the
 * live project once 0045 is there.
 * `reviewReports`: the backend has review reports (0067). Its case only reads, and tries what the database refuses, so it is safe on
 * the live project once 0067 is there.
 * `businessReports`: the backend has business reports (0068). Its case only reads, and tries what the database refuses, so it is safe on
 * the live project once 0068 is there.
 * `waiting`: the backend has waiting for a full day (0069). Its case only reads, and tries what the database refuses, so it is safe on
 * the live project once 0069 is there.
 * `staffTitleEn`: the backend has a team member's job title in English (0071). Its case only reads, so it is safe on the live
 * project once 0071 is there.
 */
export function backendContract(name: string, make: () => Promise<Made>,
  opts: { groups?: boolean; pets?: boolean; records?: boolean; venues?: boolean; visits?: boolean; filters?: boolean; reviewReports?: boolean; businessReports?: boolean; waiting?: boolean; staffTitleEn?: boolean } = {}): void {
  const groupTest = opts.groups ? test : test.skip;
  const petTest = opts.pets ? test : test.skip;
  const recordTest = opts.records ? test : test.skip;
  const venueTest = opts.venues ? test : test.skip;
  const visitTest = opts.visits ? test : test.skip;
  const filterTest = opts.filters ? test : test.skip;
  const reportTest = opts.reviewReports ? test : test.skip;
  const businessReportTest = opts.businessReports ? test : test.skip;
  const waitingTest = opts.waiting ? test : test.skip;
  const staffTitleTest = opts.staffTitleEn ? test : test.skip;
  describe(`${name} backend contract`, () => {
    test('signed out: search works, myBookings needs a session', async () => {
      const { backend } = await make();
      expect((await backend.searchBusinesses({})).length).toBeGreaterThanOrEqual(1);
      expect(await code(backend.myBookings(true))).toBe('auth_required');
    });

    test('women filter excludes men-only businesses', async () => {
      const { backend } = await make();
      const found = await backend.searchBusinesses({ gender: 'female' });
      expect(found.some((b) => b.serves === 'men')).toBe(false);
    });

    test('search by name finds a business by its own name; no ids, no earliest times', async () => {
      const { backend } = await make();
      const [first] = await backend.searchBusinesses({});
      const found = await backend.searchBusinesses({ query: first.nameAr });
      expect(found.some((b) => b.id === first.id)).toBe(true);
      expect(await backend.nextFreeSlots([], 'male')).toEqual({});
    });

    test('unknown business is not_found', async () => {
      const { backend } = await make();
      expect(await code(backend.getBusiness('00000000-0000-0000-0000-000000000000'))).toBe('not_found');
    });

    test('slots are sorted, on the day in Riyadh, each with staff', async () => {
      const { backend, maleService, day } = await make();
      const slots = await backend.slotsOnDate({ serviceId: maleService, day, gender: 'male' });
      expect(slots.length).toBeGreaterThan(0);
      const starts = slots.map((s) => s.start);
      expect(starts).toEqual([...starts].sort());
      for (const s of slots) {
        expect(riyadhDay(new Date(s.start))).toBe(day);
        expect(s.staffIds.length).toBeGreaterThanOrEqual(1);
      }
    });

    // Read-only, so safe on the live project: no home visit is booked here.
    test('home visits: a business says whether it offers them; a service that does not has no home slots', async () => {
      const { backend, day } = await make();
      const [first] = await backend.searchBusinesses({ limit: 1 });
      const detail = await backend.getBusiness(first.id);
      expect(typeof detail.homeVisits).toBe('boolean');
      expect(typeof detail.homeFee).toBe('number');
      for (const s of detail.services) expect(typeof s.homeVisit).toBe('boolean');
      const notAtHome = detail.services.find((s) => !(detail.homeVisits && s.homeVisit));
      if (notAtHome) {
        expect(await backend.slotsOnDate({ serviceId: notAtHome.id, day, gender: notAtHome.gender, atHome: true })).toEqual([]);
      }
    });

    // Read-only, so safe on the live project: no group is booked here.
    groupTest('group bookings: a business says whether it takes groups; one that does not refuses group times; booking needs sign-in', async () => {
      const { backend, day } = await make();
      const details = await Promise.all((await backend.searchBusinesses({ limit: 20 })).map((b) => backend.getBusiness(b.id)));
      for (const d of details) expect(typeof d.groupBookings).toBe('boolean');
      const pair = (s: { id: string; gender: 'male' | 'female' }) => [{ serviceId: s.id, gender: s.gender }, { serviceId: s.id, gender: s.gender }];
      const without = details.find((d) => !d.groupBookings && d.services.length > 0);
      if (without) {
        expect(await code(backend.groupSlots({ businessId: without.id, day, arrangement: 'together', people: pair(without.services[0]) })))
          .toBe('group_unavailable');
      }
      const taking = details.find((d) => d.groupBookings && d.services.length > 0);
      if (taking) {
        const starts = await backend.groupSlots({ businessId: taking.id, day, arrangement: 'sequence', people: pair(taking.services[0]) });
        expect(starts).toEqual([...starts].sort());
        for (const s of starts) expect(riyadhDay(new Date(s))).toBe(day);
        const s = taking.services[0];
        expect(await code(backend.createGroupBooking({
          businessId: taking.id, start: starts[0] ?? new Date().toISOString(), arrangement: 'sequence',
          people: [{ serviceId: s.id, name: 'A', gender: s.gender, self: false }, { serviceId: s.id, name: 'B', gender: s.gender, self: false }],
        }))).toBe('auth_required');
      }
    });

    // Answered before the database is asked, so safe on a project without pets too.
    test('pets need sign-in', async () => {
      const { backend } = await make();
      expect(await code(backend.listPets())).toBe('auth_required');
      expect(await code(backend.savePet({ name: 'Mishmish', species: 'cat', size: 'small' }))).toBe('auth_required');
      expect(await code(backend.deletePet('00000000-0000-4000-8000-000000000000'))).toBe('auth_required');
      expect(await code(backend.uploadPetPhoto('00000000-0000-4000-8000-000000000000', null))).toBe('auth_required');
    });

    petTest('pets: one is added, changed and deleted; a pet outside a pet clinic is refused', async () => {
      const { backend, signIn, maleService, day } = await make();
      await signIn();
      expect(await code(backend.savePet({ name: ' ', species: 'cat', size: 'small' }))).toBe('name_required');
      const pet = await backend.savePet({ name: ' Contract cat ', species: 'cat', size: 'small', weightKg: 3.5 });
      try {
        expect(pet).toMatchObject({ name: 'Contract cat', species: 'cat', size: 'small', sex: 'unknown', weightKg: 3.5, photoPath: null });
        expect((await backend.listPets()).some((p) => p.id === pet.id)).toBe(true);
        expect(await backend.savePet({ id: pet.id, name: 'Contract cat', species: 'cat', size: 'large' })).toMatchObject({ id: pet.id, size: 'large' });
        const [first] = await backend.slotsOnDate({ serviceId: maleService, day, gender: 'male' });
        expect(await code(backend.createBooking({ serviceId: maleService, start: first.start, petId: pet.id }))).toBe('invalid');
      } finally {
        await backend.deletePet(pet.id);
      }
      expect((await backend.listPets()).some((p) => p.id === pet.id)).toBe(false);
    });

    // Answered before the database is asked, so safe on a project without pet records too.
    test('pet records need sign-in', async () => {
      const { backend } = await make();
      const pet = '00000000-0000-4000-8000-000000000000';
      expect(await code(backend.petRecords(pet))).toBe('auth_required');
      expect(await code(backend.savePetRecord(pet, { kind: 'vaccine', name: 'Rabies', givenOn: '2026-01-01' }))).toBe('auth_required');
      expect(await code(backend.deletePetRecord(pet))).toBe('auth_required');
    });

    recordTest("pet records: the owner's record is added, corrected and deleted; the rules are kept; another pet is not theirs", async () => {
      const { backend, signIn, day } = await make();
      await signIn();
      // The day before `day` is today on the live project and a past day in demo: never after the backend's today.
      const today = addDays(day, -1);
      const pet = await backend.savePet({ name: 'Contract dog', species: 'dog', size: 'medium' });
      try {
        expect(await backend.petRecords(pet.id)).toEqual([]);
        const id = await backend.savePetRecord(pet.id, { kind: 'vaccine', name: ' Rabies ', givenOn: today, nextDue: day, note: ' contract ' });
        expect(await backend.petRecords(pet.id)).toEqual([expect.objectContaining({
          id, petId: pet.id, kind: 'vaccine', name: 'Rabies', givenOn: today, nextDue: day, note: 'contract', addedByOwner: true,
          businessId: null, clinicNameAr: null, editable: true,
        })]);
        expect(await backend.savePetRecord(pet.id, { id, kind: 'checkup', name: 'Check-up', givenOn: today })).toBe(id);
        expect((await backend.petRecords(pet.id))[0]).toMatchObject({ id, kind: 'checkup', name: 'Check-up', nextDue: null, note: '' });
        expect(await code(backend.savePetRecord(pet.id, { kind: 'vaccine', name: ' ', givenOn: today }))).toBe('name_required');
        expect(await code(backend.savePetRecord(pet.id, { kind: 'vaccine', name: 'Rabies', givenOn: today, nextDue: today }))).toBe('invalid');
        expect(await code(backend.petRecords('00000000-0000-4000-8000-000000000000'))).toBe('not_your_pet');
        await backend.deletePetRecord(id);
        expect(await backend.petRecords(pet.id)).toEqual([]);
        expect(await code(backend.deletePetRecord(id))).toBe('not_found');
      } finally {
        await backend.deletePet(pet.id);
      }
    });

    // Answered before the database is asked, so safe on a project without venues too.
    test('venue bookings need sign-in', async () => {
      const { backend, day } = await make();
      expect(await code(backend.myVenueBookings(true))).toBe('auth_required');
      expect(await code(backend.cancelVenueBooking('00000000-0000-4000-8000-000000000000'))).toBe('auth_required');
      expect(await code(backend.createVenueBooking({
        businessId: '00000000-0000-4000-8000-000000000000', day, sessionId: '00000000-0000-4000-8000-000000000000',
        sectionIds: ['00000000-0000-4000-8000-000000000000'], guests: 1, addonIds: [], termsId: null, expectedTotal: 0,
      }))).toBe('auth_required');
    });

    venueTest('venues: a listed venue shows its sessions and a date\'s prices; too many guests and missing terms are refused, nothing is stored', async () => {
      const { backend, signIn, day } = await make();
      const NONE = '00000000-0000-4000-8000-000000000000';
      const date = addDays(day, 3);
      expect(await backend.venueAvailability(NONE, date)).toEqual([]);
      const [venue] = await backend.searchBusinesses({ category: 'venue', limit: 1 });
      if (!venue) {
        // No venue listed yet (live before the first one is approved): the functions still answer with their codes,
        // and the arrays reach the server (an unknown venue is unavailable, not a type error).
        await signIn();
        expect(await backend.myVenueBookings(true)).toEqual([]);
        expect(await code(backend.createVenueBooking({
          businessId: NONE, day: date, sessionId: NONE, sectionIds: [NONE], guests: 1, addonIds: [NONE], termsId: null, expectedTotal: 0,
        }))).toBe('unavailable');
        return;
      }
      const v = await backend.getVenue(venue.id);
      expect(v.sections.length).toBeGreaterThan(0);
      for (const s of v.sessions) expect(s.start).toMatch(/^\d\d:\d\d$/);
      const rows = await backend.venueAvailability(venue.id, date);
      expect(rows.map((r) => r.startTime)).toEqual([...rows.map((r) => r.startTime)].sort());
      for (const r of rows) {
        expect(['weekday', 'weekend', 'override', 'closed']).toContain(r.priceKind);
        expect(r.free).toBe(r.reason === null);
        expect(Date.parse(r.end)).toBeGreaterThan(Date.parse(r.start));
      }
      await signIn();
      expect(Array.isArray(await backend.myVenueBookings(true))).toBe(true);
      const free = rows.find((r) => r.free);
      if (free) {
        const base = { businessId: venue.id, day: date, sessionId: free.sessionId, sectionIds: [free.sectionId], addonIds: [], expectedTotal: free.price ?? 0 };
        expect(await code(backend.createVenueBooking({ ...base, guests: free.capacity + 1, termsId: v.terms?.id ?? null }))).toBe('over_capacity');
        if (v.terms) expect(await code(backend.createVenueBooking({ ...base, guests: 1, termsId: null }))).toBe('terms_required');
      }
      expect(await backend.myVenueBookings(true)).toEqual([]);
    });

    visitTest("site visits: a venue's visits are read apart from its services, free and the same for anyone; booking one needs sign-in", async () => {
      const { backend, day } = await make();
      const date = addDays(day, 1);
      for (const v of await backend.searchBusinesses({ category: 'venue', limit: 5 })) {
        const d = await backend.getBusiness(v.id);
        const visits = d.siteVisits ?? [];
        expect(d.services.some((s) => visits.some((x) => x.id === s.id))).toBe(false);
        for (const x of visits) expect(x.price).toBe(0);
        if (!visits[0]) continue;
        const female = await backend.slotsOnDate({ serviceId: visits[0].id, day: date, gender: 'female' });
        const male = await backend.slotsOnDate({ serviceId: visits[0].id, day: date, gender: 'male' });
        expect(female.map((s) => s.start)).toEqual(male.map((s) => s.start));
        if (female[0]) expect(await code(backend.createBooking({ serviceId: visits[0].id, start: female[0].start }))).toBe('auth_required');
      }
    });

    test('signed out createBooking is auth_required', async () => {
      const { backend, maleService, day } = await make();
      const [first] = await backend.slotsOnDate({ serviceId: maleService, day, gender: 'male' });
      expect(await code(backend.createBooking({ serviceId: maleService, start: first.start }))).toBe('auth_required');
    });

    test('booking lifecycle', async () => {
      const { backend, signIn, maleService, day } = await make();
      await signIn();
      const q = { serviceId: maleService, day, gender: 'male' as const };
      const [first] = await backend.slotsOnDate(q);
      const book = () => backend.createBooking({ serviceId: maleService, start: first.start });
      expect(await code(book())).toBe('name_required');
      await backend.updateProfile({ fullName: 'Test' });
      expect(await code(book())).toBe('gender_required');

      await backend.updateProfile({ gender: 'male' });
      const id = await backend.createBooking({ serviceId: maleService, start: first.start });
      expect(typeof id).toBe('string');
      expect((await backend.slotsOnDate(q)).some((s) => s.start === first.start)).toBe(false);
      const upcoming = (await backend.myBookings(true)).filter((b) => b.id === id);
      expect(upcoming).toHaveLength(1);
      expect(upcoming[0]).toMatchObject({ status: 'confirmed', forSelf: true, groupId: null, groupSize: null, groupArrangement: null, petId: null });

      expect(await code(backend.createBooking({ serviceId: maleService, start: first.start }))).toBe('person_busy');
      expect(await code(backend.createBooking({
        serviceId: maleService, start: first.start, guest: { name: 'Sara', gender: 'female' },
      }))).toBe('gender_section');

      await backend.cancelBooking(id);
      expect((await backend.slotsOnDate(q)).some((s) => s.start === first.start)).toBe(true);
      expect((await backend.myBookings(true)).filter((b) => b.id === id)).toHaveLength(0);
      const past = (await backend.myBookings(false)).filter((b) => b.id === id);
      expect(past).toHaveLength(1);
      expect(past[0].status).toBe('cancelled_by_customer');
    });

    test('a device token is kept for the signed-in user; a malformed one is invalid; signed out it needs sign-in', async () => {
      const { backend, signIn } = await make();
      expect(await code(backend.registerPushToken('ExponentPushToken[contract-0001]', 'ios'))).toBe('auth_required');
      await signIn();
      expect(await code(backend.registerPushToken('not-a-token', 'ios'))).toBe('invalid');
      expect(await code(backend.registerPushToken('ExponentPushToken[contract-0001]', 'ios'))).toBe('resolved');
      expect(await code(backend.registerPushToken('ExponentPushToken[contract-0001]', 'ios'))).toBe('resolved');
      expect(await code(backend.unregisterPushToken('ExponentPushToken[contract-0001]'))).toBe('resolved');
      await backend.signOut();
      // A session that expired before sign-out must not keep the device receiving the old person's notifications.
      expect(await code(backend.unregisterPushToken('ExponentPushToken[contract-0001]'))).toBe('resolved');
    });

    // One sign-in for reviews and packages: the live sign-in service limits how many codes a run may request.
    test('reviews and packages: public reads work signed out; packages and reviewing need sign-in', async () => {
      const { backend, signIn } = await make();
      const [first] = await backend.searchBusinesses({ limit: 1 });
      expect(Array.isArray(await backend.businessReviews(first.id))).toBe(true);
      expect(await backend.reviewSummaries([])).toEqual({});
      expect(await code(backend.myPackages())).toBe('auth_required');
      await signIn();
      expect(Array.isArray(await backend.myPackages())).toBe(true);
      expect(Array.isArray(await backend.reviewableBookings())).toBe(true);
      expect(await code(backend.submitReview('00000000-0000-4000-8000-000000000000', 5, ''))).toBe('not_reviewable');
    });

    reportTest('review reports and one\'s own review need sign-in; a wrong reason or a review that is not there is refused', async () => {
      const { backend, signIn } = await make();
      const none = '00000000-0000-4000-8000-000000000000';
      expect(await code(backend.reportReview(none, 'other'))).toBe('auth_required');
      expect(await code(backend.myReview(none))).toBe('auth_required');
      expect(await code(backend.deleteMyReview(none))).toBe('auth_required');
      await signIn();
      expect(await code(backend.reportReview(none, 'spam' as never))).toBe('invalid');
      expect(await code(backend.reportReview(none, 'other'))).toBe('not_found');
      expect(await backend.myReview(none)).toBeNull();
      expect(await code(backend.deleteMyReview(none))).toBe('not_found');
    });

    businessReportTest('reporting a business needs sign-in; a wrong reason or a business that is not there is refused', async () => {
      const { backend, signIn } = await make();
      const none = '00000000-0000-4000-8000-000000000000';
      expect(await code(backend.reportBusiness(none, 'other'))).toBe('auth_required');
      await signIn();
      expect(await code(backend.reportBusiness(none, 'spam' as never))).toBe('invalid');
      expect(await code(backend.reportBusiness(none, 'other'))).toBe('not_found');
    });

    waitingTest('waiting needs sign-in; a service or staff member that is not there is refused; a visitor may ask if a day is full', async () => {
      const { backend, signIn, maleService, day } = await make();
      const none = '00000000-0000-4000-8000-000000000000';
      const q = { serviceId: maleService, day, gender: 'male' as const };
      expect(typeof await backend.dayIsFull(q)).toBe('boolean');
      expect(await code(backend.waitForDay({ ...q, forSelf: true }))).toBe('auth_required');
      expect(await code(backend.stopWaiting(none))).toBe('auth_required');
      expect(await code(backend.myWaiting())).toBe('auth_required');
      await signIn();
      expect(await code(backend.waitForDay({ ...q, serviceId: none, forSelf: true }))).toBe('invalid');
      expect(await code(backend.waitForDay({ ...q, staffId: none, forSelf: true }))).toBe('invalid');
      expect(await code(backend.stopWaiting(none))).toBe('resolved'); // a request that is not there: nothing
      expect(Array.isArray(await backend.myWaiting())).toBe(true);
    });

    staffTitleTest("a team member's job title comes with an English one (empty when the business gave none)", async () => {
      const { backend } = await make();
      expect(backend.capabilities.staffTitleEn).toBe(true);
      const [first] = await backend.searchBusinesses({ limit: 1 });
      for (const m of (await backend.getBusiness(first.id)).staff) {
        expect(typeof m.title).toBe('string');
        expect(typeof m.titleEn).toBe('string');
      }
    });

    filterTest('district, home-visit and rating filters keep only what they promise', async () => {
      const { backend } = await make();
      const [first] = await backend.searchBusinesses({ limit: 1 });
      const districts = await backend.searchDistricts(first.cityId);
      expect(districts.every((d) => typeof d.district === 'string' && typeof d.districtEn === 'string')).toBe(true);
      if (districts.length > 0) {
        const found = await backend.searchBusinesses({ cityId: first.cityId, district: districts[0].district });
        for (const b of found) expect(districtKey(b.district)).toBe(districtKey(districts[0].district));
      }
      for (const b of await backend.searchBusinesses({ homeVisit: true, limit: 5 })) {
        const detail = await backend.getBusiness(b.id);
        expect(detail.homeVisits).toBe(true);
        expect(detail.services.some((s) => s.homeVisit)).toBe(true);
      }
      const rated = await backend.searchBusinesses({ minRating: 4, limit: 5 });
      const sums = await backend.reviewSummaries(rated.map((b) => b.id));
      for (const b of rated) expect(sums[b.id]?.average).toBeGreaterThanOrEqual(4);
    });
  });
}
