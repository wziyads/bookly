import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BATCH_SIZE, handleCleanup, MAX_ATTEMPTS, sameSecret, SECRET_HEADER, storageErrorCode, WRITE_CHUNK,
} from './cleanup.ts';
import type { CleanupDeps, FailedRows, QueuedRow, StorageReply } from './cleanup.ts';

const SECRET = 'test-cleanup-secret-not-real-0123456789abcdef';
const P1 = 'business/11111111-1111-1111-1111-111111111111/m1abc-a.jpg';
const P2 = '00000000-0000-0000-0000-000000000004/00000000-0000-0000-0000-000000000099.jpg';
const P3 = 'staff/22222222-2222-2222-2222-222222222222/m1abc-b.jpg';
const BAD = 'business/11111111-1111-1111-1111-111111111111/bad\u0000name.jpg';
const row = (path: string, bucket = 'photos', attempts = 0): QueuedRow => ({ bucket, path, attempts });
// What @supabase/storage-js returns: the removed files, or a StorageApiError (message, status, statusCode, code).
const removed = (paths: string[]): StorageReply => ({ data: paths.map((name) => ({ name })), error: null });
const apiError = (status: number, code: string | undefined, message: string): StorageReply =>
  ({ data: null, error: { name: 'StorageApiError', message, status, statusCode: code ?? String(status), code } });
const DB_CODE = /^[A-Za-z0-9_:-]{1,64}$/; // 0040's check on storage_cleanup.last_error

type Call = { op: 'fetch' | 'remove' | 'delete' | 'mark'; args: unknown };

/** A function run against an in-memory queue and a Storage that answers `storage(bucket, paths)`; records every call. */
function cleanup(opts: {
  rows?: QueuedRow[];
  storage?: (bucket: string, paths: string[]) => StorageReply | Promise<StorageReply>;
  secret?: string | undefined;
  header?: string | null;
  deleteFails?: (bucket: string) => boolean;
  fetchFails?: boolean;
} = {}) {
  const calls: Call[] = [];
  const deleted: { bucket: string; paths: string[] }[] = [];
  const marked: FailedRows[] = [];
  const deps: CleanupDeps = {
    secret: 'secret' in opts ? opts.secret : SECRET,
    header: 'header' in opts ? opts.header : SECRET,
    fetchRows: async (q) => {
      calls.push({ op: 'fetch', args: q });
      if (opts.fetchFails) throw new Error(`relation storage_cleanup: ${P1}`);
      return opts.rows ?? [];
    },
    remove: async (bucket, paths) => {
      calls.push({ op: 'remove', args: { bucket, paths: [...paths] } });
      return (opts.storage ?? ((_b: string, p: string[]) => removed(p)))(bucket, paths);
    },
    deleteRows: async (bucket, paths) => {
      calls.push({ op: 'delete', args: { bucket, paths: [...paths] } });
      if (opts.deleteFails?.(bucket)) throw new Error(`could not delete ${paths.join(',')}`);
      deleted.push({ bucket, paths: [...paths] });
    },
    markFailed: async (f) => {
      calls.push({ op: 'mark', args: f });
      marked.push({ ...f, paths: [...f.paths] });
    },
  };
  return { calls, deleted, marked, run: () => handleCleanup(deps) };
}
const deletedPaths = (d: { paths: string[] }[]) => d.flatMap((x) => x.paths).sort();

// ---------------------------------------------------------------- the lock
test('a forged call is refused (401) and removes nothing', async () => {
  for (const header of [undefined, null, '', 'wrong', SECRET.slice(0, -1), `${SECRET}x`, SECRET.toUpperCase(), `Bearer ${SECRET}`]) {
    const c = cleanup({ header: header as string | null, rows: [row(P1)] });
    const reply = await c.run();
    assert.equal(reply.status, 401, String(header));
    assert.deepEqual(reply.body, { error: 'unauthorized' });
    assert.equal(reply.log, 'storage-cleanup: unauthorized');
    assert.deepEqual(c.calls, [], 'the queue is not even read');
  }
});

