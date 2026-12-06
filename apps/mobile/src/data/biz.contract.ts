import type { Backend } from './backend';

/**
 * make() returns a backend whose signed-in user owns `businessId` (approved), which has at least one active staff
 * member, plus a way to sign out. Test support code: import from test files only.
 */
type Made = { backend: Backend; businessId: string; signOut(): Promise<void> };

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (e) {
    return (e as { code?: string }).code ?? 'raw';
  }
}

const HOUR = 3_600_000;

/**
 * `groups`: the backend has group bookings (0034). Its case changes the switch only on an event service, and puts it back.
 * `pets`: the backend has pet clinics (0037). Its case only tries changes the database refuses.
 * `records`: the backend has pet records (0039). Its case only reads and tries what the database refuses.
 * `venues`: the backend has venues (0041). Its case only reads and tries what the database refuses of a business that is not a venue.
 * `visits`: the backend has site visits (0043). Its case only reads and tries what the database refuses of a business that is not a venue.
 * `closing`: the backend has close_business (0066). Its case registers a business of its own and closes it: the owner's business is never touched.
 */
export function bizContract(name: string, make: () => Promise<Made>,
  opts: { groups?: boolean; pets?: boolean; records?: boolean; venues?: boolean; visits?: boolean; closing?: boolean } = {}): void {
  const groupTest = opts.groups ? test : test.skip;
  const petTest = opts.pets ? test : test.skip;
  const recordTest = opts.records ? test : test.skip;
  const venueTest = opts.venues ? test : test.skip;
  const visitTest = opts.visits ? test : test.skip;
  const closingTest = opts.closing ? test : test.skip;
  describe(`${name} business backend contract`, () => {
    test('the owner sees their business with the owner role', async () => {
      const { backend, businessId } = await make();
      const mine = await backend.biz.myBusinesses();
      expect(mine.find((b) => b.id === businessId)).toMatchObject({ role: 'owner', staffId: null });
    });

    closingTest('closing a business is for good: it counts what it cancels, then refuses every change and a second closing', async () => {
      const { backend } = await make();
      const city = (await backend.listCities())[0];
      const id = await backend.biz.registerBusiness({
        nameAr: 'منشأة للإغلاق', nameEn: '', categorySlug: 'barber', cityId: city.id, serves: 'men', crNumber: '1010999911', district: '', address: '', phone: '',
      });
      const before = await backend.biz.closingSummary(id);
      expect(before).toEqual({ upcoming: expect.any(Number), packages: expect.any(Number) });
      expect(await backend.biz.closeBusiness(id)).toBe(before.upcoming);
      expect((await backend.biz.myBusinesses()).find((b) => b.id === id)).toMatchObject({ status: 'closed', statusNote: '' });
      expect(await code(backend.biz.closeBusiness(id))).toBe('invalid_transition');
      expect(await code(backend.biz.updateSettings(id, { prayerMinutes: 20 }))).toBe('forbidden');
      expect(await code(backend.biz.resubmit(id))).toBe('invalid');
      // the owner's other business is not touched
      expect((await backend.biz.myBusinesses()).find((b) => b.status === 'closed' && b.id !== id)).toBeUndefined();
    });

    test('settings round-trip, and out-of-range values are invalid', async () => {
      const { backend, businessId } = await make();
      const before = await backend.biz.getSettings(businessId);
      try {
        const after = await backend.biz.updateSettings(businessId, { prayerMinutes: 20 });
        expect(after.prayerMinutes).toBe(20);
        expect((await backend.biz.getSettings(businessId)).prayerMinutes).toBe(20);
        expect(await code(backend.biz.updateSettings(businessId, { prayerMinutes: 5 }))).toBe('invalid');
      } finally {
        await backend.biz.updateSettings(businessId, { prayerMinutes: before.prayerMinutes });
      }
    });

    test('home-visit settings round-trip, and out-of-range values are invalid', async () => {
      const { backend, businessId } = await make();
      const before = await backend.biz.getSettings(businessId);
      try {
        const after = await backend.biz.updateSettings(businessId, { homeRadiusKm: 7, homeFee: 12.5, homeTravelMin: 25 });
        expect(after).toMatchObject({ homeRadiusKm: 7, homeFee: 12.5, homeTravelMin: 25 });
        expect(await code(backend.biz.updateSettings(businessId, { homeRadiusKm: 0 }))).toBe('invalid');
        expect(await code(backend.biz.updateSettings(businessId, { homeFee: 501 }))).toBe('invalid');
        expect(await code(backend.biz.updateSettings(businessId, { homeTravelMin: 121 }))).toBe('invalid');
      } finally {
        await backend.biz.updateSettings(businessId, {
          homeRadiusKm: before.homeRadiusKm, homeFee: before.homeFee, homeTravelMin: before.homeTravelMin,
        });
      }
    });

    groupTest('group bookings: only an event service may take them', async () => {
      const { backend, businessId } = await make();
      const before = await backend.biz.getSettings(businessId);
      expect(typeof before.groupBookings).toBe('boolean');
      if (before.categorySlug !== 'event_service') {
        expect(await code(backend.biz.updateSettings(businessId, { groupBookings: true }))).toBe('invalid');
        return;
      }
      try {
        expect((await backend.biz.updateSettings(businessId, { groupBookings: !before.groupBookings })).groupBookings).toBe(!before.groupBookings);
      } finally {
        await backend.biz.updateSettings(businessId, { groupBookings: before.groupBookings });
      }
    });

    // Read only, so safe on a project without pet clinics too: other businesses read exactly what they did before.
    test('a business that is not a pet clinic has no licence and no size prices', async () => {
      const { backend, businessId } = await make();
      const settings = await backend.biz.getSettings(businessId);
      if (settings.categorySlug === 'pet_clinic') return;
      expect(settings.vetLicence).toBeNull();
      for (const s of await backend.biz.listServices(businessId)) expect(s.sizePrices).toBeNull();
    });

    petTest('outside a pet clinic a licence and size prices are refused', async () => {
      const { backend, businessId } = await make();
      const settings = await backend.biz.getSettings(businessId);
      if (settings.categorySlug === 'pet_clinic') return;
      expect(await code(backend.biz.updateSettings(businessId, { vetLicence: 'VET-123' }))).toBe('invalid');
      const [service] = (await backend.biz.listServices(businessId)).filter((x) => x.active);
      expect(await code(backend.biz.saveService(businessId, { ...service, sizePrices: { small: 10, medium: 20, large: 30 } }))).toBe('invalid');
    });

    recordTest('pet records: a business without a booking for the pet reads none and cannot add or correct one', async () => {
      const { backend, businessId } = await make();
      const pet = '00000000-0000-4000-8000-000000000000';
      const input = { kind: 'vaccine' as const, name: 'Rabies', givenOn: '2026-01-01' };
      expect(await backend.biz.clinicPetRecords(businessId, pet)).toEqual([]);
      expect(await code(backend.biz.saveClinicRecord(businessId, pet, input))).toBe('no_visit');
      expect(await code(backend.biz.saveClinicRecord(businessId, pet, { ...input, id: pet }))).toBe('not_found');
    });

    test('overlapping shifts on one day are refused', async () => {
      const { backend, businessId } = await make();
      const [staff] = (await backend.biz.listStaff(businessId)).filter((s) => s.active);
      expect(await code(backend.biz.setShifts(staff.id, 'regular', [
        { weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '11:00', end: '13:00' },
      ]))).toBe('shift_overlap');
    });

    test('a service is created, updated, booked by a walk-in, then refuses delete and is deactivated', async () => {
      const { backend, businessId } = await make();
      const settings = await backend.biz.getSettings(businessId);
      const [staff] = (await backend.biz.listStaff(businessId)).filter((s) => s.active);
      const nameAr = `[DEMO] contract ${Date.now()}`;
      const created = await backend.biz.saveService(businessId, {
        sectionId: staff.sectionId, nameAr, nameEn: '', durationMin: 30, bufferMin: 0, price: 50,
        sameGenderStaff: false, throughPrayer: false, needsRoom: false, staffIds: [staff.id],
      });
      expect(created).toMatchObject({ nameAr, price: 50, active: true, staffIds: [staff.id], homeVisit: false });
      expect(settings.sections.some((s) => s.id === created.sectionId)).toBe(true);
      const updated = await backend.biz.saveService(businessId, { ...created, price: 55, homeVisit: true });
      expect(updated.id).toBe(created.id);
      expect((await backend.biz.listServices(businessId)).find((s) => s.id === created.id)).toMatchObject({ price: 55, homeVisit: true });

      // a quiet minute far ahead, so a real calendar is not disturbed
      const start = new Date(Math.floor((Date.now() + 40 * 24 * HOUR) / (15 * 60_000)) * 15 * 60_000 + 3 * 60_000);
      const from = new Date(start.getTime() - HOUR).toISOString();
      const to = new Date(start.getTime() + HOUR).toISOString();
      const walkIn = await backend.biz.addWalkIn({ serviceId: created.id, staffId: staff.id, start: start.toISOString(), name: 'Contract' });
      try {
        const listed = (await backend.biz.bookings(businessId, from, to)).find((b) => b.id === walkIn);
        expect(listed).toMatchObject({ source: 'walk_in', status: 'confirmed', serviceId: created.id, staffId: staff.id, price: 55 });
        expect(await code(backend.biz.deleteService(created.id))).toBe('in_use');
      } finally {
        await backend.biz.setStatus(walkIn, 'cancelled_by_business');
        await backend.biz.setServiceActive(created.id, false);
      }
      expect((await backend.biz.bookings(businessId, from, to)).some((b) => b.id === walkIn)).toBe(false);
      expect((await backend.biz.bookings(businessId, from, to, { includeCancelled: true })).find((b) => b.id === walkIn)?.status)
        .toBe('cancelled_by_business');
      expect((await backend.biz.listServices(businessId)).find((s) => s.id === created.id)?.active).toBe(false);
    });

    test('a package is recorded for a client, listed with sessions left, and closed', async () => {
      const { backend, businessId } = await make();
      const [service] = (await backend.biz.listServices(businessId)).filter((x) => x.active);
      expect(await code(backend.biz.savePackage(businessId, { phone: '123', name: 'x', serviceId: service.id, sessions: 4 }))).toBe('invalid_phone');
      const id = await backend.biz.savePackage(businessId, { phone: '0500000102', name: 'عميل الباقة', serviceId: service.id, sessions: 4, note: '[DEMO] contract' });
      const listed = (await backend.biz.packages(businessId, '0500000102')).find((p) => p.id === id);
      expect(listed).toEqual(expect.objectContaining({ sessionsTotal: 4, sessionsLeft: 4, closed: false, serviceId: service.id }));
      await backend.biz.closePackage(id);
      expect((await backend.biz.packages(businessId)).find((p) => p.id === id)?.closed).toBe(true);
    });

    test('signed out, business data needs a session', async () => {
      const { backend, signOut } = await make();
      await signOut();
      expect(await code(backend.biz.myBusinesses())).toBe('auth_required');
    });

    venueTest('venues: a business that is not a venue has no venue config, refuses venue settings, and has no venue bookings', async () => {
      const { backend, businessId } = await make();
      const c = await backend.biz.venueConfig(businessId);
      expect(c).toMatchObject({ venueType: null, amenities: [], sessions: [], overrides: [], addons: [], terms: null });
      expect(c.sections.length).toBeGreaterThan(0);
      for (const s of c.sections) expect(s.capacity).toBeNull();
      expect(await code(backend.biz.saveVenueDetails(businessId, { venueType: 'hall', amenities: [] }))).toBe('invalid');
      expect(await code(backend.biz.saveVenueCapacity(c.sections[0].id, 100))).toBe('invalid');
      expect(await code(backend.biz.saveVenueSession(businessId, { nameAr: 'سهرة', nameEn: '', start: '19:00', end: '01:00' }))).toBe('invalid');
      expect(await code(backend.biz.publishVenueTerms(businessId, 'الشروط'))).toBe('invalid');
      const from = new Date();
      expect(await backend.biz.venueBookings(businessId, from.toISOString(), new Date(from.getTime() + 7 * 24 * HOUR).toISOString())).toEqual([]);
      expect(await code(backend.biz.setVenueBookingStatus('00000000-0000-4000-8000-000000000000', 'completed'))).toBe('not_found');
    });

    visitTest('site visits: a business that is not a venue has none to set and refuses them', async () => {
      const { backend, businessId } = await make();
      expect(await backend.biz.siteVisits(businessId)).toEqual({ supported: false, on: false, minutes: 30, staffIds: [] });
      const [someone] = await backend.biz.listStaff(businessId);
      expect(await code(backend.biz.setSiteVisits(businessId, { on: true, minutes: 30, staffIds: [someone.id] }))).toBe('invalid');
      expect(await code(backend.biz.setSiteVisits(businessId, { on: false, minutes: 30, staffIds: [] }))).toBe('invalid');
    });
  });
}
