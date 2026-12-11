/// <reference types="node" />
/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { addDays, riyadhDay } from '@/lib/dates';

import { backendContract } from '../backend.contract';
import type { Backend } from '../backend';
import { nodeFetch, readEnv } from './liveSupport';
import { createSupabaseBackend } from './supabaseBackend';

// Opt-in: runs against the real project with test number +966500000102 (npm run test:live).
const PHONE = '+966500000102';
const CODE = '123456';
const MALE_SERVICE = 'de300000-0000-4000-8000-0000000000d1';

if (process.env.LIVE_CONTRACT === '1') {
  jest.setTimeout(120_000);
  const used: Backend[] = [];
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const cleanUp = async (b: Backend) => {
    for (const bk of await b.myBookings(true)) await b.cancelBooking(bk.id);
  };

  backendContract('live', async () => {
    await AsyncStorage.clear();
    (globalThis as { fetch: unknown }).fetch = nodeFetch;
    const { url, key } = readEnv();
    const backend = createSupabaseBackend(url, key);
    used.push(backend);
    return {
      backend,
      maleService: MALE_SERVICE,
      day: addDays(riyadhDay(new Date()), 1),
      signIn: async () => {
        // The auth service refuses bursts of code requests (429): back off and try again, up to four times.
        for (const wait of [5000, 15000, 30000, 0]) {
          try { await backend.requestCode(PHONE); break; } catch (e) { if (!wait) throw e; await sleep(wait); }
        }
        await backend.verifyCode(PHONE, CODE);
        await cleanUp(backend);
        await backend.updateProfile({ fullName: '', gender: null });
      },
    };
  // 0034, 0037, 0039, 0041, 0043, 0045 and 0063 to 0071 are live; the group case reads, and books only signed out (auth_required);
  // the filters, review-report, business-report and waiting cases only read, and try what the database refuses; the job title
  // case only reads.
  }, { groups: true, pets: true, records: true, venues: true, visits: true, filters: true, reviewReports: true, businessReports: true, waiting: true, staffTitleEn: true });

  afterAll(async () => {
    for (const b of used) {
      try {
        if (await b.getSession()) { await cleanUp(b); await b.signOut(); }
      } catch { /* best effort */ }
    }
  });
} else {
  test.skip('live contract runs only with LIVE_CONTRACT=1 (npm run test:live)', () => {});
}
