/// <reference types="node" />
/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';

import { addDays, riyadhDay } from '@/lib/dates';

import { backendContract } from '../backend.contract';
import type { Backend } from '../backend';
import { createSupabaseBackend } from './supabaseBackend';

// jest-expo replaces the global fetch with a native stub that cannot reach the network, so this file
// installs a small fetch over node:https (supabase-js only needs url, method, headers and a string body).
const nodeFetch = (input: unknown, init: { method?: string; headers?: Record<string, string> | Headers; body?: string; signal?: AbortSignal } = {}) =>
    new Promise<Response>((resolve, reject) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      const headers: Record<string, string> = {};
      const h = init.headers;
      if (h && typeof (h as Headers).forEach === 'function') (h as Headers).forEach((v, k) => { headers[k] = v; });
      else Object.assign(headers, h);
      const req = https.request(url, { method: init.method ?? 'GET', headers, signal: init.signal }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const rh = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) rh.set(k, Array.isArray(v) ? v.join(', ') : v);
          const noBody = status === 204 || status === 205 || status === 304;
          resolve(new Response(noBody ? null : Buffer.concat(chunks), { status, headers: rh }));
        });
      });
      req.on('error', reject);
      if (init.body !== undefined && init.body !== null) req.write(init.body);
      req.end();
    });

// Opt-in: runs against the real project with test number +966500000102 (npm run test:live).
const PHONE = '+966500000102';
const CODE = '123456';
const MALE_SERVICE = 'de300000-0000-4000-8000-0000000000d1';

function readEnv(): { url: string; key: string } {
  let raw: string;
  try {
    raw = readFileSync(path.join(__dirname, '../../../.env.local'), 'utf8');
  } catch {
    throw new Error('apps/mobile/.env.local is missing: it must define EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY');
  }
  const env = Object.fromEntries(raw.split('\n').map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) throw new Error('.env.local lacks EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_KEY');
  return { url, key };
}

if (process.env.LIVE_CONTRACT === '1') {
  jest.setTimeout(60_000);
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
        try { await backend.requestCode(PHONE); } catch { await sleep(2000); await backend.requestCode(PHONE); }
        await backend.verifyCode(PHONE, CODE);
        await cleanUp(backend);
        await backend.updateProfile({ fullName: '', gender: null });
      },
    };
  });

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
