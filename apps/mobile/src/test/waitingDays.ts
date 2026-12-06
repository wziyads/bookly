import type { StoredBooking } from '@/data/demo/rules';
import { SEED } from '@/data/demo/seed';

/** The demo's one signed-in customer. */
export const DEMO_USER = '00000000-0000-4000-8000-f00000000001';
const { ids } = SEED;

/**
 * A demo storage whose state holds bookings (of the beard trim) that take every start of these days at the barber, for both its
 * staff: the haircut then has no time on those days. `owner` is who they belong to ('mine': the signed-in customer, so they can be
 * cancelled; otherwise someone else's). Their ids are `full-<day>-<staff>`.
 */
export async function fullDays(days: string[], owner = 'someone-else') {
  const m = new Map<string, string>();
  const storage = { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
  const bookings: StoredBooking[] = days.flatMap((day) => [ids.barberStaff1, ids.barberStaff2].map((staffId) => ({
    id: `full-${day}-${staffId}`, userId: owner === 'mine' ? DEMO_USER : owner, businessId: ids.barber, serviceId: ids.barberBeard, staffId,
    start: new Date(`${day}T00:00:00+03:00`).toISOString(), end: new Date(`${day}T23:59:00+03:00`).toISOString(), status: 'confirmed' as const,
    forSelf: false, personName: 'x', personGender: 'male' as const, price: 0, notes: '',
  })));
  await storage.setItem('demo-state', JSON.stringify({ session: null, profile: null, bookings }));
  return storage;
}
