/// <reference types="node" />
/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Backend } from '../backend';
import { bizContract } from '../biz.contract';
import { nodeFetch, readEnv } from './liveSupport';
import { createSupabaseBackend } from './supabaseBackend';

// Opt-in: runs against the real project (npm run test:live). The test number +966500000101 owns "[DEMO] Test Barber";
// live registrations cannot be deleted, so the contract reuses that business instead of registering one.
const PHONE = '+966500000101';
const CODE = '123456';
const TEST_BARBER = 'de300000-0000-4000-8000-0000000000b1';

if (process.env.LIVE_CONTRACT === '1') {
  jest.setTimeout(60_000);
  const used: Backend[] = [];
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // One sign-in for all cases: the auth service rate-limits code requests. A case that signs out ends the reuse.
  let shared: Backend | null = null;
  bizContract('live', async () => {
    if (shared && await shared.getSession()) return { backend: shared, businessId: TEST_BARBER, signOut: () => shared!.signOut() };
    await AsyncStorage.clear();
    (globalThis as { fetch: unknown }).fetch = nodeFetch;
    const { url, key } = readEnv();
    const backend = createSupabaseBackend(url, key);
    used.push(backend);
    shared = backend;
    try { await backend.requestCode(PHONE); } catch { await sleep(5000); await backend.requestCode(PHONE); }
    await backend.verifyCode(PHONE, CODE);
    const mine = await backend.biz.myBusinesses();
    if (!mine.some((b) => b.id === TEST_BARBER && b.role === 'owner')) {
      throw new Error(`${PHONE} does not own [DEMO] Test Barber on the live project (see Plan 3, Task 6, Step 2)`);
    }
    return { backend, businessId: TEST_BARBER, signOut: () => backend.signOut() };
  // 0034, 0037, 0039, 0041 and 0043 are live; the group, pet, venue and site-visit cases only check that the barber
  // refuses them. The `closing` case (0066) is not run here: it registers a business of its own, and a live registration
  // cannot be deleted. 0065 and 0066 are live (2026-12-11): close one throwaway business by hand once, with the owner's yes.
  }, { groups: true, pets: true, records: true, venues: true, visits: true });

  afterAll(async () => {
    for (const b of used) {
      try { if (await b.getSession()) await b.signOut(); } catch { /* best effort */ }
    }
  });
} else {
  test.skip('live business contract runs only with LIVE_CONTRACT=1 (npm run test:live)', () => {});
}
