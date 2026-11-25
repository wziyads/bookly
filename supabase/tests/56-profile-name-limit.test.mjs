import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

test('a profile name of 80 characters is kept; 81 is refused for the user and on any write', async () => {
  await as(db, F.CUST_M, 'update profiles set full_name = $1 where id = $2', ['أ'.repeat(80), F.CUST_M]);
  assert.equal((await db.query('select char_length(full_name)::int n from profiles where id = $1', [F.CUST_M])).rows[0].n, 80);
  await assert.rejects(as(db, F.CUST_M, 'update profiles set full_name = $1 where id = $2', ['أ'.repeat(81), F.CUST_M]),
    (e) => /profiles_full_name_len/.test(e.message));
  await assert.rejects(db.query('update profiles set full_name = $1 where id = $2', ['x'.repeat(81), F.CUST_M]),
    (e) => /profiles_full_name_len/.test(e.message));
});
