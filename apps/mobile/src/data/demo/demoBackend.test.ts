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
});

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
    // every third slot start keeps the 60-minute bookings clear of each other
    for (const i of [0, 1, 2]) await b.createBooking({ serviceId: MALE, start: slots[i * 2].start });
    await expect(b.createBooking({ serviceId: MALE, start: slots[6].start })).rejects.toMatchObject({ code: 'booking_limit' });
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
});
