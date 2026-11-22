import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH_SIZE, handleCleanup, MAX_ATTEMPTS, sameSecret, SECRET_HEADER, storageErrorCode } from './cleanup.ts';
import type { CleanupDeps, QueuedRow, Settlement, StorageReply } from './cleanup.ts';

const SECRET = 'test-cleanup-secret-not-real-0123456789abcdef';
const P1 = 'business/11111111-1111-1111-1111-111111111111/m1abc-a.jpg';
const P2 = '00000000-0000-0000-0000-000000000004/00000000-0000-0000-0000-000000000099.jpg';
const P3 = 'staff/22222222-2222-2222-2222-222222222222/m1abc-b.jpg';
const BAD = 'business/11111111-1111-1111-1111-111111111111/bad\u0000name.jpg';
// What postgrest-js would put unescaped into a quoted in.(…) filter: a quote, a comma, brackets, a backslash.
const ODD = 'business/11111111-1111-1111-1111-111111111111/a"b,c(d)\\e f.jpg';
const row = (path: string, bucket = 'photos', attempts = 0): QueuedRow => ({ bucket, path, attempts });
// What @supabase/storage-js returns: the removed files, or a StorageApiError (message, status, statusCode, code); a
// network failure comes back as a StorageUnknownError (no status).
const removed = (paths: string[]): StorageReply => ({ data: paths.map((name) => ({ name })), error: null });
const apiError = (status: number, code: string | undefined, message: string): StorageReply =>
  ({ data: null, error: { name: 'StorageApiError', message, status, statusCode: code ?? String(status), code } });
const unknownError = (message: string): StorageReply =>
  ({ data: null, error: { name: 'StorageUnknownError', message, originalError: new TypeError(message) } });
const DB_CODE = /^[A-Za-z0-9_:-]{1,64}$/; // 0040's check on storage_cleanup.last_error

type Call = { op: 'fetch' | 'remove' | 'settle'; args: unknown };

/** A function run against an in-memory queue and a Storage that answers `storage(bucket, paths)`; records every call. */
function cleanup(opts: {
  rows?: QueuedRow[];
  storage?: (bucket: string, paths: string[]) => StorageReply | Promise<StorageReply>;
  secret?: string | undefined;
  header?: string | null;
  settleFails?: (s: Settlement) => boolean;
  fetchFails?: boolean;
} = {}) {
  const calls: Call[] = [];
  const settled: Settlement[] = [];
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
    settle: async (s) => {
      const copy = { bucket: s.bucket, done: [...s.done], failed: s.failed.map((f) => ({ ...f })) };
      calls.push({ op: 'settle', args: copy });
      if (opts.settleFails?.(copy)) throw new Error(`could not settle ${JSON.stringify(copy)}`);
      settled.push(copy);
    },
  };
  return { calls, settled, run: () => handleCleanup(deps) };
}
const removes = (calls: Call[]) => calls.filter((x) => x.op === 'remove').map((x) => x.args);
const settles = (calls: Call[]) => calls.filter((x) => x.op === 'settle').map((x) => x.args);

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
  const asked = removes(c.calls).flatMap((x) => (x as { paths: string[] }).paths);
  assert.deepEqual(asked, many.slice(0, 100).map((r) => r.path), 'never more than 100, in the order given');
  assert.deepEqual(reply.body, { removed: 100, gone: 0, failed: 0 });
  assert.equal(settles(c.calls).length, 1, 'one settle for the bucket: the paths go in the request body, not a URL');
});

