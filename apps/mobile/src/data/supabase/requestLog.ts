import type { Client } from './client';
import { createSupabaseBackend } from './supabaseBackend';

/**
 * For tests: a signed-in backend on a fake client that logs every request in order, as the app makes it: each table call
 * with its arguments (insert and update values as JSON, so their key order counts), each function's arguments as JSON
 * (what is sent: a key left undefined is not), and each storage call. `rows(table)` answers a table's query (single() and
 * maybeSingle() its first row); `data(fn)` answers a function.
 */
export function requestLog(rows: (table: string) => unknown = () => [], data: (fn: string) => unknown = () => null) {
  const log: unknown[][] = [];
  const from = (table: string) => {
    const reply = () => Promise.resolve({ data: rows(table), error: null });
    const first = () => { const r = rows(table); return Promise.resolve({ data: Array.isArray(r) ? r[0] ?? null : r, error: null }); };
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'neq', 'in', 'order', 'limit', 'delete']) q[m] = (...a: unknown[]) => { log.push([table, m, ...a]); return q; };
    for (const m of ['insert', 'update']) q[m] = (v: unknown, ...a: unknown[]) => { log.push([table, m, JSON.stringify(v), ...a]); return q; };
    for (const m of ['single', 'maybeSingle']) q[m] = (...a: unknown[]) => { log.push([table, m, ...a]); return first(); };
    q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => reply().then(ok, bad);
    return q;
  };
  const bucket = (name: string) => ({
    upload: async (...a: unknown[]) => { log.push(['storage', name, 'upload', ...a]); return { data: {}, error: null }; },
    remove: async (...a: unknown[]) => { log.push(['storage', name, 'remove', ...a]); return { data: [], error: null }; },
    createSignedUrls: async (paths: string[], ...a: unknown[]) => {
      log.push(['storage', name, 'createSignedUrls', paths, ...a]);
      return { data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}`, error: null })), error: null };
    },
  });
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc: async (fn: string, args: unknown, ...a: unknown[]) => { log.push(['rpc', fn, JSON.stringify(args), ...a]); return { data: data(fn), error: null }; },
    from,
    storage: { from: bucket },
  } as unknown as Client;
  return { b: createSupabaseBackend('http://x', 'k', client), log };
}
