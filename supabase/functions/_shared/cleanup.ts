// Storage clean-up (Plan 16). Everything the storage-cleanup Edge Function decides lives here, free of Deno APIs and
// written in erasable TypeScript only, so Node's test runner (type stripping) can run it as is.
// The queue is public.storage_cleanup (0030, 0037, 0040): (bucket, path) of files whose rows are gone, with attempts
// and last_error. Storage's bulk removal answers with the files it removed; a file already gone is simply not listed.
// Rows are settled through 0040's _cleanup_settle, so paths travel in a request body, never in a URL filter.

/** The header carrying the shared secret (Vault 'storage_cleanup_secret' on the database side). */
export const SECRET_HEADER = 'x-cleanup-secret';
/** Rows per run, oldest first. */
export const BATCH_SIZE = 100;
/** A row that has failed this many times is no longer tried; it stays for an admin (the same number as 0040). */
export const MAX_ATTEMPTS = 5;
/** A shorter function secret is not a lock: the function then runs as if it had none. */
export const MIN_SECRET_LENGTH = 32;

export type QueuedRow = { bucket: string; path: string; attempts: number };
/** What @supabase/storage-js's remove() returns: the removed files, or a StorageError. */
export type StorageReply = { data: unknown; error: unknown };
/** A row that could not be settled as done: its short code (never a path) and whether it uses up an attempt. */
export type Failure = { path: string; code: string; attempt: boolean };
/** One call to _cleanup_settle: rows to delete (removed or already gone) and rows to mark, all in one bucket. */
export type Settlement = { bucket: string; done: string[]; failed: Failure[] };

export type CleanupDeps = {
  /** STORAGE_CLEANUP_SECRET, the function's own copy of the secret. */
  secret: string | undefined;
  /** The request's x-cleanup-secret header. */
  header: string | null | undefined;
  /** Queued rows with fewer than maxAttempts failures, oldest first, at most limit. */
  fetchRows: (q: { limit: number; maxAttempts: number }) => Promise<QueuedRow[]>;
  /** storage.from(bucket).remove(paths); may throw when Storage cannot be reached. */
  remove: (bucket: string, paths: string[]) => Promise<StorageReply>;
  /** _cleanup_settle(bucket, done, failed): all or nothing; throws when it could not be written. */
  settle: (s: Settlement) => Promise<void>;
};

/** What the function answers; `log` is its one log line and carries counts or a reason code only. */
export type CleanupReply = { status: number; body: Record<string, unknown>; log: string };

/** Storage's answer about some files: confirmed (`listed` of them removed now, the rest already gone), or a failure. */
type Outcome = { ok: true; listed: number } | { ok: false; code: string; attempt: boolean };

const SAFE_CODE = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

const fields = (x: unknown) => (x !== null && typeof x === 'object' ? x : {}) as Record<string, unknown>;
const httpStatus = (e: Record<string, unknown>) => (typeof e.status === 'number' ? e.status : Number(e.statusCode));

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

/**
 * A short code for a Storage error: its code word (NoSuchBucket, InvalidKey…) or HTTP status; never its message, which
 * can carry the path. storage-js reports a network failure as a StorageUnknownError (no status): unreachable.
 */
export function storageErrorCode(error: unknown): string {
  const e = fields(error);
  if (e.name === 'StorageUnknownError') return 'storage:unreachable';
  if (typeof e.code === 'string' && SAFE_CODE.test(e.code)) return `storage:${e.code}`;
  const status = httpStatus(e);
  if (Number.isInteger(status) && status >= 100 && status <= 599) return `storage:http_${status}`;
  return 'storage:error';
}

/** Only a refusal (4xx) uses up an attempt; an outage (no answer, a 5xx, no status at all) does not. */
function isRefusal(error: unknown): boolean {
  const status = httpStatus(fields(error));
  return Number.isInteger(status) && status >= 400 && status <= 499;
}

