import type { NewBusiness } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z'); // 09:00 in Riyadh
const TOMORROW = '2026-11-23';
const PHONE = '+966512345678';
const I = SEED.ids;
const NEAR = { lat: 26.335, lng: 43.98, address: ' حي الريان، شارع ١٢ ' }; // about 1 km from the barber
const RIYADH_CITY = { lat: 24.71, lng: 46.67, address: 'الرياض' };

const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function customer() {
  const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
  await b.verifyCode(PHONE, '123456');
  await b.updateProfile({ fullName: 'Test', gender: 'male' });
  return b;
}
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`).toISOString();
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}

describe('demo home visits for customers', () => {
  test('the sample barber and make-up artist offer them for some services; the spa does not', async () => {
    const b = await customer();
    const barber = await b.getBusiness(I.barber);
    expect(barber).toMatchObject({ homeVisits: true, homeFee: 25, homeRadiusKm: 10 });
    expect(barber.services.find((s) => s.id === I.barberFull)?.homeVisit).toBe(true);
    expect(barber.services.find((s) => s.id === I.barberHaircut)?.homeVisit).toBe(false);
    expect((await b.getBusiness(I.events)).services[0].homeVisit).toBe(true);
    expect(await b.getBusiness(I.spa)).toMatchObject({ homeVisits: false });
  });

  test('home slots leave room for the trip there before the shift starts and the trip back before it ends', async () => {
    const b = await customer();
    const shop = await b.slotsOnDate({ serviceId: I.barberFull, day: TOMORROW, gender: 'male' });
    const home = await b.slotsOnDate({ serviceId: I.barberFull, day: TOMORROW, gender: 'male', atHome: true });
    expect(shop[0].start).toBe(at(TOMORROW, '09:00'));
    expect(home[0].start).toBe(at(TOMORROW, '09:30'));
    expect(shop[shop.length - 1].start).toBe(at(TOMORROW, '22:00'));
    expect(home[home.length - 1].start).toBe(at(TOMORROW, '21:30'));
    // Today the notice counts from when the staff member has to leave.
    const today = await b.slotsOnDate({ serviceId: I.barberFull, day: '2026-11-22', gender: 'male', atHome: true });
    expect(today[0].start).toBe(at('2026-11-22', '10:00'));
  });

  test('a service or business that does not offer home visits has no home slots', async () => {
    const b = await customer();
    expect(await b.slotsOnDate({ serviceId: I.barberHaircut, day: TOMORROW, gender: 'male', atHome: true })).toEqual([]);
    expect(await b.slotsOnDate({ serviceId: I.spaMen, day: TOMORROW, gender: 'male', atHome: true })).toEqual([]);
  });

  test('a booking carries its business category', async () => {
    const b = await customer();
    const id = await b.createBooking({ serviceId: I.barberHaircut, start: at(TOMORROW, '18:00') });
    expect((await b.myBookings(true)).find((x) => x.id === id)?.categorySlug).toBe('barber');
  });

  test('a home visit is stored with the travel fee and the address, at the service price', async () => {
    const b = await customer();
    const start = at(TOMORROW, '12:00');
    const id = await b.createBooking({ serviceId: I.barberFull, start, home: NEAR });
    const [mine] = (await b.myBookings(true)).filter((x) => x.id === id);
    expect(mine).toMatchObject({ atHome: true, travelFee: 25, homeAddress: 'حي الريان، شارع ١٢', price: 60 });
    const shopId = await b.createBooking({ serviceId: I.barberHaircut, start: at(TOMORROW, '18:00') });
    expect((await b.myBookings(true)).find((x) => x.id === shopId)).toMatchObject({ atHome: false, travelFee: 0, homeAddress: null });
  });

  test('the trip there and back blocks the staff member for visits at the business', async () => {
    const b = await customer();
    await b.createBooking({ serviceId: I.barberFull, start: at(TOMORROW, '12:00'), staffId: I.barberStaff1, home: NEAR });
    const free = (await b.slotsOnDate({ serviceId: I.barberHaircut, day: TOMORROW, gender: 'male', staffId: I.barberStaff1 })).map((s) => s.start);
    expect(free).toContain(at(TOMORROW, '11:00'));
    for (const t of ['11:30', '12:00', '13:00']) expect(free).not.toContain(at(TOMORROW, t));
    expect(free).toContain(at(TOMORROW, '13:30'));
    expect(await code(b.createBooking({ serviceId: I.barberHaircut, start: at(TOMORROW, '11:30'), staffId: I.barberStaff1, guest: { name: 'Omar', gender: 'male' } })))
      .toBe('staff_busy');
  });

  test('refusals, in the order the database checks them', async () => {
    const b = await customer();
    const start = at(TOMORROW, '12:00');
    expect(await code(b.createBooking({ serviceId: I.barberHaircut, start, home: NEAR }))).toBe('home_unavailable');
    expect(await code(b.createBooking({ serviceId: I.spaMen, start, home: NEAR }))).toBe('home_unavailable');
    expect(await code(b.createBooking({ serviceId: I.barberFull, start, home: { ...NEAR, address: '  ' } }))).toBe('address_required');
    expect(await code(b.createBooking({ serviceId: I.barberFull, start, home: { ...NEAR, address: 'س'.repeat(301) } }))).toBe('too_long');
    expect(await code(b.createBooking({ serviceId: I.barberFull, start, home: { ...NEAR, lat: 91 } }))).toBe('invalid');
    expect(await code(b.createBooking({ serviceId: I.barberFull, start, home: RIYADH_CITY }))).toBe('out_of_area');
    expect(await b.myBookings(true)).toEqual([]);
  });

  test('the area is the business\'s own radius, measured as the database does', async () => {
    const b = await customer();
    const barber = SEED.BUSINESSES.find((x) => x.id === I.barber)!;
    const { homeRadiusKm } = barber;
    barber.homeRadiusKm = 1; // NEAR is about 1.1 km away
    try {
      expect(await code(b.createBooking({ serviceId: I.barberFull, start: at(TOMORROW, '12:00'), home: NEAR }))).toBe('out_of_area');
      barber.homeRadiusKm = 2;
      expect(await code(b.createBooking({ serviceId: I.barberFull, start: at(TOMORROW, '12:00'), home: NEAR }))).toBe('resolved');
    } finally {
      barber.homeRadiusKm = homeRadiusKm;
    }
  });

  test('a home visit is busy from when the staff member leaves, and the cancel window counts from then', async () => {
    const storage = memoryStorage();
    const b = createDemoBackend({ now: () => NOW, storage });
    await b.verifyCode(PHONE, '123456');
    await b.updateProfile({ fullName: 'Test', gender: 'male' });
    const today = '2026-11-22';
    const home = await b.createBooking({ serviceId: I.barberFull, start: at(today, '11:00'), staffId: I.barberStaff1, home: NEAR });
    const shop = await b.createBooking({ serviceId: I.barberHaircut, start: at(today, '11:30'), staffId: I.barberStaff2, guest: { name: 'Omar', gender: 'male' } });
    const later = await b.createBooking({ serviceId: I.barberFull, start: at(TOMORROW, '12:00'), home: NEAR });
    const mine = await b.myBookings(true);
    const row = (id: string) => mine.find((x) => x.id === id)!;
    // at 09:00 with a 2-hour window: leaving at 10:30 for the 11:00 home visit is inside it; the shop visit at 11:30 is not
    expect(row(home)).toMatchObject({ busyFrom: at(today, '10:30'), lateCancel: true });
    expect(row(shop)).toMatchObject({ busyFrom: at(today, '11:30'), lateCancel: false });
    expect(row(later)).toMatchObject({ busyFrom: at(TOMORROW, '11:30'), lateCancel: false });

    // at 10:45 the staff member has left for the home visit; the shop visit may still be cancelled
    const at1045 = createDemoBackend({ now: () => new Date(at(today, '10:45')), storage });
    expect(await code(at1045.cancelBooking(home))).toBe('too_late');
    expect(await code(at1045.cancelBooking(shop))).toBe('resolved');
    expect((await at1045.myBookings(true)).find((x) => x.id === home)?.status).toBe('confirmed');
  });

  test('a business without its location cannot take home visits', async () => {
    const b = await customer();
    const barber = SEED.BUSINESSES.find((x) => x.id === I.barber)!;
    const { lat } = barber;
    barber.lat = null;
    try {
      expect(await code(b.createBooking({ serviceId: I.barberFull, start: at(TOMORROW, '12:00'), home: { ...NEAR, address: '' } }))).toBe('no_location');
      expect(await b.slotsOnDate({ serviceId: I.barberFull, day: TOMORROW, gender: 'male', atHome: true })).toEqual([]);
    } finally {
      barber.lat = lat;
    }
  });
});

describe('demo home visits for businesses', () => {
  const BARBER: NewBusiness = {
    nameAr: 'صالون التجربة', nameEn: '', categorySlug: 'barber', cityId: I.buraydah, serves: 'men',
    crNumber: '1010123456', district: '', address: '', phone: '',
  };
  async function owner(input: Partial<NewBusiness> = {}) {
    const backend = await customer();
    const businessId = await backend.biz.registerBusiness({ ...BARBER, ...input });
    return { backend, businessId };
  }

  test('settings: off by default with 10 km, no fee and 30 minutes; they round-trip within range', async () => {
    const { backend, businessId } = await owner();
    expect(await backend.biz.getSettings(businessId)).toMatchObject({ homeVisits: false, homeRadiusKm: 10, homeFee: 0, homeTravelMin: 30 });
    const after = await backend.biz.updateSettings(businessId, { homeVisits: true, homeRadiusKm: 5, homeFee: 15.5, homeTravelMin: 20 });
    expect(after).toMatchObject({ homeVisits: true, homeRadiusKm: 5, homeFee: 15.5, homeTravelMin: 20 });
    for (const bad of [{ homeRadiusKm: 0 }, { homeRadiusKm: 51 }, { homeRadiusKm: 2.5 }, { homeFee: -1 }, { homeFee: 501 },
      { homeTravelMin: -1 }, { homeTravelMin: 121 }, { homeTravelMin: 1.5 }]) {
      expect(await code(backend.biz.updateSettings(businessId, bad))).toBe('invalid');
    }
    expect(await backend.biz.getSettings(businessId)).toMatchObject({ homeRadiusKm: 5, homeFee: 15.5, homeTravelMin: 20 });
  });

  test('only barbers and event services may turn them on', async () => {
    const spa = await owner({ categorySlug: 'spa', serves: 'both' });
    expect(await code(spa.backend.biz.updateSettings(spa.businessId, { homeVisits: true }))).toBe('invalid');
    expect(await code(spa.backend.biz.updateSettings(spa.businessId, { homeFee: 10 }))).toBe('resolved');
    const events = await owner({ categorySlug: 'event_service', serves: 'women' });
    expect((await events.backend.biz.updateSettings(events.businessId, { homeVisits: true })).homeVisits).toBe(true);
  });

  test('a service is offered at home when the owner says so; leaving the switch out keeps it', async () => {
    const { backend, businessId } = await owner();
    const [first] = await backend.biz.listServices(businessId);
    expect(first.homeVisit).toBe(false);
    const on = await backend.biz.saveService(businessId, { ...first, homeVisit: true });
    expect(on.homeVisit).toBe(true);
    const { homeVisit: _h, ...withoutSwitch } = on;
    expect((await backend.biz.saveService(businessId, { ...withoutSwitch, price: 99 })).homeVisit).toBe(true);
    const created = await backend.biz.saveService(businessId, { ...withoutSwitch, id: undefined, nameAr: 'خدمة جديدة' });
    expect(created.homeVisit).toBe(false);
  });

  test('calendar rows say a sample visit is at the business, with no fee or address', async () => {
    const { backend, businessId } = await owner();
    const rows = await backend.biz.bookings(businessId, '2026-11-21T21:00:00.000Z', '2026-11-23T21:00:00.000Z');
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r).toMatchObject({ atHome: false, travelFee: 0, homeAddress: null, homeLat: null, homeLng: null });
  });
});
