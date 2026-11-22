// Storage clean-up (Plan 16). Everything the storage-cleanup Edge Function decides lives here, free of Deno APIs and
// written in erasable TypeScript only, so Node's test runner (type stripping) can run it as is.
// The queue is public.storage_cleanup (0030, 0037, 0040): (bucket, path) of files whose rows are gone, with attempts
// and last_error. Storage's bulk removal answers with the files it removed; a file already gone is simply not listed.

/** The header carrying the shared secret (Vault 'storage_cleanup_secret' on the database side). */
export const SECRET_HEADER = 'x-cleanup-secret';
/** Rows per run, oldest first. */
export const BATCH_SIZE = 100;
/** A row that has failed this many times is no longer tried; it stays for an admin (the same number as 0040). */
export const MAX_ATTEMPTS = 5;
/** Paths per row update or delete: PostgREST carries them in the URL, which must stay short. */
export const WRITE_CHUNK = 25;
/** A shorter function secret is not a lock: the function then runs as if it had none. */
export const MIN_SECRET_LENGTH = 32;

export type QueuedRow = { bucket: string; path: string; attempts: number };
/** What @supabase/storage-js's remove() returns: the removed files, or a StorageError. */
export type StorageReply = { data: unknown; error: unknown };
/** Rows to mark as failed: their new attempt count and a short code (never a path). */
export type FailedRows = { bucket: string; paths: string[]; attempts: number; lastError: string };

export type CleanupDeps = {
  /** STORAGE_CLEANUP_SECRET, the function's own copy of the secret. */
  secret: string | undefined;
  /** The request's x-cleanup-secret header. */
  header: string | null | undefined;
  /** Queued rows with fewer than maxAttempts failures, oldest first, at most limit. */
  fetchRows: (q: { limit: number; maxAttempts: number }) => Promise<QueuedRow[]>;
  /** storage.from(bucket).remove(paths); may throw when Storage cannot be reached. */
  remove: (bucket: string, paths: string[]) => Promise<StorageReply>;
  /** Deletes the queue rows of these files. */
  deleteRows: (bucket: string, paths: string[]) => Promise<void>;
  /** Sets attempts and last_error on these rows. */
  markFailed: (f: FailedRows) => Promise<void>;
};

/** What the function answers; `log` is its one log line and carries counts or a reason code only. */
export type CleanupReply = { status: number; body: Record<string, unknown>; log: string };

type Outcome = { ok: true } | { ok: false; code: string };

const SAFE_CODE = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

