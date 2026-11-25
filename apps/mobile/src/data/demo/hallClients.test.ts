import type { NewBusiness } from '../bizTypes';
import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

// Plan 33 (as 0055): a venue's hall customers are its clients, counted by number with its bookings (every status, as an
// ordinary booking is), and any hall booking, even a cancelled one, ends the «زائر» tag. A venue registered in demo business
// mode has four hall bookings and two site visits; the visitor who comes tomorrow held an event in the hall last night.
const { ids } = SEED;
const NOW = '2026-11-22T06:00:00Z'; // Sunday 9 am in Riyadh
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const code = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; } };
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
/** The stored state edited by `edit`, then a fresh backend over it. */
async function edited(storage: ReturnType<typeof memoryStorage>, edit: (raw: { biz: Record<string, { [k: string]: unknown }[]> }) => void) {
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  edit(raw);
  await storage.setItem('demo-state', JSON.stringify(raw));
  return createDemoBackend({ now: () => new Date(NOW), storage });
}

describe('demo hall clients', () => {
  test('a customer who only booked the hall is a client, counted like any other, and not a visitor', async () => {
    const { backend, businessId } = await owner();
    const clients = await backend.biz.clients(businessId);
    // tomorrow evening's wedding, confirmed
    expect(clients.find((c) => c.phone === '+966500000302')).toMatchObject({ name: 'سلمان العنزي', visits: 0, noShows: 0, upcoming: 1, lastVisit: null,
      visitor: false });
    // a cancelled hall booking still makes a client
    expect(clients.find((c) => c.phone === '+966500000304')).toMatchObject({ name: 'العنود العنزي', visits: 0, upcoming: 0, visitor: false });
    expect(clients.map((c) => c.phone).sort()).toEqual(['+966500000302', '+966500000303', '+966500000304', '+966500000311', '+966500000312']);
    // found by name and by the last digits of the number
    expect((await backend.biz.clients(businessId, 'سلمان')).map((c) => c.phone)).toEqual(['+966500000302']);
    expect((await backend.biz.clients(businessId, '٠٣٠٢')).map((c) => c.phone)).toEqual(['+966500000302']);
  });

  test('a site visitor who also booked the hall is not a visitor, and both kinds are counted', async () => {
    const { backend, businessId } = await owner();
    const clients = await backend.biz.clients(businessId);
    const [hall] = await backend.biz.clientVenueHistory(businessId, '+966500000312');
    // last night's event is the visit; tomorrow's site visit is upcoming; the latest row names them
    expect(clients.find((c) => c.phone === '+966500000312')).toMatchObject({ name: 'خالد الشمري', visits: 1, upcoming: 1, lastVisit: hall.start,
      visitor: false });
    expect(hall.status).toBe('completed');
    // the visitor with no hall booking keeps the tag
    expect(clients.find((c) => c.phone === '+966500000311')).toMatchObject({ visitor: true, visits: 1 });
  });

  test('a hall booking under a visitor\'s number, even a cancelled one, ends the tag', async () => {
    const { backend, businessId, storage } = await owner();
    const tagged = async (b = backend) => (await b.biz.clients(businessId)).find((c) => c.phone === '+966500000311')?.visitor;
    expect(await tagged()).toBe(true);
    const again = await edited(storage, (raw) => {
      const theirs = raw.biz.venueBookings.find((k) => k.businessId === businessId && k.status === 'cancelled_by_customer')!;
      raw.biz.venueBookings.push({ ...theirs, id: 'k-theirs', personName: 'منيرة العتيبي', personPhone: '+966500000311' });
    });
    expect(await tagged(again)).toBe(false);
    // the counts are as before: a cancelled booking is neither a visit nor upcoming
    expect((await again.biz.clients(businessId)).find((c) => c.phone === '+966500000311')).toMatchObject({ visits: 1, upcoming: 0 });
  });

  test('a note is saved for a client who only booked the hall; a number with no booking is still not_found', async () => {
    const { backend, businessId } = await owner();
    await backend.biz.setClientNote(businessId, '0500000302', 'يفضل البوابة الشمالية');
    expect((await backend.biz.clients(businessId)).find((c) => c.phone === '+966500000302')?.note).toBe('يفضل البوابة الشمالية');
    expect(await code(backend.biz.setClientNote(businessId, '0500000399', 'x'))).toBe('not_found');
  });

  test("a client's hall bookings: by their number in any form, every status, latest first; the owner's only; none at a barber", async () => {
    const { backend, businessId, storage } = await owner();
    const [only] = await backend.biz.clientVenueHistory(businessId, '+966500000302');
    expect(only).toMatchObject({ personName: 'سلمان العنزي', personPhone: '+966500000302', guests: 450, status: 'confirmed', notes: 'زفاف، الدخول من البوابة الشمالية' });
    const again = await edited(storage, (raw) => {
      const theirs = raw.biz.venueBookings.find((k) => k.id === only.id)!;
      const earlier = (iso: unknown, days: number) => new Date(Date.parse(iso as string) - days * 86_400_000).toISOString();
      raw.biz.venueBookings.push({ ...theirs, id: 'k-earlier', status: 'cancelled_by_customer', start: earlier(theirs.start, 30), end: earlier(theirs.end, 30) });
    });
    const rows = await again.biz.clientVenueHistory(businessId, '٠٥٠٠٠٠٠٣٠٢');
    expect(rows.map((k) => [k.id, k.status])).toEqual([[only.id, 'confirmed'], ['k-earlier', 'cancelled_by_customer']]);
    expect(await again.biz.clientVenueHistory(businessId, '0500000399')).toEqual([]);
    // the owner's view of a client: anyone else is refused
    const notMine = await edited(storage, (raw) => { raw.biz.businesses.find((x) => x.id === businessId)!.ownerId = '00000000-0000-4000-8000-0000000000aa'; });
    expect(await code(notMine.biz.clientVenueHistory(businessId, '+966500000302'))).toBe('forbidden');
    const barber = await owner({ ...VENUE, categorySlug: 'barber', serves: 'men', nameAr: 'صالون' });
    const [client] = await barber.backend.biz.clients(barber.businessId);
    expect(await barber.backend.biz.clientVenueHistory(barber.businessId, client.phone)).toEqual([]);
  });
});
