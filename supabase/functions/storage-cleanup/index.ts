// Storage clean-up (Plan 16): removes the files queued in public.storage_cleanup from Storage and settles their rows.
// Called every 15 minutes by the database (0040's cron job, through pg_net) with the shared secret in the header
// x-cleanup-secret; it runs without JWT verification (config.toml) and that secret is the lock.
// Secrets: STORAGE_CLEANUP_SECRET, set by the owner (the same value as the Vault secret storage_cleanup_secret);
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, which Supabase gives every function.
// The decisions live in ../_shared/cleanup.ts (tested with Node); this file only wires Deno. The log carries counts or
// a reason code only, never a path.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2';
import { handleCleanup, SECRET_HEADER } from '../_shared/cleanup.ts';
import type { QueuedRow } from '../_shared/cleanup.ts';

let client: SupabaseClient | undefined;
// Made only once the secret has matched; throws (read as queue_unreadable) when Supabase's variables are missing.
function db(): SupabaseClient {
  client ??= createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

// Errors from the database are thrown without their text: it could repeat a path.
function check(error: unknown): void {
  if (error) throw new Error('database_error');
}

Deno.serve(async (req) => {
  const reply = await handleCleanup({
    secret: Deno.env.get('STORAGE_CLEANUP_SECRET'),
    header: req.headers.get(SECRET_HEADER),
    fetchRows: async ({ limit, maxAttempts }) => {
      const { data, error } = await db().from('storage_cleanup').select('bucket, path, attempts')
        .lt('attempts', maxAttempts).order('queued_at', { ascending: true }).order('path', { ascending: true }).limit(limit);
      check(error);
      return (data ?? []) as QueuedRow[];
    },
    remove: (bucket, paths) => db().storage.from(bucket).remove(paths),
    deleteRows: async (bucket, paths) => {
      const { error } = await db().from('storage_cleanup').delete().eq('bucket', bucket).in('path', paths);
      check(error);
    },
    markFailed: async ({ bucket, paths, attempts, lastError }) => {
      const { error } = await db().from('storage_cleanup').update({ attempts, last_error: lastError })
        .eq('bucket', bucket).in('path', paths);
      check(error);
    },
  });
  if (reply.status === 200) console.log(reply.log);
  else console.error(reply.log);
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
});
