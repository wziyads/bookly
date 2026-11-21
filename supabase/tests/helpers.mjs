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
  // Hidden files (macOS adds .DS_Store) are not migrations; the Supabase CLI skips them too.
  return checkMigrationNames(readdirSync(dir).filter(f => !f.startsWith('.')).sort());
}

export async function makeDb() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      phone text,
      phone_confirmed_at timestamptz,
      raw_user_meta_data jsonb default '{}'
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    -- Imitate Supabase's defaults for the role that runs migrations: client roles may use the
    -- schemas and receive every privilege on new tables, functions and sequences. The migrations
    -- themselves must narrow this (0011, 0013); the harness grants nothing afterwards.
    grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  `);
  for (const f of migrationFiles()) {
    await db.exec(readFileSync(dir + f, 'utf8'));
  }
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
