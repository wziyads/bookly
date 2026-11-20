import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const dir = new URL('../migrations/', import.meta.url).pathname;

// The Supabase CLI applies only files named <digits>_<name>.sql and skips the rest, so the
// harness refuses to run unless every migration has that shape and a unique numeric prefix.
export function checkMigrationNames(files) {
  const seen = new Set();
  for (const f of files) {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(f)) throw new Error(`bad migration file name: ${f}`);
    const n = f.slice(0, 4);
    if (seen.has(n)) throw new Error(`duplicate migration prefix: ${n}`);
    seen.add(n);
  }
  return files;
}

export function migrationFiles() {
  return checkMigrationNames(readdirSync(dir).sort());
}

export async function makeDb() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      phone text,
      raw_user_meta_data jsonb default '{}'
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const f of migrationFiles()) {
    await db.exec(readFileSync(dir + f, 'utf8'));
  }
  await db.exec(`
    grant usage on schema auth, public to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to anon, authenticated;
  `);
  return db;
}

export async function as(db, uid, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

export async function expectCode(promise, code) {
  await assert.rejects(promise, e => e.message.includes(`APP:${code}`));
}

export const ry = local => `${local.replace(' ', 'T')}:00+03:00`;
