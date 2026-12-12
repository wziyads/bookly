// Checks an `expo export` folder for live Supabase values before it is published as the demo.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Reported paths use '/' on every system (Windows' relative() gives '\').
const shown = (dir, file) => relative(dir, file).split(sep).join('/');

// Matches real values only: the Supabase library itself contains the bare words "sb_publishable" and "supabase.co".
// Hermes stores strings back to back, so library text can run into the next string ("sb_publishable__extend…"):
// a real key's first character after the prefix is a letter or digit.
const LIVE = [
  ['Supabase project address', /[a-z0-9]{20}\.supabase\.co/],
  ['Supabase publishable key', /sb_publishable_[A-Za-z0-9][A-Za-z0-9_-]{19,}/],
  ['Supabase key (JWT)', /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./],
];

const BUNDLE = /\.(hbc|js)$/;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/**
 * Lists each live value by file and kind (never the value itself), and counts the bundles that were read.
 * `known` adds exact values to look for, as `{ name, value }`; the name is what gets reported.
 */
export function findLiveValues(dir, known = []) {
  const exact = known.filter((k) => k.value);
  const all = files(dir);
  const found = [];
  for (const file of all) {
    // Hermes bytecode keeps strings as plain bytes, so latin1 text search works on .hbc and .js alike.
    const text = readFileSync(file).toString('latin1');
    for (const [kind, pattern] of LIVE) {
      if (pattern.test(text)) found.push(`${shown(dir, file)}: ${kind}`);
    }
    for (const { name, value } of exact) {
      if (text.includes(value)) found.push(`${shown(dir, file)}: ${name}`);
    }
  }
  return { bundles: all.filter((f) => BUNDLE.test(f)).length, found };
}
