import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';
import { WAITING_LIVE } from './waiting';

// Plan 57 (0069): waiting for a full day, behind a gate until the migration is live.
function fake(rpc: (fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const rpcMock = jest.fn(async (fn: string, args: Record<string, unknown>) => rpc(fn, args));
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: rpcMock,
    from: () => { throw new Error('no table reads expected'); },
  } as unknown as Client;
  return { client, rpc: rpcMock };
}
const none = () => ({ data: null, error: null });
const Q = { serviceId: 's', day: '2026-11-23', gender: 'male' as const };

test('the gate is open: 0069 is live (2026-12-11)', () => {
  expect(WAITING_LIVE).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake(none).client).capabilities.waiting).toBe(true);
});

test('with the gate closed, none of the new functions reaches the server', async () => {
  const f = fake(none);
  const b = createSupabaseBackend('http://x', 'k', f.client, { waiting: false });
  await expect(b.dayIsFull(Q)).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.waitForDay({ ...Q, forSelf: true })).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.stopWaiting('w')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.myWaiting()).rejects.toMatchObject({ code: 'unavailable' });
  expect(f.rpc).not.toHaveBeenCalled();
});

describe('with the gate open (0069 live)', () => {
  const row = { id: 'w1', business_id: 'b', business_name_ar: 'م', business_name_en: null, service_id: 's', service_name_ar: 'خ', service_name_en: 'S',
    staff_id: null, staff_name: null, day: '2026-11-23', person_gender: 'male', at_home: false, for_self: true, told: false };

  test('the calls map to the functions', async () => {
    const f = fake((fn) => ({ data: fn === 'day_is_full' ? true : fn === 'wait_for_day' ? 'w1' : fn === 'my_waiting' ? [row] : null, error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { waiting: true });
    expect(b.capabilities.waiting).toBe(true);
    expect(await b.dayIsFull(Q)).toBe(true);
    expect(await b.waitForDay({ ...Q, staffId: 'st', atHome: true, forSelf: false })).toBe('w1');
    expect(await b.myWaiting()).toEqual([{ id: 'w1', businessId: 'b', businessNameAr: 'م', businessNameEn: '', serviceId: 's', serviceNameAr: 'خ', serviceNameEn: 'S',
      staffId: null, staffName: null, day: '2026-11-23', gender: 'male', atHome: false, forSelf: true, told: false }]);
    await b.stopWaiting('w1');
    expect(f.rpc.mock.calls).toEqual([
      ['day_is_full', { p_service_id: 's', p_day: '2026-11-23', p_person_gender: 'male', p_staff_id: null, p_at_home: false }],
      ['wait_for_day', { p_service_id: 's', p_day: '2026-11-23', p_person_gender: 'male', p_staff_id: 'st', p_at_home: true, p_for_self: false }],
      ['my_waiting'],
      ['stop_waiting', { p_id: 'w1' }],
    ]);
  });

  test('waiting for any team member sends p_staff_id as null: wait_for_day has no default for it', async () => {
    const f = fake(() => ({ data: 'w2', error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { waiting: true });
    expect(await b.waitForDay({ ...Q, forSelf: true })).toBe('w2');
    expect(f.rpc.mock.calls).toEqual([
      ['wait_for_day', { p_service_id: 's', p_day: '2026-11-23', p_person_gender: 'male', p_staff_id: null, p_at_home: false, p_for_self: true }],
    ]);
  });

  test('the database\'s refusals come out as app errors', async () => {
    for (const code of ['invalid', 'times_open', 'not_full', 'too_many_waiting', 'auth_required'] as const) {
      const f = fake(() => ({ data: null, error: { message: `APP:${code}`, code: 'P0001' } }));
      const b = createSupabaseBackend('http://x', 'k', f.client, { waiting: true });
      await expect(b.waitForDay({ ...Q, forSelf: true })).rejects.toMatchObject({ code });
    }
  });

  test('a bad day never reaches the server', async () => {
    const f = fake(none);
    const b = createSupabaseBackend('http://x', 'k', f.client, { waiting: true });
    await expect(b.dayIsFull({ ...Q, day: '2026-02-30' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(b.waitForDay({ ...Q, day: 'x', forSelf: true })).rejects.toMatchObject({ code: 'invalid' });
    expect(f.rpc).not.toHaveBeenCalled();
  });
});
