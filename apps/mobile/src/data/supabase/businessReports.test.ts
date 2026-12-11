import { BUSINESS_REPORTS_LIVE } from './businessReports';
import type { Client } from './client';
import { createSupabaseAdminBackend, toAdminBusinessReport } from './admin';
import { createSupabaseBackend } from './supabaseBackend';

// Plan 56 (0068): reporting a business and the admins' decision, behind a gate until the migration is live.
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

test('the gate is open: 0068 is live (2026-12-11)', () => {
  expect(BUSINESS_REPORTS_LIVE).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake(none).client).capabilities.businessReports).toBe(true);
});

test('with the gate closed, none of the new functions reaches the server', async () => {
  const f = fake(none);
  const b = createSupabaseBackend('http://x', 'k', f.client, { businessReports: false });
  await expect(b.reportBusiness('b', 'other')).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.admin.listBusinessReports()).rejects.toMatchObject({ code: 'unavailable' });
  await expect(b.admin.keepBusiness('b')).rejects.toMatchObject({ code: 'unavailable' });
  expect(f.rpc).not.toHaveBeenCalled();
});

describe('with the gate open (0068 live)', () => {
  test('the calls map to the functions', async () => {
    const f = fake((fn) => ({ data: fn === 'admin_business_reports' ? [{ business_id: 'b1', name_ar: 'م', name_en: 'M', reports: 2, reasons: ['other', 'photos', 'spam'] }] : null, error: null }));
    const b = createSupabaseBackend('http://x', 'k', f.client, { businessReports: true });
    expect(b.capabilities.businessReports).toBe(true);
    await b.reportBusiness('b1', 'photos');
    expect(await b.admin.listBusinessReports()).toEqual([{ businessId: 'b1', nameAr: 'م', nameEn: 'M', reports: 2, reasons: ['other', 'photos'] }]);
    await b.admin.keepBusiness('b1');
    expect(f.rpc.mock.calls).toEqual([
      ['report_business', { p_business_id: 'b1', p_reason: 'photos' }],
      ['admin_business_reports', {}],
      ['admin_keep_business', { p_business_id: 'b1' }],
    ]);
  });

  test('the database\'s refusals come out as app errors', async () => {
    for (const code of ['too_many_reports', 'forbidden', 'not_found', 'invalid'] as const) {
      const f = fake(() => ({ data: null, error: { message: `APP:${code}`, code: 'P0001' } }));
      const b = createSupabaseBackend('http://x', 'k', f.client, { businessReports: true });
      await expect(b.reportBusiness('b', 'other')).rejects.toMatchObject({ code });
      await expect(b.admin.keepBusiness('b')).rejects.toMatchObject({ code });
    }
  });
});

test('a row without reasons maps to none', () => {
  expect(toAdminBusinessReport({ business_id: 'b', name_ar: 'م', name_en: '', reports: 1, reasons: null })).toEqual({ businessId: 'b', nameAr: 'م', nameEn: '', reports: 1, reasons: [] });
});

test('the admin backend built without the flag refuses the new tools', async () => {
  const f = fake(none);
  const admin = createSupabaseAdminBackend(f.client, async () => 'u');
  await expect(admin.keepBusiness('b')).rejects.toMatchObject({ code: 'unavailable' });
  expect(f.rpc).not.toHaveBeenCalled();
});
