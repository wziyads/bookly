import type { Session } from '../types';
import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

type Listener = (event: string, session: { user: { id: string; phone?: string } } | null) => void;

function fakeClient(over: Record<string, unknown> = {}) {
  let listener: Listener | null = null;
  const unsubscribe = jest.fn(() => { listener = null; });
  const auth = {
    onAuthStateChange: (cb: Listener) => { listener = cb; return { data: { subscription: { unsubscribe } } }; },
    getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
    ...over,
  };
  const client = { auth, rpc: jest.fn() } as unknown as Client;
  return { client, emit: (e: string, s: { user: { id: string; phone?: string } } | null) => listener?.(e, s), auth };
}
const sess = (id: string) => ({ user: { id, phone: '966500000101' } });
const make = (c: Client) => createSupabaseBackend('http://x', 'k', c);
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code: string }).code; } };

describe('onAuthChange', () => {
  test('reports every event that changes the user, not repeats', () => {
    const f = fakeClient();
    const got: (Session | null)[] = [];
    make(f.client).onAuthChange((s) => got.push(s));
    f.emit('INITIAL_SESSION', sess('u1'));
    expect(got).toEqual([{ userId: 'u1', phone: '+966500000101' }]);
    f.emit('TOKEN_REFRESHED', sess('u1'));
    expect(got).toHaveLength(1);
    f.emit('SIGNED_OUT', null);
    expect(got[1]).toBeNull();
    f.emit('TOKEN_REFRESHED', sess('u1'));
    expect(got).toHaveLength(3);
  });
  test('a session that appears after null through TOKEN_REFRESHED is reported', () => {
    const f = fakeClient();
    const cb = jest.fn();
    make(f.client).onAuthChange(cb);
    f.emit('INITIAL_SESSION', null);
    f.emit('TOKEN_REFRESHED', sess('u2'));
    expect(cb).toHaveBeenLastCalledWith({ userId: 'u2', phone: '+966500000101' });
  });
  test('unsubscribe stops callbacks', () => {
    const f = fakeClient();
    const cb = jest.fn();
    const off = make(f.client).onAuthChange(cb);
    off();
    f.emit('SIGNED_IN', sess('u1'));
    expect(cb).not.toHaveBeenCalled();
  });
  test('a throwing listener does not propagate', () => {
    const f = fakeClient();
    make(f.client).onAuthChange(() => { throw new Error('boom'); });
    expect(() => f.emit('SIGNED_IN', sess('u1'))).not.toThrow();
  });
});

describe('getSession', () => {
  test('an invalid refresh token means signed out', async () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }) });
    expect(await make(f.client).getSession()).toBeNull();
  });
  test('a retryable fetch error is network', async () => {
    const f = fakeClient({ getSession: async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' } }) });
    expect(await codeOf(make(f.client).getSession())).toBe('network');
  });
});

describe('database replies', () => {
  const rpcReply = (reply: unknown) => {
    const f = fakeClient({ getSession: async () => ({ data: { session: sess('u1') }, error: null }) });
    (f.client.rpc as jest.Mock).mockResolvedValue(reply);
    return make(f.client);
  };
  test('a failed fetch is network', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'TypeError: Network request failed' }, status: 0 }).myBookings(true))).toBe('network');
  });
  test('401 is auth_required', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'JWT expired' }, status: 401 }).myBookings(true))).toBe('auth_required');
  });
  test('an APP code in the message is kept', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'APP:staff_busy' }, status: 400 }).createBooking({ serviceId: 's', start: '2026-11-22T06:00:00Z' }))).toBe('staff_busy');
  });
  test('a permission error is unknown', async () => {
    expect(await codeOf(rpcReply({ data: null, error: { message: 'permission denied for table staff' }, status: 403 }).myBookings(true))).toBe('unknown');
  });
});

test('deleting the account: one database call, then a local sign-out whose failure does not undo the success', async () => {
  const signOut = jest.fn(async () => { throw new Error('network'); });
  const { client } = fakeClient({ getSession: jest.fn(async () => ({ data: { session: { user: { id: 'u1' } } }, error: null })), signOut });
  (client.rpc as jest.Mock).mockResolvedValue({ data: null, error: null });
  await expect(make(client).deleteAccount()).resolves.toBeUndefined();
  expect(client.rpc).toHaveBeenCalledWith('delete_my_account', {});
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
});
