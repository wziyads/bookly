import type { NewBusiness } from '../bizTypes';
import type { GroupPerson, GroupQuery } from '../types';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-11-22T06:00:00Z'); // 09:00 in Riyadh
const TODAY = '2026-11-22';
const TOMORROW = '2026-11-23';
const PHONE = '+966512345678';
const I = SEED.ids;

const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
async function customer(storage = memoryStorage()) {
  const b = createDemoBackend({ now: () => NOW, storage });
  await b.verifyCode(PHONE, '123456');
  await b.updateProfile({ fullName: 'سارة', gender: 'female' });
  return b;
}
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`).toISOString();
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}
const guest = (serviceId: string, name: string, gender: GroupPerson['gender'] = 'female'): GroupPerson => ({ serviceId, name, gender, self: false });
const me = (serviceId: string): GroupPerson => ({ serviceId, name: '', gender: 'female', self: true });
const query = (o: Partial<GroupQuery> = {}): GroupQuery => ({
  businessId: I.events, day: TOMORROW, arrangement: 'together',
  people: [{ serviceId: I.bridal, gender: 'female' }, { serviceId: I.evening, gender: 'female' }], ...o,
});

describe('demo group bookings: times', () => {
  test('the make-up artist takes groups, with two staff for each service; the barber does not', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    const events = await b.getBusiness(I.events);
    expect(events.groupBookings).toBe(true);
    expect(events.services.map((s) => s.id)).toEqual([I.bridal, I.evening]);
    for (const s of events.services) expect(events.staff.filter((m) => m.serviceIds.includes(s.id)).length).toBeGreaterThanOrEqual(2);
    expect((await b.getBusiness(I.barber)).groupBookings).toBe(false);
  });

  test('refusals: a bad arrangement, day or number of people; a business without groups; another business\'s service', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    const one = { serviceId: I.evening, gender: 'female' as const };
    expect(await code(b.groupSlots(query({ arrangement: 'all' as never })))).toBe('invalid');
    expect(await code(b.groupSlots(query({ day: '2026-02-30' })))).toBe('invalid');
    expect(await code(b.groupSlots(query({ people: [one] })))).toBe('invalid');
    expect(await code(b.groupSlots(query({ people: Array(7).fill(one) })))).toBe('invalid');
    expect(await code(b.groupSlots(query({
      businessId: I.barber, people: [{ serviceId: I.barberHaircut, gender: 'male' }, { serviceId: I.barberBeard, gender: 'male' }],
    })))).toBe('group_unavailable');
    expect(await code(b.groupSlots(query({ people: [one, { serviceId: I.barberHaircut, gender: 'female' }] })))).toBe('invalid');
  });

  test('together: everyone starts at once with a different staff member, so two staff cannot take three people', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    const two = await b.groupSlots(query());
    expect(two[0]).toBe(at(TOMORROW, '09:00'));
    expect(two[two.length - 1]).toBe(at(TOMORROW, '20:00')); // the 3-hour bridal make-up still ends by 23:00
    expect(two).toEqual([...two].sort());
    const three = query({ people: [...query().people, { serviceId: I.evening, gender: 'female' }] });
    expect(await b.groupSlots(three)).toEqual([]);
  });

  test('one after another: the first starts at the time, each next one when the previous one ends', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    const starts = await b.groupSlots(query({
      arrangement: 'sequence',
      people: [{ serviceId: I.bridal, gender: 'female' }, { serviceId: I.evening, gender: 'female' }, { serviceId: I.evening, gender: 'female' }],
    }));
    // 180 + 90 + 90 minutes must end by 23:00
    expect(starts[starts.length - 1]).toBe(at(TOMORROW, '17:00'));
    // today the notice counts: 09:00 is too soon
    const today = await b.groupSlots(query({ day: TODAY, arrangement: 'sequence' }));
    expect(today[0]).toBe(at(TODAY, '09:30'));
  });

  test('gender per person: a man for a women-only service, or a person without a gender, gets no time', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    expect(await b.groupSlots(query({ people: [{ serviceId: I.bridal, gender: 'female' }, { serviceId: I.evening, gender: 'male' }] }))).toEqual([]);
    expect(await b.groupSlots(query({ people: [{ serviceId: I.bridal, gender: 'female' }, { serviceId: I.evening, gender: null }] }))).toEqual([]);
  });

  test('a staff member already booked takes away that time together, but not one after another', async () => {
    const b = await customer();
    await b.createBooking({ serviceId: I.evening, start: at(TOMORROW, '12:00'), staffId: I.eventsStaff });
    expect(await b.groupSlots(query())).not.toContain(at(TOMORROW, '12:00'));
    expect(await b.groupSlots(query({ arrangement: 'sequence' }))).toContain(at(TOMORROW, '12:00'));
  });
});

describe('demo group bookings: booking', () => {
  test('signed out is auth_required', async () => {
    const b = createDemoBackend({ now: () => NOW, storage: memoryStorage() });
    expect(await code(b.createGroupBooking({ businessId: I.events, start: at(TOMORROW, '10:00'), arrangement: 'together', people: [guest(I.bridal, 'ريم'), guest(I.evening, 'نورة')] })))
      .toBe('auth_required');
  });

  test('together: one row per person at the same start, each with a different staff member, the group on every row', async () => {
    const b = await customer();
    const start = at(TOMORROW, '10:00');
    const id = await b.createGroupBooking({ businessId: I.events, start, arrangement: 'together', people: [me(I.bridal), guest(I.evening, 'نورة')], notes: 'بوابة ٢' });
    const rows = (await b.myBookings(true)).filter((r) => r.groupId === id);
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ groupSize: 2, groupArrangement: 'together', start, status: 'confirmed', notes: 'بوابة ٢' });
    expect(rows.find((r) => r.forSelf)).toMatchObject({ personName: 'سارة', serviceNameEn: 'Bridal makeup', price: 1500 });
    expect(rows.find((r) => !r.forSelf)).toMatchObject({ personName: 'نورة', serviceNameEn: 'Evening makeup', price: 400 });
    expect(new Set(rows.map((r) => r.staffName)).size).toBe(2);
    expect(await b.groupSlots(query())).not.toContain(start);
  });

  test('one after another: the next person starts when the previous one ends; single bookings say they are not in a group', async () => {
    const b = await customer();
    const id = await b.createGroupBooking({ businessId: I.events, start: at(TOMORROW, '10:00'), arrangement: 'sequence', people: [guest(I.evening, 'ريم'), guest(I.evening, 'نورة')] });
    const rows = (await b.myBookings(true)).filter((r) => r.groupId === id).sort((x, y) => x.start.localeCompare(y.start));
    expect(rows.map((r) => [r.personName, r.start])).toEqual([['ريم', at(TOMORROW, '10:00')], ['نورة', at(TOMORROW, '11:30')]]);
    expect(rows[0]).toMatchObject({ groupSize: 2, groupArrangement: 'sequence' });
    const single = await b.createBooking({ serviceId: I.bridal, start: at(TOMORROW, '15:00') });
    expect((await b.myBookings(true)).find((r) => r.id === single)).toMatchObject({ groupId: null, groupSize: null, groupArrangement: null });
  });

  test('refusals, in the order the database checks them, and nothing is stored', async () => {
    const b = await customer();
    const start = at(TOMORROW, '10:00');
    const book = (people: GroupPerson[], o: { start?: string; arrangement?: 'together' | 'sequence'; notes?: string; businessId?: string } = {}) =>
      code(b.createGroupBooking({ businessId: o.businessId ?? I.events, start: o.start ?? start, arrangement: o.arrangement ?? 'together', people, notes: o.notes }));
    expect(await book([guest(I.bridal, 'ريم')])).toBe('invalid');
    expect(await book([guest(I.barberHaircut, 'Omar', 'male'), guest(I.barberBeard, 'Ali', 'male')], { businessId: I.barber })).toBe('group_unavailable');
    expect(await book([me(I.bridal), me(I.evening)])).toBe('invalid');
    expect(await book([me(I.bridal), guest(I.evening, '  ')])).toBe('name_required');
    expect(await book([me(I.bridal), guest(I.evening, 'س'.repeat(81))])).toBe('too_long');
    expect(await book([me(I.bridal), guest(I.evening, 'نورة')], { notes: 'م'.repeat(501) })).toBe('too_long');
    expect(await book([guest(I.bridal, 'Noura'), guest(I.evening, ' noura ')])).toBe('duplicate');
    expect(await book([me(I.bridal), guest(I.evening, 'سارة')])).toBe('duplicate');
    expect(await book([me(I.bridal), guest(I.evening, 'عمر', 'male')])).toBe('gender_section');
    expect(await book([me(I.bridal), guest(I.evening, 'نورة')], { start: at(TOMORROW, '10:15') })).toBe('off_grid');
    expect(await book([me(I.bridal), guest(I.evening, 'نورة')], { start: at(TODAY, '09:00') })).toBe('too_soon');
    expect(await book([me(I.bridal), guest(I.evening, 'نورة')], { start: at(TOMORROW, '21:00') })).toBe('not_on_shift');
    expect(await book([me(I.evening), guest(I.evening, 'نورة'), guest(I.evening, 'ريم')])).toBe('staff_busy');
    expect(await b.myBookings(true)).toEqual([]);
    await b.updateProfile({ gender: null });
    expect(await book([me(I.bridal), guest(I.evening, 'نورة')])).toBe('gender_required');
  });

  test('together needs a different free staff member for everyone: one busy staff member is staff_busy', async () => {
    const b = await customer();
    await b.createBooking({ serviceId: I.evening, start: at(TOMORROW, '10:00'), staffId: I.eventsStaff, guest: { name: 'هيا', gender: 'female' } });
    expect(await code(b.createGroupBooking({ businessId: I.events, start: at(TOMORROW, '10:00'), arrangement: 'together', people: [me(I.bridal), guest(I.evening, 'نورة')] })))
      .toBe('staff_busy');
  });

  test('a group counts once towards the three-booking limit, for groups and single bookings alike', async () => {
    const b = await customer();
    await b.createGroupBooking({ businessId: I.events, start: at(TOMORROW, '09:00'), arrangement: 'sequence', people: [me(I.evening), guest(I.evening, 'نورة'), guest(I.evening, 'ريم')] });
    await b.createBooking({ serviceId: I.bridal, start: at('2026-11-24', '10:00') });
    await b.createBooking({ serviceId: I.bridal, start: at('2026-11-25', '10:00') });
    expect(await code(b.createGroupBooking({ businessId: I.events, start: at('2026-11-26', '10:00'), arrangement: 'together', people: [me(I.evening), guest(I.evening, 'هيا')] })))
      .toBe('booking_limit');
    expect(await code(b.createBooking({ serviceId: I.bridal, start: at('2026-11-26', '10:00') }))).toBe('booking_limit');
  });

  test('a person already booked at their time is person_busy: the booker, or a guest by name', async () => {
    const b = await customer();
    await b.createBooking({ serviceId: I.evening, start: at(TOMORROW, '12:00') });
    await b.createBooking({ serviceId: I.evening, start: at(TOMORROW, '18:00'), guest: { name: 'نورة', gender: 'female' } });
    const group = (start: string, people: GroupPerson[]) => code(b.createGroupBooking({ businessId: I.events, start, arrangement: 'together', people }));
    expect(await group(at(TOMORROW, '12:00'), [me(I.evening), guest(I.evening, 'هيا')])).toBe('person_busy');
    expect(await group(at(TOMORROW, '17:00'), [guest(I.bridal, ' نورة '), guest(I.evening, 'هيا')])).toBe('person_busy');
    expect(await group(at(TOMORROW, '15:00'), [guest(I.evening, 'نورة'), guest(I.evening, 'هيا')])).toBe('resolved');
  });

  test('cancelling any person cancels every upcoming person of the group', async () => {
    const b = await customer();
    const id = await b.createGroupBooking({ businessId: I.events, start: at(TOMORROW, '10:00'), arrangement: 'together', people: [me(I.bridal), guest(I.evening, 'نورة')] });
    const rows = (await b.myBookings(true)).filter((r) => r.groupId === id);
    await b.cancelBooking(rows.find((r) => !r.forSelf)!.id);
    expect(await b.myBookings(true)).toEqual([]);
    const past = (await b.myBookings(false)).filter((r) => r.groupId === id);
    expect(past.map((r) => r.status)).toEqual(['cancelled_by_customer', 'cancelled_by_customer']);
  });

  test('a visited group is one booking to review', async () => {
    const storage = memoryStorage();
    const b = await customer(storage);
    const id = await b.createGroupBooking({ businessId: I.events, start: at(TOMORROW, '10:00'), arrangement: 'together', people: [me(I.bridal), guest(I.evening, 'نورة')] });
    const later = createDemoBackend({ now: () => new Date('2026-11-24T06:00:00Z'), storage });
    const rows = (await later.myBookings(false)).filter((r) => r.groupId === id);
    const reviewable = await later.reviewableBookings();
    expect(reviewable.filter((x) => rows.some((r) => r.id === x))).toHaveLength(1);
    await later.submitReview(reviewable[0], 5, '');
    const other = rows.find((r) => r.id !== reviewable[0])!;
    expect(await later.reviewableBookings()).toEqual([]);
    expect(await code(later.submitReview(other.id, 4, ''))).toBe('already_reviewed');
  });
});

describe('demo group bookings: business side', () => {
  const OWNER_PHONE = '+966512345679';
  const EVENTS: NewBusiness = {
    nameAr: 'مكياج التجربة', nameEn: '', categorySlug: 'event_service', cityId: I.buraydah, serves: 'women',
    crNumber: '1010123456', district: '', address: '', phone: '',
  };
  async function owner(input: Partial<NewBusiness> = {}, storage = memoryStorage()) {
    const backend = createDemoBackend({ now: () => NOW, storage });
    await backend.verifyCode(OWNER_PHONE, '123456');
    await backend.updateProfile({ fullName: 'Owner', gender: 'female' });
    const businessId = await backend.biz.registerBusiness({ ...EVENTS, ...input });
    return { backend, businessId, storage };
  }

  test('group bookings are off by default and only event services may turn them on', async () => {
    const events = await owner();
    expect((await events.backend.biz.getSettings(events.businessId)).groupBookings).toBe(false);
    expect((await events.backend.biz.updateSettings(events.businessId, { groupBookings: true })).groupBookings).toBe(true);
    expect((await events.backend.biz.getSettings(events.businessId)).groupBookings).toBe(true);
    const barber = await owner({ categorySlug: 'barber', serves: 'men' });
    expect(await code(barber.backend.biz.updateSettings(barber.businessId, { groupBookings: true }))).toBe('invalid');
    expect(await code(barber.backend.biz.updateSettings(barber.businessId, { groupBookings: false }))).toBe('resolved');
  });

  test('the calendar shows each person of a group with its size; cancelling one person cancels the upcoming group', async () => {
    const { backend, businessId, storage } = await owner();
    const from = '2026-11-21T21:00:00.000Z';
    const to = '2026-11-23T21:00:00.000Z';
    const before = await backend.biz.bookings(businessId, from, to);
    for (const r of before) expect(r).toMatchObject({ groupId: null, groupSize: null });
    // Demo business mode has no customer side: tie the two upcoming sample visits into one group in the stored state.
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const upcoming = raw.biz.bookings.filter((k: { status: string; source: string }) => k.status === 'confirmed' && k.source === 'app');
    expect(upcoming).toHaveLength(2);
    for (const k of upcoming) k.groupId = 'group-1';
    await storage.setItem('demo-state', JSON.stringify(raw));
    const again = createDemoBackend({ now: () => NOW, storage });
    const rows = (await again.biz.bookings(businessId, from, to)).filter((r) => r.groupId === 'group-1');
    expect(rows.map((r) => r.groupSize)).toEqual([2, 2]);
    await again.biz.setStatus(rows[1].id, 'cancelled_by_business');
    const after = (await again.biz.bookings(businessId, from, to, { includeCancelled: true })).filter((r) => r.groupId === 'group-1');
    expect(after.map((r) => r.status)).toEqual(['cancelled_by_business', 'cancelled_by_business']);
  });

  test('a staff member cancelling a group cancels only their own people', async () => {
    const { businessId, storage } = await owner();
    const from = '2026-11-21T21:00:00.000Z';
    const to = '2026-11-23T21:00:00.000Z';
    const raw = JSON.parse((await storage.getItem('demo-state'))!);
    const team = raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId);
    const upcoming = raw.biz.bookings.filter((k: { status: string; source: string }) => k.status === 'confirmed' && k.source === 'app');
    expect(upcoming).toHaveLength(2);
    if (team.length < 2) { const extra = { ...team[0], id: 'staff-extra', profileId: null }; raw.biz.staff.push(extra); team.push(extra); }
    upcoming.forEach((k: { groupId: string; staffId: string }, i: number) => { k.groupId = 'group-1'; k.staffId = team[i].id; });
    const biz = raw.biz.businesses.find((b: { id: string }) => b.id === businessId);
    team[0].profileId = biz.ownerId; // the signed-in user becomes a staff member, no longer the owner
    biz.ownerId = '00000000-0000-4000-8000-0000000000aa';
    await storage.setItem('demo-state', JSON.stringify(raw));
    const again = createDemoBackend({ now: () => NOW, storage });
    await again.biz.setStatus(upcoming[0].id, 'cancelled_by_business');
    const after = (await again.biz.bookings(businessId, from, to, { includeCancelled: true })).filter((r) => r.groupId === 'group-1');
    expect(after.map((r) => r.status).sort()).toEqual(['cancelled_by_business', 'confirmed']);
  });
});
