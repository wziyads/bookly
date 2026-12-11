import { backendContract } from '../backend.contract';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z');
const DAY = '2026-11-22';
const PHONE = '+966512345678';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => { m.set(k, v); },
  };
}

const fresh = (storage = memoryStorage()) => createDemoBackend({ now: () => NOW, storage });
const MALE = SEED.ids.barberFull;

backendContract('demo', async () => {
  const backend = fresh();
  return {
    backend, maleService: MALE, day: DAY,
    signIn: async () => { await backend.verifyCode(PHONE, '123456'); },
  };
}, { groups: true, pets: true, records: true, venues: true, visits: true, filters: true, reviewReports: true, businessReports: true, waiting: true, staffTitleEn: true });

describe('demo backend', () => {
  test('wrong code is bad_code', async () => {
    const b = fresh();
    await expect(b.verifyCode(PHONE, '000000')).rejects.toMatchObject({ code: 'bad_code' });
  });

  test('a fourth upcoming booking at one business is booking_limit', async () => {
    const b = fresh();
    await b.verifyCode(PHONE, '123456');
    await b.updateProfile({ fullName: 'Test', gender: 'male' });
    const slots = await b.slotsOnDate({ serviceId: MALE, day: DAY, gender: 'male' });
    // every second slot start (60 minutes apart) keeps the bookings clear of each other
    for (const i of [0, 1, 2]) await b.createBooking({ serviceId: MALE, start: slots[i * 2].start });
    await expect(b.createBooking({ serviceId: MALE, start: slots[6].start })).rejects.toMatchObject({ code: 'booking_limit' });
  });

  test('past bookings come 50 at a time, newest first, offset rows in (Plan 41)', async () => {
    const storage = memoryStorage();
    const a = fresh(storage);
    await a.verifyCode(PHONE, '123456');
    await a.updateProfile({ fullName: 'Test', gender: 'male' });
    const [first] = await a.slotsOnDate({ serviceId: MALE, day: DAY, gender: 'male' });
    await a.createBooking({ serviceId: MALE, start: first.start });
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const mine = raw.bookings[0];
    const DAYMS = 86_400_000;
    for (let i = 0; i < 120; i++) {
      const start = NOW.getTime() - (i + 2) * DAYMS;
      raw.bookings.push({ ...mine, id: `old-${i}`, status: 'completed', start: new Date(start).toISOString(), end: new Date(start + 1_800_000).toISOString(), busyFrom: undefined, busyUntil: undefined });
    }
    await storage.setItem('demo-state', JSON.stringify(raw));
    const b = fresh(storage);
    const p0 = await b.myBookings(false, 0);
    const p1 = await b.myBookings(false, 50);
    const p2 = await b.myBookings(false, 100);
    expect([p0.length, p1.length, p2.length]).toEqual([50, 50, 20]);
    expect(p0[0].id).toBe('old-0');
    expect(new Set([...p0, ...p1, ...p2].map((x) => x.id)).size).toBe(120);
    expect((await b.myBookings(true)).length).toBe(1);
  });

  test('session, profile and bookings survive a second backend over the same storage', async () => {
    const storage = memoryStorage();
    const a = fresh(storage);
    const session = await a.verifyCode(PHONE, '123456');
    await a.updateProfile({ fullName: 'Test', gender: 'male' });
    const [first] = await a.slotsOnDate({ serviceId: MALE, day: DAY, gender: 'male' });
    await a.createBooking({ serviceId: MALE, start: first.start });
    const b = fresh(storage);
    expect(await b.getSession()).toEqual(session);
    expect(await b.myBookings(true)).toHaveLength(1);
    await b.signOut();
    expect(await fresh(storage).getSession()).toBeNull();
  });

  describe('rules', () => {
    const I = SEED.ids;
    const signedIn = async (now = NOW) => {
      const b = createDemoBackend({ now: () => now, storage: memoryStorage() });
      await b.verifyCode(PHONE, '123456');
      await b.updateProfile({ fullName: 'Test', gender: 'male' });
      return b;
    };
    const firstStart = async (b: Awaited<ReturnType<typeof signedIn>>, serviceId: string) =>
      (await b.slotsOnDate({ serviceId, day: DAY, gender: 'male' }))[0].start;
    const guest = (name: string) => ({ name, gender: 'male' as const });

    test('invalid day and start reject with invalid', async () => {
      const b = await signedIn();
      await expect(b.slotsOnDate({ serviceId: MALE, day: 'tomorrow', gender: 'male' })).rejects.toMatchObject({ code: 'invalid' });
      await expect(b.createBooking({ serviceId: MALE, start: 'nope' })).rejects.toMatchObject({ code: 'invalid' });
    });

    test('unknown service is unavailable', async () => {
      const b = await signedIn();
      await expect(b.createBooking({ serviceId: '00000000-0000-0000-0000-000000000000', start: NOW.toISOString() }))
        .rejects.toMatchObject({ code: 'unavailable' });
    });

    // The demo has one account for every phone, so separate customers are separate guests of it.
    test('anyone: two bookings get different staff, a third is staff_busy, the slot disappears', async () => {
      const b = await signedIn();
      const start = await firstStart(b, I.barberHaircut);
      const a1 = await b.createBooking({ serviceId: I.barberHaircut, start, guest: guest('Ali') });
      const a2 = await b.createBooking({ serviceId: I.barberHaircut, start, guest: guest('Omar') });
      const names = (await b.myBookings(true)).filter((x) => [a1, a2].includes(x.id)).map((x) => x.staffName);
      expect(new Set(names).size).toBe(2);
      await expect(b.createBooking({ serviceId: I.barberHaircut, start, guest: guest('Fahad') })).rejects.toMatchObject({ code: 'staff_busy' });
      const slots = await b.slotsOnDate({ serviceId: I.barberHaircut, day: DAY, gender: 'male' });
      expect(slots.some((x) => x.start === start)).toBe(false);
    });

    test('a self booking still blocks an overlapping self booking after the profile is renamed', async () => {
      const b = await signedIn();
      const start = await firstStart(b, I.barberHaircut);
      await b.createBooking({ serviceId: I.barberHaircut, start });
      await b.updateProfile({ fullName: 'Renamed' });
      await expect(b.createBooking({ serviceId: I.barberFull, start })).rejects.toMatchObject({ code: 'person_busy' });
    });

    test('explicit staff: busy staff is staff_busy, a staff member who cannot do the service is staff_cannot', async () => {
      const b = await signedIn();
      const start = await firstStart(b, I.barberHaircut);
      await b.createBooking({ serviceId: I.barberHaircut, start, staffId: I.barberStaff1, guest: guest('Ali') });
      await expect(b.createBooking({ serviceId: I.barberHaircut, start, staffId: I.barberStaff1, guest: guest('Omar') }))
        .rejects.toMatchObject({ code: 'staff_busy' });
      await expect(b.createBooking({ serviceId: I.barberFull, start, staffId: I.barberStaff2, guest: guest('Omar') }))
        .rejects.toMatchObject({ code: 'staff_cannot' });
    });

    test('spa: same-gender rules', async () => {
      const b = await signedIn();
      const start = await firstStart(b, I.spaMen);
      await expect(b.createBooking({ serviceId: I.spaWomen, start })).rejects.toMatchObject({ code: 'gender_section' });
      // the female therapist is not in the men's section, so the rules give staff_cannot
      await expect(b.createBooking({ serviceId: I.spaMen, start, staffId: I.spaStaffWoman })).rejects.toMatchObject({ code: 'staff_cannot' });
      const slots = await b.slotsOnDate({ serviceId: I.spaMen, day: DAY, gender: 'male' });
      expect(slots.length).toBeGreaterThan(0);
      for (const s of slots) expect(s.staffIds).toEqual([I.spaStaffMan]);
    });

    test('time rules', async () => {
      const b = await signedIn();
      await expect(b.createBooking({ serviceId: MALE, start: NOW.toISOString() })).rejects.toMatchObject({ code: 'too_soon' });
      const slots = await b.slotsOnDate({ serviceId: MALE, day: DAY, gender: 'male' });
      const starts = slots.map((s) => s.start);
      expect(starts[starts.length - 1]).toBe('2026-11-22T19:00:00.000Z'); // 22:00 Riyadh
      expect(starts).not.toContain('2026-11-22T19:30:00.000Z');
      // Riyadh is UTC+3 with whole-hour offset, so UTC minutes are Riyadh minutes
      for (const s of starts) expect(new Date(s).getUTCMinutes() % 30).toBe(0);
    });

    test('search by day lists only businesses with a slot that day', async () => {
      const late = await signedIn(new Date('2026-11-22T20:30:00Z')); // 23:30 Riyadh
      expect(await late.searchBusinesses({ gender: 'male', day: DAY })).toEqual([]);
      expect((await late.searchBusinesses({ gender: 'male', day: '2026-11-23' })).length).toBeGreaterThan(0);
      await expect(late.searchBusinesses({ day: DAY })).rejects.toMatchObject({ code: 'gender_required' });
      await expect(late.searchBusinesses({ gender: 'male', day: 'x' })).rejects.toMatchObject({ code: 'invalid' });
    });

    test('booking ids differ from business ids', async () => {
      const b = await signedIn();
      const id = await b.createBooking({ serviceId: MALE, start: await firstStart(b, MALE) });
      expect(SEED.BUSINESSES.map((x) => x.id)).not.toContain(id);
    });

    test('returned data is a copy of the seed', async () => {
      const b = await signedIn();
      const one = await b.getBusiness(I.barber);
      one.nameEn = 'Changed';
      one.services[0].price = 1;
      (await b.listCities())[0].nameEn = 'X';
      (await b.searchBusinesses({}))[0].nameEn = 'Y';
      const again = await b.getBusiness(I.barber);
      expect(again.nameEn).not.toBe('Changed');
      expect(again.services[0].price).toBe(30);
      expect((await b.listCities())[0].nameEn).toBe('Buraydah');
      expect((await b.searchBusinesses({}))[0].nameEn).not.toBe('Y');
    });

    test('a throwing auth listener does not break sign-in', async () => {
      const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
      b.onAuthChange(() => { throw new Error('boom'); });
      await expect(b.verifyCode(PHONE, '123456')).resolves.toMatchObject({ phone: PHONE });
      await expect(b.signOut()).resolves.toBeUndefined();
    });
  });
});

