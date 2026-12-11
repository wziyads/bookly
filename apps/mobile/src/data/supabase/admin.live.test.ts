/// <reference types="node" />
/**
 * @jest-environment node
 */
import { createClient } from '@supabase/supabase-js';

import { adminContract } from '../admin.contract';
import type { Backend } from '../backend';
import type { Client } from './client';
import type { Database } from './database.types';
import { nodeFetch, readEnv } from './liveSupport';
import { createSupabaseBackend } from './supabaseBackend';

// Opt-in twice: LIVE_CONTRACT=1 (real project) and LIVE_ADMIN=1 (the test number +966500000101 has been made an
// admin on the live project, which needs the owner's yes). +966500000102 stays an ordinary customer.
const ADMIN_PHONE = '+966500000101';
const CUSTOMER_PHONE = '+966500000102';
const CODE = '123456';

if (process.env.LIVE_CONTRACT === '1' && process.env.LIVE_ADMIN === '1') {
  jest.setTimeout(60_000);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const signIn = async (phone: string): Promise<Backend> => {
    (globalThis as { fetch: unknown }).fetch = nodeFetch;
    const { url, key } = readEnv();
    // Each user keeps their session in their own memory: two clients sharing storage would read each other's session.
    const m = new Map<string, string>();
    const storage = { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); }, removeItem: async (k: string) => { m.delete(k); } };
    const client: Client = createClient<Database>(url, key, { auth: { storage, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } });
    const backend = createSupabaseBackend(url, key, client);
    try { await backend.requestCode(phone); } catch { await sleep(5000); await backend.requestCode(phone); }
    await backend.verifyCode(phone, CODE);
    return backend;
  };
  // One sign-in each for all cases: the auth service rate-limits code requests.
  let admin: Backend | null = null;
  let customer: Backend | null = null;
  adminContract('live', async () => {
    if (!admin) {
      admin = await signIn(ADMIN_PHONE);
      if (!(await admin.getProfile()).isAdmin) throw new Error(`${ADMIN_PHONE} is not an admin on the live project`);
    }
    return { backend: admin, nonAdmin: async () => (customer ??= await signIn(CUSTOMER_PHONE)) };
  // 0067 and 0068 are live: the review and business report cases only read, and try what the database refuses.
  }, { reviewReports: true, businessReports: true });
} else {
  test.skip('live admin contract (set LIVE_CONTRACT=1 and LIVE_ADMIN=1)', () => {});
}