/** Storage's answer to removing `count` files. */
function readRemoval(reply: StorageReply, count: number): Outcome {
  if (reply.error == null) {
    return Array.isArray(reply.data)
      ? { ok: true, listed: Math.min(reply.data.length, count) }
      : { ok: false, code: 'storage:bad_reply', attempt: true };
  }
  const code = storageErrorCode(reply.error);
  // "No such key" about one file: it is already gone. About several it says nothing of each.
  if (count === 1 && code === 'storage:NoSuchKey') return { ok: true, listed: 0 };
  return { ok: false, code, attempt: isRefusal(reply.error) };
}

async function tryRemove(deps: CleanupDeps, bucket: string, paths: string[]): Promise<Outcome> {
  let reply: StorageReply;
  try {
    reply = await deps.remove(bucket, paths);
  } catch {
    return { ok: false, code: 'storage:unreachable', attempt: false };
  }
  return readRemoval(reply, paths.length);
}

async function trySettle(deps: CleanupDeps, s: Settlement): Promise<boolean> {
  try {
    await deps.settle(s);
    return true;
  } catch {
    return false;
  }
}

/**
 * Settle a bucket's rows in one call. If that fails, each row on its own, so one row does not hold back the rest; a
 * row that still cannot be settled is marked settle_failed with an attempt, so it does not stay at the head of the
 * queue for ever. If even that cannot be written, the database is out of reach: stop (`down`).
 */
async function settleBucket(deps: CleanupDeps, bucket: string, done: string[], failed: Failure[]): Promise<{ unsaved: number; down: boolean }> {
  if (done.length + failed.length === 0 || (await trySettle(deps, { bucket, done, failed }))) return { unsaved: 0, down: false };
  const rows: Settlement[] = [
    ...done.map((path) => ({ bucket, done: [path], failed: [] })),
    ...failed.map((f) => ({ bucket, done: [], failed: [f] })),
  ];
  let unsaved = 0;
  for (let i = 0; i < rows.length; i++) {
    const s = rows[i];
    if (rows.length > 1 && (await trySettle(deps, s))) continue; // a lone row was just tried
    unsaved += 1;
    const path = s.done.length > 0 ? s.done[0] : s.failed[0].path;
    if (!(await trySettle(deps, { bucket, done: [], failed: [{ path, code: 'settle_failed', attempt: true }] }))) {
      return { unsaved: unsaved + rows.length - i - 1, down: true };
    }
  }
  return { unsaved, down: false };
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
  let gone = 0;
  let failed = 0;
  let unsaved = 0;
  for (const [bucket, all] of byBucket) {
    const done: string[] = [];
    const failures: Failure[] = [];
    const settleOne = (paths: string[], o: Outcome) => {
      if (o.ok) {
        done.push(...paths);
        removed += o.listed;
        gone += paths.length - o.listed;
      } else {
        for (const path of paths) failures.push({ path, code: o.code, attempt: o.attempt });
        failed += paths.length;
      }
    };

    const good: string[] = [];
    for (const r of all) {
      // Never sent to Storage: an empty name is not a file.
      if (typeof bucket === 'string' && bucket !== '' && typeof r.path === 'string' && r.path !== '') good.push(r.path);
      else settleOne([r.path], { ok: false, code: 'bad_row', attempt: true });
    }
    if (good.length > 0) {
      const whole = await tryRemove(deps, bucket, good);
      if (whole.ok || good.length === 1) {
        settleOne(good, whole);
      } else {
        // One bad path must not hold back the rest: each file on its own.
        for (const path of good) settleOne([path], await tryRemove(deps, bucket, [path]));
      }
    }

    const r = await settleBucket(deps, bucket, done, failures);
    unsaved += r.unsaved;
    if (r.down) break; // the other buckets wait for the next run
  }

  const counts = `removed=${removed} gone=${gone} failed=${failed}`;
  if (unsaved > 0) {
    return { status: 500, body: { removed, gone, failed, unsaved }, log: `storage-cleanup: ${counts} unsaved=${unsaved}` };
  }
  return { status: 200, body: { removed, gone, failed }, log: `storage-cleanup: ${counts}` };
}