test('without the function secret, or with one too short to be a lock, nothing runs and the queue is kept', async () => {
  for (const [secret, log] of [[undefined, 'not_configured'], ['', 'not_configured'], ['   ', 'not_configured'],
    ['short-secret', 'secret_too_short'], ['x'.repeat(31), 'secret_too_short']] as const) {
    const c = cleanup({ secret, header: secret ?? '', rows: [row(P1)] });
    const reply = await c.run();
    assert.equal(reply.status, 503, String(secret));
    assert.deepEqual(reply.body, { error: 'not_configured' });
    assert.equal(reply.log, `storage-cleanup: ${log}`);
    assert.deepEqual(c.calls, []);
  }
});

test('the secret is compared whole, ignoring surrounding spaces only', async () => {
  assert.equal(await sameSecret(SECRET, SECRET), true);
  for (const other of ['', SECRET.slice(1), `${SECRET}${SECRET}`, SECRET.replace(/.$/, '0'), SECRET.replace(/^./, 'T')]) {
    assert.equal(await sameSecret(SECRET, other), false, other);
  }
  const c = cleanup({ secret: ` ${SECRET}\n`, header: `${SECRET} ` }); // a secret saved with a newline still works
  assert.equal((await c.run()).status, 200);
  assert.equal(SECRET_HEADER, 'x-cleanup-secret');
});

// ---------------------------------------------------------------- the batch
test('with the right secret: up to 100 rows are asked for, oldest first, and none past five attempts', async () => {
  assert.equal(BATCH_SIZE, 100);
  assert.equal(MAX_ATTEMPTS, 5);
  const many = Array.from({ length: 120 }, (_, i) => row(`business/b/${String(i).padStart(3, '0')}.jpg`));
  const c = cleanup({ rows: many });
  const reply = await c.run();
  assert.deepEqual(c.calls[0], { op: 'fetch', args: { limit: 100, maxAttempts: 5 } });
  const asked = c.calls.filter((x) => x.op === 'remove').flatMap((x) => (x.args as { paths: string[] }).paths);
  assert.deepEqual(asked, many.slice(0, 100).map((r) => r.path), 'never more than 100, in the order given');
  assert.deepEqual(reply.body, { removed: 100, failed: 0 });
});