/** Whether two secrets are equal, comparing their SHA-256 digests in full so the time taken does not depend on where they differ. */
export async function sameSecret(expected: string, given: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
    crypto.subtle.digest('SHA-256', enc.encode(given)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** A short code for a Storage error: its code word (NoSuchBucket, InvalidKey…) or HTTP status; never its message, which can carry the path. */
export function storageErrorCode(error: unknown): string {
  const e = (error !== null && typeof error === 'object' ? error : {}) as Record<string, unknown>;
  if (typeof e.code === 'string' && SAFE_CODE.test(e.code)) return `storage:${e.code}`;
  const status = typeof e.status === 'number' ? e.status : Number(e.statusCode);
  if (Number.isInteger(status) && status >= 100 && status <= 599) return `storage:http_${status}`;
  return 'storage:error';
}

/** Storage's answer to removing `count` files: confirmed (removed now or already gone), or a failure code. */
function readRemoval(reply: StorageReply, count: number): Outcome {
  if (reply.error == null) return Array.isArray(reply.data) ? { ok: true } : { ok: false, code: 'storage:bad_reply' };
  const code = storageErrorCode(reply.error);
  // "No such key" about one file: it is already gone. About several it says nothing of each.
  if (count === 1 && code === 'storage:NoSuchKey') return { ok: true };
  return { ok: false, code };
}

async function tryRemove(deps: CleanupDeps, bucket: string, paths: string[]): Promise<Outcome> {
  let reply: StorageReply;
  try {
    reply = await deps.remove(bucket, paths);
  } catch {
    return { ok: false, code: 'storage:unreachable' };
  }
  return readRemoval(reply, paths.length);
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** The storage-cleanup function: check the secret, then remove a batch of queued files and settle their rows. */
export async function handleCleanup(deps: CleanupDeps): Promise<CleanupReply> {
  const secret = (deps.secret ?? '').trim();
  if (secret.length < MIN_SECRET_LENGTH) {
    const reason = secret === '' ? 'not_configured' : 'secret_too_short';
    return { status: 503, body: { error: 'not_configured' }, log: `storage-cleanup: ${reason}` };
  }
  if (!(await sameSecret(secret, (deps.header ?? '').trim()))) {
    return { status: 401, body: { error: 'unauthorized' }, log: 'storage-cleanup: unauthorized' };
  }

  let rows: QueuedRow[];
  try {
    rows = await deps.fetchRows({ limit: BATCH_SIZE, maxAttempts: MAX_ATTEMPTS });
  } catch {
    return { status: 500, body: { error: 'queue_unreadable' }, log: 'storage-cleanup: queue_unreadable' };
  }
  rows = rows.filter((r) => !(r.attempts >= MAX_ATTEMPTS)).slice(0, BATCH_SIZE);

  // Buckets in the order their oldest row was queued.
  const byBucket = new Map<string, QueuedRow[]>();
  for (const r of rows) {
    const list = byBucket.get(r.bucket);
    if (list) list.push(r);
    else byBucket.set(r.bucket, [r]);
  }

  let removed = 0;
  let failed = 0;
  let unsaved = 0;
  for (const [bucket, all] of byBucket) {
    const results: [QueuedRow, Outcome][] = [];
    const good: QueuedRow[] = [];
    for (const r of all) {
      // Never sent to Storage: an empty name is not a file.
      if (typeof bucket === 'string' && bucket !== '' && typeof r.path === 'string' && r.path !== '') good.push(r);
      else results.push([r, { ok: false, code: 'bad_row' }]);
    }
    if (good.length > 0) {
      const whole = await tryRemove(deps, bucket, good.map((r) => r.path));
      if (whole.ok || good.length === 1) {
        for (const r of good) results.push([r, whole]);
      } else {
        // One bad path must not hold back the rest: each file on its own.
        for (const r of good) results.push([r, await tryRemove(deps, bucket, [r.path])]);
      }
    }

    const done = results.filter(([, o]) => o.ok).map(([r]) => r.path);
    removed += done.length;
    for (const part of chunks(done, WRITE_CHUNK)) {
      try {
        await deps.deleteRows(bucket, part);
      } catch {
        unsaved += part.length; // the files are gone; the next run finds them gone and deletes the rows then
      }
    }

    // Failures grouped by their new attempt count and code, in queue order.
    const groups = new Map<string, FailedRows>();
    for (const [r, o] of results) {
      if (o.ok) continue;
      failed += 1;
      const attempts = (Number.isInteger(r.attempts) ? r.attempts : 0) + 1;
      const key = `${attempts} ${o.code}`;
      const g = groups.get(key);
      if (g) g.paths.push(r.path);
      else groups.set(key, { bucket, paths: [r.path], attempts, lastError: o.code });
    }
    for (const g of groups.values()) {
      for (const part of chunks(g.paths, WRITE_CHUNK)) {
        try {
          await deps.markFailed({ ...g, paths: part });
        } catch {
          unsaved += part.length; // the row stays as it was and is tried again
        }
      }
    }
  }

  const counts = `removed=${removed} failed=${failed}`;
  if (unsaved > 0) {
    return { status: 500, body: { removed, failed, unsaved }, log: `storage-cleanup: ${counts} unsaved=${unsaved}` };
  }
  return { status: 200, body: { removed, failed }, log: `storage-cleanup: ${counts}` };
}
