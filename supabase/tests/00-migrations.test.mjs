import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkMigrationNames, migrationFiles } from './helpers.mjs';

test('every migration file has a CLI-compatible name and a unique prefix', () => {
  const files = migrationFiles();
  assert.ok(files.length >= 12);
  assert.equal(files[0], '0001_reference.sql');
});

test('the name check rejects suffixed, non-sql and duplicate names', () => {
  assert.throws(() => checkMigrationNames(['0004b_prayer_fix.sql']), /bad migration file name/);
  assert.throws(() => checkMigrationNames(['0004_Prayer.sql']), /bad migration file name/);
  assert.throws(() => checkMigrationNames(['notes.txt']), /bad migration file name/);
  assert.throws(() => checkMigrationNames(['0004_a.sql', '0004_b.sql']), /duplicate migration prefix/);
  assert.deepEqual(checkMigrationNames(['0001_a.sql', '0002_b_c.sql']), ['0001_a.sql', '0002_b_c.sql']);
});

test('hidden files in the migrations folder are ignored', () => {
  const stray = fileURLToPath(new URL('../migrations/.DS_Store', import.meta.url));
  writeFileSync(stray, '');
  try {
    assert.ok(!migrationFiles().includes('.DS_Store'));
  } finally { rmSync(stray); }
});
