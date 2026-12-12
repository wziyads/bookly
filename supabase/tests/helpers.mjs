import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: on Windows pathname gives '/C:/...', which fs reads as 'C:\C:\...'.
const dir = fileURLToPath(new URL('../migrations/', import.meta.url));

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

/** A database with every migration, or only those before a prefix (makeDb({ before: '0042' }): the live schema of the day). */
export async function makeDb({ before } = {}) {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    -- The server's role (Edge Functions with the service key). It gets no default privileges here: what the server needs
    -- must be granted explicitly by the migrations, as Supabase is moving away from default grants on new tables.
    create role service_role nologin;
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
    -- Stand-in for Supabase Storage: just enough for migrations to create a bucket and storage.objects policies.
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text references storage.buckets(id),
      name text not null,
      owner uuid
    );
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    grant usage on schema storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    grant select on storage.buckets to anon, authenticated;
    grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  `);
  for (const f of migrationFiles()) {
    if (before && f >= before) break;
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

// Plan 53: a visitor calling a signed-in-only function is refused at the door (EXECUTE revoked from anon),
// before the function's own auth_required check can run (that check is tested for every one in 40-function-grants).
export async function expectVisitorRefused(promise) {
  await assert.rejects(promise, e => /permission denied for function/.test(e.message));
}

export const ry = local => `${local.replace(' ', 'T')}:00+03:00`;
