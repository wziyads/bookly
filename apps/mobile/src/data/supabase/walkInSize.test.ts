import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

function fake() {
  const rpc = jest.fn(async () => ({ data: 'walk-id', error: null }));
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc,
  } as unknown as Client;
  return { biz: createSupabaseBackend('http://x', 'k', client).biz, rpc };
}

test('a walk-in with a size sends p_size', async () => {
  const { biz, rpc } = fake();
  expect(await biz.addWalkIn({ serviceId: 's', staffId: 'm', size: 'large' })).toBe('walk-id');
  expect(rpc).toHaveBeenCalledWith('create_walk_in', expect.objectContaining({ p_size: 'large' }));
});

test('a walk-in without a size sends no p_size key', async () => {
  const { biz, rpc } = fake();
  await biz.addWalkIn({ serviceId: 's', staffId: 'm' });
  const args = (rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
  expect(args).not.toHaveProperty('p_size');
});