test('a row that has failed five times is not tried again, even if handed over', async () => {
  const c = cleanup({ rows: [row(P1, 'photos', 5), row(P3, 'photos', 9), row(P2, 'pets', 4)] });
  const reply = await c.run();
  assert.deepEqual(c.calls.filter((x) => x.op === 'remove').map((x) => x.args), [{ bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(c.deleted, [{ bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(reply.body, { removed: 1, failed: 0 });
});

test('files are removed with one call per bucket, buckets in queue order, and their rows deleted', async () => {
  const c = cleanup({ rows: [row(P1), row(P2, 'pets'), row(P3)] });
  const reply = await c.run();
  assert.deepEqual(c.calls.filter((x) => x.op === 'remove').map((x) => x.args),
    [{ bucket: 'photos', paths: [P1, P3] }, { bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(c.deleted, [{ bucket: 'photos', paths: [P1, P3] }, { bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(c.marked, []);
  assert.deepEqual(reply, { status: 200, body: { removed: 3, failed: 0 }, log: 'storage-cleanup: removed=3 failed=0' });
});

test('an empty queue: nothing to do, Storage is not called', async () => {
  const c = cleanup({ rows: [] });
  assert.deepEqual(await c.run(), { status: 200, body: { removed: 0, failed: 0 }, log: 'storage-cleanup: removed=0 failed=0' });
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch']);
});

// ---------------------------------------------------------------- confirmation
test('rows are deleted only after Storage confirms the removal', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const c = cleanup({ rows: [row(P1), row(P3)], storage: async (_b, p) => { await gate; return removed(p); } });
  const running = c.run();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch', 'remove'], 'nothing deleted while Storage has not answered');
  release();
  await running;
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch', 'remove', 'delete']);
});

test('a refused or unanswered removal deletes no row', async () => {
  for (const storage of [
    () => apiError(500, undefined, 'Internal Server Error'),
    () => { throw new Error('fetch failed'); },
    () => ({ data: null, error: null }),
    () => ({ data: { message: 'ok' }, error: null }),
  ]) {
    const c = cleanup({ rows: [row(P1), row(P3)], storage });
    const reply = await c.run();
    assert.deepEqual(c.deleted, []);
    assert.equal((reply.body as { failed: number }).failed, 2);
  }
});

test('a file already gone counts as removed', async () => {
  // Storage answers a bulk removal with the files it removed; one already gone is simply not listed.
  let c = cleanup({ rows: [row(P1), row(P3)], storage: () => removed([P1]) });
  assert.deepEqual((await c.run()).body, { removed: 2, failed: 0 });
  assert.deepEqual(deletedPaths(c.deleted), [P1, P3].sort());
  // And "no such key" about a single file means the same.
  c = cleanup({ rows: [row(P2, 'pets')], storage: () => apiError(404, 'NoSuchKey', `Object not found: ${P2}`) });
  assert.deepEqual((await c.run()).body, { removed: 1, failed: 0 });
  assert.deepEqual(c.deleted, [{ bucket: 'pets', paths: [P2] }]);
});

test('one bad path does not block the rest: a refused batch is tried file by file', async () => {
  const storage = (_b: string, paths: string[]) =>
    paths.includes(BAD) ? apiError(400, 'InvalidKey', `Invalid key: ${BAD}`) : removed(paths);
  const c = cleanup({ rows: [row(P1), row(BAD, 'photos', 2), row(P3), row(P2, 'pets')], storage });
  const reply = await c.run();
  assert.deepEqual(c.calls.filter((x) => x.op === 'remove').map((x) => x.args), [
    { bucket: 'photos', paths: [P1, BAD, P3] },
    { bucket: 'photos', paths: [P1] }, { bucket: 'photos', paths: [BAD] }, { bucket: 'photos', paths: [P3] },
    { bucket: 'pets', paths: [P2] },
  ]);
  assert.deepEqual(deletedPaths(c.deleted), [P1, P2, P3].sort());
  assert.deepEqual(c.marked, [{ bucket: 'photos', paths: [BAD], attempts: 3, lastError: 'storage:InvalidKey' }]);
  assert.deepEqual(reply.body, { removed: 3, failed: 1 });
});

test('a failure adds one attempt and keeps a short code; the fifth failure is the last', async () => {
  const c = cleanup({
    rows: [row(P1, 'photos', 0), row(P3, 'photos', 4), row(P2, 'pets', 0)],
    storage: (bucket) => (bucket === 'pets' ? apiError(404, 'NoSuchBucket', 'Bucket not found') : apiError(503, undefined, 'busy')),
  });
  const reply = await c.run();
  assert.deepEqual(c.marked, [
    { bucket: 'photos', paths: [P1], attempts: 1, lastError: 'storage:http_503' },
    { bucket: 'photos', paths: [P3], attempts: 5, lastError: 'storage:http_503' },
    { bucket: 'pets', paths: [P2], attempts: 1, lastError: 'storage:NoSuchBucket' },
  ]);
  assert.deepEqual(c.deleted, []);
  assert.deepEqual(reply, { status: 200, body: { removed: 0, failed: 3 }, log: 'storage-cleanup: removed=0 failed=3' });
  // On the next run the row on its fifth attempt is not tried.
  const next = cleanup({ rows: [row(P3, 'photos', 5)] });
  await next.run();
  assert.deepEqual(next.calls.map((x) => x.op), ['fetch']);
});

test('Storage that cannot be reached marks the rows storage:unreachable', async () => {
  const c = cleanup({ rows: [row(P1), row(P3)], storage: () => { throw new TypeError(`fetch failed for ${P1}`); } });
  await c.run();
  assert.deepEqual(c.marked, [{ bucket: 'photos', paths: [P1, P3], attempts: 1, lastError: 'storage:unreachable' }]);
});

test('a row without a bucket or a path is never sent to Storage', async () => {
  const c = cleanup({ rows: [row(''), row(P1, ''), row(P3)] });
  const reply = await c.run();
  assert.deepEqual(c.calls.filter((x) => x.op === 'remove').map((x) => x.args), [{ bucket: 'photos', paths: [P3] }]);
  assert.deepEqual(c.marked, [
    { bucket: 'photos', paths: [''], attempts: 1, lastError: 'bad_row' },
    { bucket: '', paths: [P1], attempts: 1, lastError: 'bad_row' },
  ]);
  assert.deepEqual(reply.body, { removed: 1, failed: 2 });
});

test('row writes go in chunks of at most 25 paths (PostgREST carries them in the URL)', async () => {
  assert.equal(WRITE_CHUNK, 25);
  const ok = Array.from({ length: 60 }, (_, i) => row(`business/b/ok-${i}.jpg`));
  const bad = Array.from({ length: 30 }, (_, i) => row(`x-${i}`, 'gone'));
  const c = cleanup({ rows: [...ok, ...bad], storage: (b, p) => (b === 'gone' ? apiError(404, 'NoSuchBucket', 'x') : removed(p)) });
  await c.run();
  assert.deepEqual(c.deleted.map((d) => d.paths.length), [25, 25, 10]);
  assert.deepEqual(c.marked.map((m) => m.paths.length), [25, 5]);
  assert.deepEqual(deletedPaths(c.deleted), ok.map((r) => r.path).sort());
});

// ---------------------------------------------------------------- the function's own failures
test('a queue that cannot be read: 500, nothing removed', async () => {
  const c = cleanup({ fetchFails: true });
  assert.deepEqual(await c.run(), { status: 500, body: { error: 'queue_unreadable' }, log: 'storage-cleanup: queue_unreadable' });
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch']);
});

test('a row write that fails is counted (500) and the other buckets still go', async () => {
  const c = cleanup({ rows: [row(P1), row(P2, 'pets')], deleteFails: (b) => b === 'photos' });
  const reply = await c.run();
  assert.deepEqual(c.deleted, [{ bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(reply, {
    status: 500, body: { removed: 2, failed: 0, unsaved: 1 }, log: 'storage-cleanup: removed=2 failed=0 unsaved=1',
  });
});

// ---------------------------------------------------------------- privacy
test('storage error codes: the code or the HTTP status, never the message', () => {
  assert.equal(storageErrorCode({ message: `Invalid key: ${P1}`, status: 400, statusCode: '400', code: 'InvalidKey' }), 'storage:InvalidKey');
  assert.equal(storageErrorCode({ message: 'Bucket not found', status: 404, statusCode: '404', code: 'NoSuchBucket' }), 'storage:NoSuchBucket');
  assert.equal(storageErrorCode({ message: P1, status: 400, statusCode: '400', code: P1 }), 'storage:http_400');
  assert.equal(storageErrorCode({ message: P1, status: 502, statusCode: '502' }), 'storage:http_502');
  assert.equal(storageErrorCode({ message: P1, statusCode: '403' }), 'storage:http_403');
  assert.equal(storageErrorCode({ message: P1, code: 'x'.repeat(41) }), 'storage:error');
  for (const e of [new Error(P1), { message: P1 }, P1, null, undefined, 42]) assert.equal(storageErrorCode(e), 'storage:error');
});

test('no file path or person data in the log, the reply or last_error', async () => {
  const paths = [P1, P2, P3, BAD];
  const leaks = (s: string) => paths.some((p) => s.includes(p)) || /business\/|staff\/|00000000-/.test(s);
  const seen: string[] = [];
  const storages = [
    (_b: string, p: string[]) => (p.includes(BAD) ? apiError(400, 'InvalidKey', `Invalid key: ${BAD}`) : removed(p)),
    (_b: string, p: string[]) => apiError(400, p[0], `Invalid key: ${p.join(', ')}`), // a "code" that is a path
    () => { throw new Error(`fetch failed: ${P1}`); },
    () => ({ data: null, error: { message: `${P2} not deleted` } }),
  ];
  for (const storage of storages) {
    for (const extra of [{}, { deleteFails: () => true }, { fetchFails: true }]) {
      const c = cleanup({ rows: [row(P1), row(BAD), row(P3), row(P2, 'pets')], storage, ...extra });
      const reply = await c.run();
      seen.push(reply.log, JSON.stringify(reply.body), ...c.marked.map((m) => m.lastError));
      assert.match(reply.log, /^storage-cleanup: ([a-z_]+|removed=\d+ failed=\d+( unsaved=\d+)?)$/);
      for (const m of c.marked) assert.match(m.lastError, DB_CODE, 'fits 0040\'s check');
    }
  }
  for (const s of seen) assert.equal(leaks(s), false, s);
});
