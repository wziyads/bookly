import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { findLiveValues } from './demo-bundle-check.mjs';

function bundleDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'demo-bundle-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

// The library itself mentions these words, so they alone must not count as live values.
const LIBRARY_TEXT = 'if (key.startsWith("sb_publishable")) {} // see https://supabase.com/docs and supabase.co';

test('a demo bundle with only library mentions passes', () => {
  const dir = bundleDir({ '_expo/static/js/ios/entry.hbc': LIBRARY_TEXT, 'metadata.json': '{}' });
  assert.deepEqual(findLiveValues(dir), { bundles: 1, found: [] });
});

test('a project address in any bundle is found', () => {
  const dir = bundleDir({
    '_expo/static/js/ios/entry.hbc': LIBRARY_TEXT,
    '_expo/static/js/android/entry.hbc': 'url:"https://abcdefghijklmnopqrst.supabase.co"',
  });
  const { found } = findLiveValues(dir);
  assert.equal(found.length, 1);
  assert.match(found[0], /android\/entry\.hbc: Supabase project address/);
});

test('a publishable key is found, and the key itself is not repeated', () => {
  const dir = bundleDir({ '_expo/static/js/ios/entry.hbc': 'key:"sb_publishable_AbCdEfGhIjKlMnOpQrStUv_123"' });
  const { found } = findLiveValues(dir);
  assert.equal(found.length, 1);
  assert.match(found[0], /Supabase publishable key/);
  assert.doesNotMatch(found[0], /AbCdEf/);
});

test('library text that Hermes packs next to another string is not taken for a key', () => {
  // Hermes stores strings back to back, so the library's bare "sb_publishable_" can run into the next string.
  const dir = bundleDir({ '_expo/static/js/ios/entry.hbc': 'sb_publishable__extendSomethingLongEnough' });
  assert.deepEqual(findLiveValues(dir).found, []);
});

test('a known live value is found wherever it appears, named by its source and not repeated', () => {
  const dir = bundleDir({ '_expo/static/js/ios/entry.hbc': 'x=some-unusual-live-value-1234;' });
  const known = [{ name: 'EXPO_PUBLIC_SUPABASE_KEY (.env.local)', value: 'some-unusual-live-value-1234' }];
  const { found } = findLiveValues(dir, known);
  assert.deepEqual(found, ['_expo/static/js/ios/entry.hbc: EXPO_PUBLIC_SUPABASE_KEY (.env.local)']);
});

test('empty known values are ignored rather than matching everything', () => {
  const dir = bundleDir({ '_expo/static/js/ios/entry.hbc': LIBRARY_TEXT });
  assert.deepEqual(findLiveValues(dir, [{ name: 'EXPO_PUBLIC_SUPABASE_URL (shell)', value: '' }]).found, []);
});

test('a legacy anon key (JWT) is found', () => {
  // nosemgrep: detected-jwt-token -- a made-up key (no project, anon role) to test the detector itself
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIn0.sig';
  const dir = bundleDir({ '_expo/static/js/ios/entry.js': `key:"${jwt}"` });
  assert.match(findLiveValues(dir).found[0], /Supabase key \(JWT\)/);
});

test('a folder with no bundle at all is reported, so an empty export cannot pass', () => {
  const dir = bundleDir({ 'metadata.json': '{}' });
  assert.deepEqual(findLiveValues(dir), { bundles: 0, found: [] });
});
