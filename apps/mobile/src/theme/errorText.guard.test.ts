/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// An error line in the danger colour must be an ErrorText, so screen readers announce it when it appears.
// A bare danger Txt is allowed only here, with the reason it is not a reaction to something.
const ALLOWED: Record<string, string> = {
  'features/biz/hours/Settings.tsx': 'a standing hint shown from the first render while the home-visit location is empty, not a reaction',
  'features/group/PeopleStep.tsx': 'the "remove" button label, not an error',
  'features/discovery/Search.tsx': 'the standing state of the screen until a gender is picked, not a reaction',
  'features/admin/AdminBusinessDetail.tsx': 'the not-found state the whole screen opens on, not a reaction',
};

const root = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return path.endsWith('.tsx') && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

test('no screen shows an error as a bare danger Txt outside the allowlist', () => {
  const offenders = sources(root)
    .map((path) => relative(root, path))
    .filter((file) => file !== 'theme/ui.tsx')
    .filter((file) => /<Txt\b[^>]*color=\{colors\.danger\}/.test(readFileSync(join(root, file), 'utf8')))
    .filter((file) => !(file in ALLOWED));
  expect(offenders).toEqual([]);
});

test('every allowlist entry still needs its place', () => {
  for (const file of Object.keys(ALLOWED)) {
    expect(readFileSync(join(root, file), 'utf8')).toMatch(/<Txt\b[^>]*color=\{colors\.danger\}/);
  }
});
