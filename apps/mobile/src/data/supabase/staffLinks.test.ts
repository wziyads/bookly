import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

// Plan 35: a service's or staff member's links are saved by one RPC (0056), never by a delete then an insert; when that
// fails for a row just inserted, the new row is removed so that saving again does not make a duplicate.
const SERVICE = {
  id: 'sv', section_id: 'sec', name_ar: 'ق', name_en: '', duration_min: 30, buffer_min: 0, price: '10.00', same_gender_staff: false,
  through_prayer: false, needs_room: false, active: true, home_visit: false, staff_services: [{ staff_id: 'a' }],
};
const STAFF = { id: 'st', section_id: 'sec', name: 'ر', title: '', phone: null, gender: 'male', show_photo: false, photo_path: null, active: true,
  profile_id: null, staff_services: [{ service_id: 'v' }] };
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; } };

function setup(rpcError: { code: string; message: string } | null = null) {
  const log: { table: string; op: string; id?: unknown }[] = [];
  const from = jest.fn((table: string) => {
    const call: { table: string; op: string; id?: unknown } = { table, op: 'select' };
    log.push(call);
    const chain: Record<string, unknown> = {};
    const rows = () => (table === 'services' ? [SERVICE] : table === 'staff' ? [STAFF] : []);
    const done = () => Promise.resolve({ data: call.op === 'delete' ? null : rows(), error: null });
    Object.assign(chain, {
      select: () => chain, insert: () => { call.op = 'insert'; return chain; }, update: () => { call.op = 'update'; return chain; },
      delete: () => { call.op = 'delete'; return chain; }, eq: (k: string, v: unknown) => { if (k === 'id') call.id = v; return chain; },
      in: () => chain, order: () => chain,
      single: () => Promise.resolve({ data: { id: 'new' }, error: null }), maybeSingle: () => Promise.resolve({ data: { category_slug: 'barber' }, error: null }),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => done().then(ok, bad),
    });
    return chain;
  });
  const rpc = jest.fn(async () => ({ data: null, error: rpcError }));
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc, from,
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client).biz, rpc, log };
}
const SVC_IN = { sectionId: 'sec', nameAr: 'ق', nameEn: '', durationMin: 30, bufferMin: 0, price: 10, sameGenderStaff: false, throughPrayer: false, needsRoom: false, staffIds: ['a', 'a', 'b'] };
const STAFF_IN = { sectionId: 'sec', name: 'ر', title: '', phone: null, showPhoto: false, serviceIds: ['v', 'v', 'w'] };

test('saving a service sends its staff in one set_service_staff call and never touches staff_services', async () => {
  const f = setup();
  await f.b.saveService('b', { ...SVC_IN, id: 'sv' });
  expect(f.rpc).toHaveBeenCalledWith('set_service_staff', { p_service_id: 'sv', p_staff_ids: ['a', 'b'] });
  expect(f.log.some((c) => c.table === 'staff_services')).toBe(false);
});

test('saving a staff member sends their services in one set_staff_services call', async () => {
  const f = setup();
  await f.b.saveStaff('b', { ...STAFF_IN, id: 'st' });
  expect(f.rpc).toHaveBeenCalledWith('set_staff_services', { p_staff_id: 'st', p_service_ids: ['v', 'w'] });
  expect(f.log.some((c) => c.table === 'staff_services')).toBe(false);
});

test('a failed link save after a new insert deletes the new row, then rethrows; an edit deletes nothing', async () => {
  const bad = { code: 'P0001', message: 'APP:invalid' };
  const s = setup(bad);
  expect(await codeOf(s.b.saveService('b', SVC_IN))).toBe('invalid');
  expect(s.log.filter((c) => c.op === 'delete')).toEqual([{ table: 'services', op: 'delete', id: 'new' }]);
  const m = setup(bad);
  expect(await codeOf(m.b.saveStaff('b', STAFF_IN))).toBe('invalid');
  expect(m.log.filter((c) => c.op === 'delete')).toEqual([{ table: 'staff', op: 'delete', id: 'new' }]);
  const edit = setup(bad);
  expect(await codeOf(edit.b.saveService('b', { ...SVC_IN, id: 'sv' }))).toBe('invalid');
  expect(edit.log.some((c) => c.op === 'delete')).toBe(false);
});
