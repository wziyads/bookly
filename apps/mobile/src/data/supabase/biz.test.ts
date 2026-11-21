import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

const codeOf = async (p: Promise<unknown>) => { try { await p; return 'resolved'; } catch (e) { return (e as { code?: string }).code ?? 'raw'; } };

function client(session: { user: { id: string } } | null, rpc = jest.fn()) {
  return { auth: { getSession: async () => ({ data: { session }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, rpc } as unknown as Client;
}

test('signed out, business calls are auth_required before reaching the server', async () => {
  const rpc = jest.fn();
  const b = createSupabaseBackend('http://x', 'k', client(null, rpc));
  expect(await codeOf(b.biz.myBusinesses())).toBe('auth_required');
  expect(await codeOf(b.biz.bookings('b', '2026-11-22T00:00:00Z', '2026-11-23T00:00:00Z'))).toBe('auth_required');
  expect(rpc).not.toHaveBeenCalled();
});

test('server failures arrive as app codes; check-constraint errors are invalid', async () => {
  const rpc = jest.fn()
    .mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'APP:shift_overlap' } })
    .mockResolvedValueOnce({ data: null, error: { code: '23514', message: 'violates check constraint' } })
    .mockRejectedValueOnce(new TypeError('Network request failed'));
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }, rpc));
  expect(await codeOf(b.biz.setShifts('s', 'regular', []))).toBe('shift_overlap');
  expect(await codeOf(b.biz.setShifts('s', 'regular', []))).toBe('invalid');
  expect(await codeOf(b.biz.myInvites())).toBe('network');
});

test('set_staff_shifts receives exactly weekday, start and end', async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }, rpc));
  await b.biz.setShifts('s', 'ramadan', [{ weekday: 1, start: '20:00', end: '02:00', extra: 1 } as never]);
  expect(rpc).toHaveBeenCalledWith('set_staff_shifts', { p_staff_id: 's', p_schedule: 'ramadan', p_shifts: [{ weekday: 1, start: '20:00', end: '02:00' }] });
});

test('a business name is required before anything is sent', async () => {
  const b = createSupabaseBackend('http://x', 'k', client({ user: { id: 'u' } }));
  expect(await codeOf(b.biz.registerBusiness({ nameAr: ' ', nameEn: '', categorySlug: 'barber', cityId: 'c', serves: 'men', crNumber: '1010123456', district: '', address: '', phone: '' })))
    .toBe('name_required');
});

test('photo urls keep only the paths the server signed', async () => {
  const createSignedUrls = jest.fn().mockResolvedValue({
    data: [{ path: 'business/b/1.jpg', signedUrl: 'https://x/1', error: null }, { path: 'staff/s/p.jpg', signedUrl: '', error: 'Object not found' }],
    error: null,
  });
  const c = client({ user: { id: 'u' } });
  (c as unknown as { storage: unknown }).storage = { from: () => ({ createSignedUrls }) };
  const b = createSupabaseBackend('http://x', 'k', c);
  expect(await b.photoUrls(['business/b/1.jpg', 'staff/s/p.jpg'])).toEqual({ 'business/b/1.jpg': 'https://x/1' });
  expect(createSignedUrls).toHaveBeenCalledWith(['business/b/1.jpg', 'staff/s/p.jpg'], 3600);
  expect(await b.photoUrls([])).toEqual({});
});