test('a row that has failed five times is not tried again, even if handed over', async () => {
  const c = cleanup({ rows: [row(P1, 'photos', 5), row(P3, 'photos', 9), row(P2, 'pets', 4)] });
  const reply = await c.run();
  assert.deepEqual(removes(c.calls), [{ bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(c.settled, [{ bucket: 'pets', done: [P2], failed: [] }]);
  assert.deepEqual(reply.body, { removed: 1, gone: 0, failed: 0 });
});

test('files are removed with one call per bucket, buckets in queue order, and their rows settled', async () => {
  const c = cleanup({ rows: [row(P1), row(P2, 'pets'), row(P3)] });
  const reply = await c.run();
  assert.deepEqual(removes(c.calls), [{ bucket: 'photos', paths: [P1, P3] }, { bucket: 'pets', paths: [P2] }]);
  assert.deepEqual(c.settled, [{ bucket: 'photos', done: [P1, P3], failed: [] }, { bucket: 'pets', done: [P2], failed: [] }]);
  assert.deepEqual(reply, { status: 200, body: { removed: 3, gone: 0, failed: 0 }, log: 'storage-cleanup: removed=3 gone=0 failed=0' });
});

test('an empty queue: nothing to do, Storage is not called', async () => {
  const c = cleanup({ rows: [] });
  assert.deepEqual(await c.run(),
    { status: 200, body: { removed: 0, gone: 0, failed: 0 }, log: 'storage-cleanup: removed=0 gone=0 failed=0' });
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch']);
});

// ---------------------------------------------------------------- confirmation
test('rows are settled only after Storage confirms the removal', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const c = cleanup({ rows: [row(P1), row(P3)], storage: async (_b, p) => { await gate; return removed(p); } });
  const running = c.run();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch', 'remove'], 'nothing settled while Storage has not answered');
  release();
  await running;
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch', 'remove', 'settle']);
});

test('a refused or unanswered removal deletes no row', async () => {
  for (const storage of [
    () => apiError(500, undefined, 'Internal Server Error'),
    () => apiError(400, 'InvalidKey', 'Invalid key'),
    () => unknownError('fetch failed'),
    () => { throw new Error('fetch failed'); },
    () => ({ data: null, error: null }),
    () => ({ data: { message: 'ok' }, error: null }),
  ]) {
    const c = cleanup({ rows: [row(P1), row(P3)], storage });
    const reply = await c.run();
    assert.deepEqual(c.settled.flatMap((s) => s.done), []);
    assert.equal((reply.body as { failed: number }).failed, 2);
  }
});

test('removed and gone are counted apart: Storage lists what it removed, the rest was already gone', async () => {
  let c = cleanup({ rows: [row(P1), row(P3), row(P2, 'pets')], storage: (b, p) => (b === 'photos' ? removed([P1]) : removed([])) });
  assert.deepEqual(await c.run(), {
    status: 200, body: { removed: 1, gone: 2, failed: 0 }, log: 'storage-cleanup: removed=1 gone=2 failed=0',
  });
  assert.deepEqual(c.settled, [{ bucket: 'photos', done: [P1, P3], failed: [] }, { bucket: 'pets', done: [P2], failed: [] }],
    'gone rows are settled too');
  // "No such key" about a single file means the same.
  c = cleanup({ rows: [row(P2, 'pets')], storage: () => apiError(404, 'NoSuchKey', `Object not found: ${P2}`) });
  assert.deepEqual((await c.run()).body, { removed: 0, gone: 1, failed: 0 });
  assert.deepEqual(c.settled, [{ bucket: 'pets', done: [P2], failed: [] }]);
  // Storage listing more than it was asked for still counts no more than the batch.
  c = cleanup({ rows: [row(P1)], storage: () => removed([P1, P3]) });
  assert.deepEqual((await c.run()).body, { removed: 1, gone: 0, failed: 0 });
});

test('one bad path does not block the rest: a refused batch is tried file by file', async () => {
  const storage = (_b: string, paths: string[]) =>
    paths.includes(BAD) ? apiError(400, 'InvalidKey', `Invalid key: ${BAD}`) : removed(paths);
  const c = cleanup({ rows: [row(P1), row(BAD, 'photos', 2), row(P3), row(P2, 'pets')], storage });
  const reply = await c.run();
  assert.deepEqual(removes(c.calls), [
    { bucket: 'photos', paths: [P1, BAD, P3] },
    { bucket: 'photos', paths: [P1] }, { bucket: 'photos', paths: [BAD] }, { bucket: 'photos', paths: [P3] },
    { bucket: 'pets', paths: [P2] },
  ]);
  assert.deepEqual(c.settled, [
    { bucket: 'photos', done: [P1, P3], failed: [{ path: BAD, code: 'storage:InvalidKey', attempt: true }] },
    { bucket: 'pets', done: [P2], failed: [] },
  ]);
  assert.deepEqual(reply.body, { removed: 3, gone: 0, failed: 1 });
});

test('odd characters in a path (", comma, brackets, backslash, space) reach Storage and the settle exactly as queued', async () => {
  const c = cleanup({
    rows: [row(ODD), row(P1), row(`${ODD}-2`)],
    storage: (_b, p) => (p.length > 1 || p[0] === `${ODD}-2` ? apiError(400, 'InvalidKey', 'x') : removed(p)),
  });
  await c.run();
  assert.deepEqual(removes(c.calls)[0], { bucket: 'photos', paths: [ODD, P1, `${ODD}-2`] });
  assert.deepEqual(c.settled, [
    { bucket: 'photos', done: [ODD, P1], failed: [{ path: `${ODD}-2`, code: 'storage:InvalidKey', attempt: true }] },
  ]);
});

// ---------------------------------------------------------------- attempts
test('a refusal (4xx) or an unreadable reply uses up an attempt and keeps a short code', async () => {
  const c = cleanup({
    rows: [row(P1, 'photos', 0), row(P3, 'photos', 4), row(P2, 'pets', 0), row(ODD, 'odd', 1)],
    storage: (bucket) => (bucket === 'pets' ? apiError(404, 'NoSuchBucket', 'Bucket not found')
      : bucket === 'odd' ? { data: 'not a list', error: null } : apiError(403, 'AccessDenied', 'no')),
  });
  const reply = await c.run();
  assert.deepEqual(c.settled, [
    { bucket: 'photos', done: [], failed: [
      { path: P1, code: 'storage:AccessDenied', attempt: true }, { path: P3, code: 'storage:AccessDenied', attempt: true }] },
    { bucket: 'pets', done: [], failed: [{ path: P2, code: 'storage:NoSuchBucket', attempt: true }] },
    { bucket: 'odd', done: [], failed: [{ path: ODD, code: 'storage:bad_reply', attempt: true }] },
  ]);
  assert.deepEqual(reply, { status: 200, body: { removed: 0, gone: 0, failed: 4 }, log: 'storage-cleanup: removed=0 gone=0 failed=4' });
});

test('an outage (no answer, or a 5xx) keeps its code but uses no attempt', async () => {
  for (const [storage, code] of [
    [() => { throw new TypeError(`fetch failed for ${P1}`); }, 'storage:unreachable'],
    [() => unknownError(`fetch failed for ${P1}`), 'storage:unreachable'],
    [() => apiError(503, undefined, 'Service Unavailable'), 'storage:http_503'],
    [() => apiError(504, undefined, 'Gateway Timeout'), 'storage:http_504'],
    [() => apiError(500, 'InternalError', `boom ${P1}`), 'storage:InternalError'],
  ] as const) {
    const c = cleanup({ rows: [row(P1, 'photos', 4)], storage });
    const reply = await c.run();
    assert.deepEqual(c.settled, [{ bucket: 'photos', done: [], failed: [{ path: P1, code, attempt: false }] }], code);
    assert.deepEqual(reply.body, { removed: 0, gone: 0, failed: 1 });
  }
});

test('a row without a bucket or a path is never sent to Storage', async () => {
  const c = cleanup({ rows: [row(''), row(P1, ''), row(P3)] });
  const reply = await c.run();
  assert.deepEqual(removes(c.calls), [{ bucket: 'photos', paths: [P3] }]);
  assert.deepEqual(c.settled, [
    { bucket: 'photos', done: [P3], failed: [{ path: '', code: 'bad_row', attempt: true }] },
    { bucket: '', done: [], failed: [{ path: P1, code: 'bad_row', attempt: true }] },
  ]);
  assert.deepEqual(reply.body, { removed: 1, gone: 0, failed: 2 });
});

// ---------------------------------------------------------------- the function's own failures
test('a queue that cannot be read: 500, nothing removed', async () => {
  const c = cleanup({ fetchFails: true });
  assert.deepEqual(await c.run(), { status: 500, body: { error: 'queue_unreadable' }, log: 'storage-cleanup: queue_unreadable' });
  assert.deepEqual(c.calls.map((x) => x.op), ['fetch']);
});

test('a settle that fails is retried row by row; a row that still cannot be settled uses an attempt', async () => {
  const c = cleanup({
    rows: [row(P1), row(P3), row(BAD), row(P2, 'pets')],
    storage: (_b, p) => (p.includes(BAD) ? apiError(400, 'InvalidKey', 'x') : removed(p)),
    settleFails: (s) => s.done.includes(P3),
  });
  const reply = await c.run();
  assert.deepEqual(c.settled, [
    { bucket: 'photos', done: [P1], failed: [] },
    { bucket: 'photos', done: [], failed: [{ path: P3, code: 'settle_failed', attempt: true }] },
    { bucket: 'photos', done: [], failed: [{ path: BAD, code: 'storage:InvalidKey', attempt: true }] },
    { bucket: 'pets', done: [P2], failed: [] },
  ], 'the row is not left at the head of the queue for ever: after five such runs it is no longer fetched');
  assert.deepEqual(reply, {
    status: 500, body: { removed: 3, gone: 0, failed: 1, unsaved: 1 }, log: 'storage-cleanup: removed=3 gone=0 failed=1 unsaved=1',
  });
});

test('a lone row whose settle fails is not tried twice the same way', async () => {
  const c = cleanup({ rows: [row(P1)], settleFails: (s) => s.done.length > 0 });
  const reply = await c.run();
  assert.deepEqual(settles(c.calls), [
    { bucket: 'photos', done: [P1], failed: [] },
    { bucket: 'photos', done: [], failed: [{ path: P1, code: 'settle_failed', attempt: true }] },
  ]);
  assert.equal(reply.status, 500);
});

test('when nothing can be written at all, the run stops instead of trying every row', async () => {
  const c = cleanup({ rows: [row(P1), row(P3), row(BAD), row(P2, 'pets')], settleFails: () => true });
  const reply = await c.run();
  assert.equal(settles(c.calls).length, 3, 'the bucket, its first row, and marking that row');
  assert.deepEqual(removes(c.calls), [{ bucket: 'photos', paths: [P1, P3, BAD] }], 'the next bucket waits for the next run');
  assert.deepEqual(reply, {
    status: 500, body: { removed: 3, gone: 0, failed: 0, unsaved: 3 }, log: 'storage-cleanup: removed=3 gone=0 failed=0 unsaved=3',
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
  assert.equal(storageErrorCode({ name: 'StorageUnknownError', message: `fetch failed ${P1}` }), 'storage:unreachable');
  for (const e of [new Error(P1), { message: P1 }, P1, null, undefined, 42]) assert.equal(storageErrorCode(e), 'storage:error');
});

test('no file path or person data in the log, the reply or last_error', async () => {
  const paths = [P1, P2, P3, BAD, ODD];
  const leaks = (s: string) => paths.some((p) => s.includes(p)) || /business\/|staff\/|00000000-/.test(s);
  const seen: string[] = [];
  const storages = [
    (_b: string, p: string[]) => (p.includes(BAD) ? apiError(400, 'InvalidKey', `Invalid key: ${BAD}`) : removed(p)),
    (_b: string, p: string[]) => apiError(400, p[0], `Invalid key: ${p.join(', ')}`), // a "code" that is a path
    () => { throw new Error(`fetch failed: ${P1}`); },
    () => unknownError(`fetch failed: ${ODD}`),
    () => ({ data: null, error: { message: `${P2} not deleted` } }),
  ];
  for (const storage of storages) {
    for (const extra of [{}, { settleFails: () => true }, { settleFails: (s: Settlement) => s.done.length > 0 }, { fetchFails: true }]) {
      const c = cleanup({ rows: [row(P1), row(BAD), row(P3), row(ODD), row(P2, 'pets')], storage, ...extra });
      const reply = await c.run();
      const codes = settles(c.calls).flatMap((s) => (s as Settlement).failed.map((f) => f.code));
      seen.push(reply.log, JSON.stringify(reply.body), ...codes);
      assert.match(reply.log, /^storage-cleanup: ([a-z_]+|removed=\d+ gone=\d+ failed=\d+( unsaved=\d+)?)$/);
      for (const code of codes) assert.match(code, DB_CODE, 'fits 0040\'s check');
    }
  }
  for (const s of seen) assert.equal(leaks(s), false, s);
});
