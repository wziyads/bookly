import type { Client } from './client';
import { CLOSE_BUSINESS_LIVE } from './closeBusiness';
import { createSupabaseBackend } from './supabaseBackend';

// Plan 54 (0065, 0066): closing a business for good, behind a gate until the migrations are live.
function fake(rpc: (fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const rpcMock = jest.fn(async (fn: string, args: Record<string, unknown>) => rpc(fn, args));
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: rpcMock,
    from: () => { throw new Error('no table reads expected'); },
  } as unknown as Client;
  return { client, rpc: rpcMock };
}

test('the gate is open: 0065 and 0066 are live (2026-12-11)', () => {
  expect(CLOSE_BUSINESS_LIVE).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake(() => ({ data: null, error: null })).client).capabilities.closeBusiness).toBe(true);
});

test('with the gate closed, neither method reaches the server', async () => {
  const f = fake(() => ({ data: null, error: null }));
  const b = createSupabaseBackend('http://x', 'k', f.client, { closeBusiness: false });
  await expect(b.biz.closingSummary('b')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.biz.closeBusiness('b')).rejects.toMatchObject({ code: 'unavailable' });
  expect(f.rpc).not.toHaveBeenCalled();
});

describe('with the gate open (0066 live)', () => {
  test('the summary and the closing call the two functions and map their rows', async () => {
    const f = fake((fn) => (fn === 'closing_summary' ? { data: [{ upcoming: 3, packages: 1 }], error: null } : { data: 3, error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { closeBusiness: true });
    expect(b.capabilities.closeBusiness).toBe(true);
    expect(await b.biz.closingSummary('b1')).toEqual({ upcoming: 3, packages: 1 });
    expect(await b.biz.closeBusiness('b1')).toBe(3);
    expect(f.rpc.mock.calls).toEqual([['closing_summary', { p_business_id: 'b1' }], ['close_business', { p_business_id: 'b1' }]]);
  });

  test('the database\'s refusals come out as app errors', async () => {
    const f = fake(() => ({ data: null, error: { message: 'APP:invalid_transition', code: 'P0001' } }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { closeBusiness: true });
    await expect(b.biz.closeBusiness('b1')).rejects.toMatchObject({ code: 'invalid_transition' });
  });
});
