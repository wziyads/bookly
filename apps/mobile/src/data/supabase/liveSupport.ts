/// <reference types="node" />
// Test support for the opt-in live tests (node environment only). Import from test files only.
import { readFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';

// jest-expo replaces the global fetch with a native stub that cannot reach the network, so this file
// installs a small fetch over node:https (supabase-js only needs url, method, headers and a string body).
export const nodeFetch = (input: unknown, init: { method?: string; headers?: Record<string, string> | Headers; body?: string; signal?: AbortSignal } = {}) =>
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

export function readEnv(): { url: string; key: string } {
  let raw: string;
  try {
    raw = readFileSync(path.join(__dirname, '../../../.env.local'), 'utf8');
  } catch {
    throw new Error('apps/mobile/.env.local is missing: it must define EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY');
  }
  const env = Object.fromEntries(raw.split('\n').map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_KEY || env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('.env.local lacks EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_KEY (or _PUBLISHABLE_KEY)');
  return { url, key };
}

