import { DEMO_USER, fullDays } from '@/test/waitingDays';

import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 57 (0069), the demo's side: the same rules and codes as the database, held by the shared contract cases too. The demo has no
// job, so `myWaiting` says "a time opened" itself.
const NOW = new Date('2026-11-22T06:00:00Z'); // 09:00 in Riyadh
const FULL = '2026-11-23';
const OPEN_DAY = '2026-11-24';
const PHONE = '+966512345678';
const { ids } = SEED;
const Q = { serviceId: ids.barberHaircut, day: FULL, gender: 'male' as const };

async function setup(days: string[] = [FULL], owner = 'mine') {
  const storage = await fullDays(days, owner);
  const b = createDemoBackend({ now: () => NOW, storage });
  return { b, storage, signIn: async () => { await b.verifyCode(PHONE, '123456'); await b.updateProfile({ fullName: 'سارة', gender: 'male' }); } };
}
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; }
}

test('a full day is full, for a visitor too; a day with times, or a day that is over, is not', async () => {
  const { b } = await setup();
  expect(await b.dayIsFull(Q)).toBe(true);
  expect(await b.dayIsFull({ ...Q, staffId: ids.barberStaff2 })).toBe(true);
  expect(await b.dayIsFull({ ...Q, day: OPEN_DAY })).toBe(false);
  expect(await b.dayIsFull({ ...Q, day: '2026-11-21' })).toBe(false); // yesterday: closed, not full
  expect(await b.dayIsFull({ ...Q, day: '2027-03-01' })).toBe(false); // too far ahead
  expect(await b.dayIsFull({ ...Q, gender: 'female' })).toBe(false);  // not offered to her
  expect(await code(b.dayIsFull({ ...Q, day: '2026-02-30' }))).toBe('invalid');
});

test('the errors, and the same request twice is one', async () => {
  const { b, signIn } = await setup();
  expect(await code(b.waitForDay({ ...Q, forSelf: true }))).toBe('auth_required');
  await signIn();
  expect(await code(b.waitForDay({ ...Q, serviceId: 'nope', forSelf: true }))).toBe('invalid');
  expect(await code(b.waitForDay({ ...Q, day: 'x', forSelf: true }))).toBe('invalid');
  expect(await code(b.waitForDay({ ...Q, staffId: 'nope', forSelf: true }))).toBe('invalid');
  expect(await code(b.waitForDay({ ...Q, day: OPEN_DAY, forSelf: true }))).toBe('times_open');
  expect(await code(b.waitForDay({ ...Q, day: '2026-11-21', forSelf: true }))).toBe('not_full');
  const id = await b.waitForDay({ ...Q, forSelf: true });
  expect(await b.waitForDay({ ...Q, forSelf: true })).toBe(id);
  expect(await b.waitForDay({ ...Q, forSelf: false })).not.toBe(id);
  expect(await b.waitForDay({ ...Q, staffId: ids.barberStaff1, forSelf: true })).not.toBe(id);
  expect((await b.myWaiting()).length).toBe(3);
});

test('the eleventh open day is refused; stopping one gives the place back', async () => {
  const days = Array.from({ length: 11 }, (_, i) => new Date(Date.UTC(2026, 10, 23 + i)).toISOString().slice(0, 10));
  const { b, signIn } = await setup(days);
  await signIn();
  const first = await b.waitForDay({ ...Q, day: days[0], forSelf: true });
  for (const day of days.slice(1, 10)) await b.waitForDay({ ...Q, day, forSelf: true });
  expect(await code(b.waitForDay({ ...Q, day: days[10], forSelf: true }))).toBe('too_many_waiting');
  expect(await b.waitForDay({ ...Q, day: days[0], forSelf: true })).toBe(first); // a repeat still answers
  await b.stopWaiting(first);
  await b.waitForDay({ ...Q, day: days[10], forSelf: true });
});

test('my waiting: the soonest day first, with the names; "a time opened" once a time is free, and it stays', async () => {
  const { b, signIn } = await setup([FULL, '2026-11-25']);
  await signIn();
  const late = await b.waitForDay({ ...Q, day: '2026-11-25', forSelf: true });
  const soon = await b.waitForDay({ ...Q, staffId: ids.barberStaff2, forSelf: true });
  let rows = await b.myWaiting();
  expect(rows.map((r) => r.id)).toEqual([soon, late]);
  expect(rows[0]).toMatchObject({ businessId: ids.barber, serviceId: ids.barberHaircut, serviceNameEn: 'Haircut', staffId: ids.barberStaff2, staffName: 'محمد الحربي',
    day: FULL, gender: 'male', atHome: false, forSelf: true, told: false });
  expect(rows[1]).toMatchObject({ staffId: null, staffName: null, told: false });
  // the signed-in customer's own bookings free the first day's times, one staff member at a time
  await b.cancelBooking(`full-${FULL}-${ids.barberStaff1}`);
  rows = await b.myWaiting();
  expect(rows.map((r) => r.told)).toEqual([false, false]); // staff 2 is still booked on that day, and the one asked for
  await b.cancelBooking(`full-${FULL}-${ids.barberStaff2}`);
  expect((await b.myWaiting()).map((r) => r.told)).toEqual([true, false]);
  expect((await b.myWaiting()).map((r) => r.told)).toEqual([true, false]); // for good
});

test('once a time opened, asking again says so (times_open), and the told request stays listed until the day is over', async () => {
  const { b, signIn } = await setup();
  await signIn();
  const first = await b.waitForDay({ ...Q, forSelf: true });
  await b.cancelBooking(`full-${FULL}-${ids.barberStaff1}`);
  expect((await b.myWaiting()).map((r) => [r.id, r.told])).toEqual([[first, true]]);
  expect(await code(b.waitForDay({ ...Q, forSelf: true }))).toBe('times_open');
  expect((await b.myWaiting()).map((r) => [r.id, r.told])).toEqual([[first, true]]);
});

test('a day booked meanwhile (the same service, for the same person) is not listed', async () => {
  const { b, signIn } = await setup();
  await signIn();
  await b.waitForDay({ ...Q, forSelf: true });
  await b.waitForDay({ ...Q, forSelf: false });
  await b.cancelBooking(`full-${FULL}-${ids.barberStaff1}`);
  const slots = await b.slotsOnDate(Q);
  await b.createBooking({ serviceId: ids.barberHaircut, start: slots[0].start });
  // booked for themselves: that request goes; the one for a guest stays
  expect((await b.myWaiting()).map((r) => r.forSelf)).toEqual([false]);
});

test('stopping removes only one\'s own; deleting the account removes them all', async () => {
  const { b, signIn } = await setup();
  await signIn();
  const id = await b.waitForDay({ ...Q, forSelf: true });
  await b.stopWaiting('someone-elses');
  expect((await b.myWaiting()).length).toBe(1);
  await b.stopWaiting(id);
  expect(await b.myWaiting()).toEqual([]);
  await b.waitForDay({ ...Q, forSelf: true });
  await b.deleteAccount();
  await signIn();
  expect(await b.myWaiting()).toEqual([]);
});

test('the requests survive a restart of the app, and belong to the customer', async () => {
  const { b, storage, signIn } = await setup();
  await signIn();
  const id = await b.waitForDay({ ...Q, forSelf: true });
  const again = createDemoBackend({ now: () => NOW, storage });
  expect((await again.myWaiting()).map((r) => r.id)).toEqual([id]);
  expect(DEMO_USER).toBeTruthy();
});