describe('demo discovery', () => {
  test('search by name ignores Arabic spelling differences and works in English', async () => {
    const b = fresh();
    expect((await b.searchBusinesses({ query: 'اناقه' })).map((x) => x.id)).toEqual([SEED.ids.barber]);
    expect((await b.searchBusinesses({ query: 'waha' })).map((x) => x.id)).toEqual([SEED.ids.spa]);
    expect(await b.searchBusinesses({ query: 'اناقه', category: 'spa' })).toEqual([]);
    expect((await b.searchBusinesses({})).every((x) => x.coverPath === null)).toBe(true);
  });

  test('the earliest free time is the first slot of the first day that has one, per section', async () => {
    const b = fresh();
    const got = await b.nextFreeSlots([SEED.ids.spa, SEED.ids.events], 'female');
    const first = (await b.slotsOnDate({ serviceId: SEED.ids.spaWomen, day: DAY, gender: 'female' }))[0];
    expect(got[SEED.ids.spa]).toBe(first.start);
    expect(Object.keys(got).sort()).toEqual([SEED.ids.events, SEED.ids.spa].sort());
    expect(await b.nextFreeSlots([SEED.ids.events], 'male')).toEqual({});
    expect(await b.nextFreeSlots([], 'male')).toEqual({});
  });
});
